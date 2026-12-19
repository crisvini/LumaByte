import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { AppSnapshot, LegacyAppSnapshot, ServerSettings, V2AppSnapshot } from './state-schema.js';
import { createEmptySnapshot, createV2RollbackSnapshot, migrateV1ToV2, migrateV2ToV3, validateSnapshot, validateV1Snapshot, validateV2Snapshot } from './state-schema.js';

export interface StateStoreOptions {
  readonly directory: string;
  readonly server: ServerSettings;
  /** Deterministic interruption seam for migration tests. */
  readonly onMigrationStep?: (step: MigrationStep) => void | Promise<void>;
}

export type MigrationStep = 'before-checkpoint' | 'after-checkpoint' | 'before-backup' | 'after-backup' | 'before-primary' | 'after-primary'
  | 'v2-before-checkpoint' | 'v2-after-checkpoint' | 'v2-before-backup' | 'v2-after-backup' | 'v2-before-primary' | 'v2-after-primary';

export interface StorageHealth {
  readonly status: 'ok' | 'recovered' | 'degraded';
}

type SnapshotClassification =
  | { readonly kind: 'missing' }
  | { readonly kind: 'corrupt' }
  | { readonly kind: 'newer'; readonly version: number }
  | { readonly kind: 'v1'; readonly snapshot: LegacyAppSnapshot }
  | { readonly kind: 'v2'; readonly snapshot: V2AppSnapshot }
  | { readonly kind: 'v3'; readonly snapshot: AppSnapshot };

const maximumSnapshotBytes = 5 * 1024 * 1024;
const v1CheckpointName = 'state.v1-checkpoint.json';
const v2CheckpointName = 'state.v2-checkpoint.json';

function errorCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

function sameSnapshot(left: unknown, right: unknown): boolean {
  return isDeepStrictEqual(left, right);
}

async function classifySnapshot(path: string, expectedMode: ServerSettings['mode']): Promise<SnapshotClassification> {
  let contents: string;
  try {
    const file = await stat(path);
    if (!file.isFile() || file.size > maximumSnapshotBytes) return { kind: 'corrupt' };
    contents = await readFile(path, 'utf8');
  } catch (error) {
    return errorCode(error) === 'ENOENT' ? { kind: 'missing' } : { kind: 'corrupt' };
  }
  try {
    const value: unknown = JSON.parse(contents);
    if (typeof value !== 'object' || value === null || Array.isArray(value) || !('schemaVersion' in value)) return { kind: 'corrupt' };
    const schemaVersion = value.schemaVersion;
    if (typeof schemaVersion === 'number' && Number.isSafeInteger(schemaVersion) && schemaVersion > 3) {
      return { kind: 'newer', version: schemaVersion };
    }
    if (schemaVersion === 1) {
      const snapshot = validateV1Snapshot(value);
      return snapshot.server.mode === expectedMode ? { kind: 'v1', snapshot } : { kind: 'corrupt' };
    }
    if (schemaVersion === 2) {
      const snapshot = validateV2Snapshot(value);
      return snapshot.server.mode === expectedMode ? { kind: 'v2', snapshot } : { kind: 'corrupt' };
    }
    if (schemaVersion === 3) {
      const snapshot = validateSnapshot(value);
      return snapshot.server.mode === expectedMode ? { kind: 'v3', snapshot } : { kind: 'corrupt' };
    }
  } catch {
    return { kind: 'corrupt' };
  }
  return { kind: 'corrupt' };
}

async function writeAtomic(directory: string, path: string, contents: string, mode = 0o600): Promise<void> {
  const temporary = join(directory, `state-${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, 'wx', mode);
    try {
      await handle.writeFile(contents, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

async function verifyV1Checkpoint(path: string, expected: LegacyAppSnapshot): Promise<void> {
  const checkpoint = validateV1Snapshot(JSON.parse(await readFile(path, 'utf8')) as unknown);
  if (!sameSnapshot(checkpoint, expected)) throw new Error('V1 checkpoint does not match the migration source');
}

async function migrateV1(
  directory: string,
  source: LegacyAppSnapshot,
  backup: SnapshotClassification,
  options: StateStoreOptions,
): Promise<V2AppSnapshot> {
  const checkpointPath = join(directory, v1CheckpointName);
  const primaryPath = join(directory, 'state.json');
  const backupPath = join(directory, 'state.json.bak');
  const checkpoint = await classifySnapshot(checkpointPath, options.server.mode);
  if (checkpoint.kind === 'newer') throw new Error('Unsupported newer schema in v1 checkpoint');
  if (checkpoint.kind === 'v1') {
    if (!sameSnapshot(checkpoint.snapshot, source)) throw new Error('Existing v1 checkpoint differs from the migration source');
    await verifyV1Checkpoint(checkpointPath, source);
  } else if (checkpoint.kind !== 'missing') {
    throw new Error('Existing v1 checkpoint is corrupt');
  } else {
    await options.onMigrationStep?.('before-checkpoint');
    await writeAtomic(directory, checkpointPath, JSON.stringify(source, null, 2));
    await verifyV1Checkpoint(checkpointPath, source);
    await options.onMigrationStep?.('after-checkpoint');
  }

  const migrated = migrateV1ToV2(source);
  if (backup.kind === 'v2') {
    if (!sameSnapshot(backup.snapshot, migrated)) throw new Error('Existing v2 backup does not match the migration source');
  } else {
    await options.onMigrationStep?.('before-backup');
    await writeAtomic(directory, backupPath, JSON.stringify(migrated, null, 2));
    const verifiedBackup = await classifySnapshot(backupPath, options.server.mode);
    if (verifiedBackup.kind !== 'v2' || !sameSnapshot(verifiedBackup.snapshot, migrated)) throw new Error('Published v2 backup failed verification');
    await options.onMigrationStep?.('after-backup');
  }

  await options.onMigrationStep?.('before-primary');
  await writeAtomic(directory, primaryPath, JSON.stringify(migrated, null, 2));
  const verifiedPrimary = await classifySnapshot(primaryPath, options.server.mode);
  if (verifiedPrimary.kind !== 'v2' || !sameSnapshot(verifiedPrimary.snapshot, migrated)) throw new Error('Published v2 primary failed verification');
  await options.onMigrationStep?.('after-primary');
  return migrated;
}

async function migrateV2(
  directory: string,
  source: V2AppSnapshot,
  backup: SnapshotClassification,
  options: StateStoreOptions,
): Promise<AppSnapshot> {
  const checkpointPath = join(directory, v2CheckpointName);
  const primaryPath = join(directory, 'state.json');
  const backupPath = join(directory, 'state.json.bak');
  const checkpoint = await classifySnapshot(checkpointPath, options.server.mode);
  if (checkpoint.kind === 'v2') {
    if (!sameSnapshot(checkpoint.snapshot, source)) throw new Error('Existing v2 checkpoint differs from the migration source');
  } else if (checkpoint.kind !== 'missing') {
    throw new Error('Existing v2 checkpoint is unavailable');
  } else {
    await options.onMigrationStep?.('v2-before-checkpoint');
    await writeAtomic(directory, checkpointPath, JSON.stringify(source, null, 2));
    const verified = await classifySnapshot(checkpointPath, options.server.mode);
    if (verified.kind !== 'v2' || !sameSnapshot(verified.snapshot, source)) throw new Error('V2 checkpoint failed verification');
    await options.onMigrationStep?.('v2-after-checkpoint');
  }

  const migrated = migrateV2ToV3(source);
  if (backup.kind === 'v3') {
    if (!sameSnapshot(backup.snapshot, migrated)) throw new Error('Existing v3 backup differs from the migration source');
  } else {
    await options.onMigrationStep?.('v2-before-backup');
    await writeAtomic(directory, backupPath, JSON.stringify(migrated, null, 2));
    const verified = await classifySnapshot(backupPath, options.server.mode);
    if (verified.kind !== 'v3' || !sameSnapshot(verified.snapshot, migrated)) throw new Error('V3 backup failed verification');
    await options.onMigrationStep?.('v2-after-backup');
  }

  await options.onMigrationStep?.('v2-before-primary');
  await writeAtomic(directory, primaryPath, JSON.stringify(migrated, null, 2));
  const verified = await classifySnapshot(primaryPath, options.server.mode);
  if (verified.kind !== 'v3' || !sameSnapshot(verified.snapshot, migrated)) throw new Error('V3 primary failed verification');
  await options.onMigrationStep?.('v2-after-primary');
  return migrated;
}

async function writeSnapshotFile(directory: string, snapshot: AppSnapshot, rotateBackup: boolean): Promise<void> {
  const primary = join(directory, 'state.json');
  const backup = join(directory, 'state.json.bak');
  if (rotateBackup) {
    const backupState = await classifySnapshot(backup, snapshot.server.mode);
    if (backupState.kind === 'newer') throw new Error('Storage is unavailable');
  }
  if (rotateBackup) {
    const current = await classifySnapshot(primary, snapshot.server.mode);
    if (current.kind === 'newer') throw new Error('Storage is unavailable');
    if (current.kind === 'v3') await writeAtomic(directory, backup, JSON.stringify(current.snapshot, null, 2));
  }
  await writeAtomic(directory, primary, JSON.stringify(snapshot, null, 2));
  const verified = await classifySnapshot(primary, snapshot.server.mode);
  if (verified.kind !== 'v3' || !sameSnapshot(verified.snapshot, snapshot)) throw new Error('Storage is unavailable');
}

/** Explicit offline rollback: retain the complete v3 state, then publish a validated v2 projection. */
export async function activateV2Rollback(directory: string): Promise<void> {
  const primaryPath = join(directory, 'state.json');
  const backupPath = join(directory, 'state.json.bak');
  const preservedPath = join(directory, 'state.stage8-preserved.json');
  const primaryContents = await readFile(primaryPath, 'utf8').catch(() => undefined);
  if (!primaryContents) throw new Error('Stage 8 rollback requires an existing state snapshot');

  let raw: unknown;
  try { raw = JSON.parse(primaryContents) as unknown; }
  catch { throw new Error('Stage 8 rollback source is invalid'); }
  const record = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
  if (record?.schemaVersion === 2) {
    const current = validateV2Snapshot(raw);
    const preserved = await readFile(preservedPath, 'utf8').catch(() => undefined);
    if (!preserved) throw new Error('Stage 8 rollback preservation copy is missing');
    let preservedSnapshot: AppSnapshot;
    try { preservedSnapshot = validateSnapshot(JSON.parse(preserved) as unknown); }
    catch { throw new Error('Stage 8 rollback preservation copy is invalid'); }
    if (!sameSnapshot(createV2RollbackSnapshot(preservedSnapshot), current)) {
      throw new Error('Stage 8 rollback preservation copy does not match Stage 7 state');
    }
    const backup = await classifySnapshot(backupPath, current.server.mode);
    if (backup.kind !== 'v2' || !sameSnapshot(backup.snapshot, current)) throw new Error('Stage 7 rollback files are inconsistent');
    return;
  }

  const current = validateSnapshot(raw);
  const rollback = createV2RollbackSnapshot(current);
  const backup = await classifySnapshot(backupPath, current.server.mode);
  if (backup.kind === 'newer' || backup.kind === 'corrupt' || backup.kind === 'v1') {
    throw new Error('Stage 8 rollback backup cannot be verified');
  }
  if (backup.kind === 'v3' && (backup.snapshot.revision > current.revision ||
      (backup.snapshot.revision === current.revision && !sameSnapshot(backup.snapshot, current)))) {
    throw new Error('Stage 8 rollback backup conflicts with the current snapshot');
  }
  if (backup.kind === 'v2' && (backup.snapshot.revision > rollback.revision ||
      (backup.snapshot.revision === rollback.revision && !sameSnapshot(backup.snapshot, rollback)))) {
    throw new Error('Stage 8 rollback backup conflicts with Stage 7 data');
  }

  const preservedContents = await readFile(preservedPath, 'utf8').catch(() => undefined);
  if (preservedContents) {
    let preserved: AppSnapshot;
    try { preserved = validateSnapshot(JSON.parse(preservedContents) as unknown); }
    catch { throw new Error('Stage 8 rollback preservation copy is invalid'); }
    if (!sameSnapshot(preserved, current)) throw new Error('Stage 8 rollback preservation copy differs from current state');
  } else {
    await writeAtomic(directory, preservedPath, JSON.stringify(current, null, 2));
    const verified = validateSnapshot(JSON.parse(await readFile(preservedPath, 'utf8')) as unknown);
    if (!sameSnapshot(verified, current)) throw new Error('Stage 8 rollback preservation copy failed verification');
  }

  await writeAtomic(directory, backupPath, JSON.stringify(rollback, null, 2));
  const verifiedBackup = await classifySnapshot(backupPath, current.server.mode);
  if (verifiedBackup.kind !== 'v2' || !sameSnapshot(verifiedBackup.snapshot, rollback)) {
    throw new Error('Stage 7 rollback backup failed verification');
  }
  await writeAtomic(directory, primaryPath, JSON.stringify(rollback, null, 2));
  const verifiedPrimary = await classifySnapshot(primaryPath, current.server.mode);
  if (verifiedPrimary.kind !== 'v2' || !sameSnapshot(verifiedPrimary.snapshot, rollback)) {
    throw new Error('Stage 7 rollback snapshot failed verification');
  }
}

export class StateStore {
  private current: AppSnapshot;
  private storageStatus: StorageHealth['status'];
  private writable: boolean;
  private writeQueue: Promise<void> = Promise.resolve();

  private constructor(private readonly options: StateStoreOptions, snapshot: AppSnapshot, status: StorageHealth['status']) {
    this.current = snapshot;
    this.storageStatus = status;
    this.writable = status !== 'degraded';
  }

  static async open(options: StateStoreOptions): Promise<StateStore> {
    const directory = options.directory;
    const primaryPath = join(directory, 'state.json');
    const backupPath = join(directory, 'state.json.bak');
    await mkdir(directory, { recursive: true });
    const primary = await classifySnapshot(primaryPath, options.server.mode);
    const backup = await classifySnapshot(backupPath, options.server.mode);
    if (primary.kind === 'newer' || backup.kind === 'newer') {
      const readable = primary.kind === 'v3' ? primary.snapshot
        : primary.kind === 'v2' ? migrateV2ToV3(primary.snapshot) : createEmptySnapshot(options.server);
      return new StateStore(options, readable, 'degraded');
    }

    if (primary.kind === 'v3') {
      const comparableBackup = backup.kind === 'v3' ? backup.snapshot
        : backup.kind === 'v2' ? migrateV2ToV3(backup.snapshot) : undefined;
      if (comparableBackup && (comparableBackup.revision > primary.snapshot.revision ||
          (comparableBackup.revision === primary.snapshot.revision && !sameSnapshot(comparableBackup, primary.snapshot)))) {
        return new StateStore(options, primary.snapshot, 'degraded');
      }
      return new StateStore(options, primary.snapshot, 'ok');
    }
    if (primary.kind === 'v2') {
      if (backup.kind === 'v2' && (backup.snapshot.revision > primary.snapshot.revision ||
          (backup.snapshot.revision === primary.snapshot.revision && !sameSnapshot(backup.snapshot, primary.snapshot)))) {
        return new StateStore(options, migrateV2ToV3(primary.snapshot), 'degraded');
      }
      try {
        const migrated = await migrateV2(directory, primary.snapshot, backup, options);
        return new StateStore(options, migrated, 'ok');
      } catch {
        return new StateStore(options, migrateV2ToV3(primary.snapshot), 'degraded');
      }
    }

    if (primary.kind === 'v1') {
      try {
        const migrated = await migrateV1(directory, primary.snapshot, backup, options);
        return new StateStore(options, await migrateV2(directory, migrated, { kind: 'v2', snapshot: migrated }, options), 'ok');
      } catch {
        return new StateStore(options, migrateV2ToV3(migrateV1ToV2(primary.snapshot)), 'degraded');
      }
    }

    if (primary.kind === 'missing' && backup.kind === 'v1') {
      try {
        const migrated = await migrateV1(directory, backup.snapshot, { kind: 'missing' }, options);
        return new StateStore(options, await migrateV2(directory, migrated, { kind: 'v2', snapshot: migrated }, options), 'recovered');
      } catch {
        return new StateStore(options, migrateV2ToV3(migrateV1ToV2(backup.snapshot)), 'degraded');
      }
    }

    if (primary.kind === 'corrupt' && backup.kind === 'v1') {
      try {
        const corruptPath = join(directory, `state.corrupt.${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
        await rename(primaryPath, corruptPath);
        const migrated = await migrateV1(directory, backup.snapshot, { kind: 'missing' }, options);
        return new StateStore(options, await migrateV2(directory, migrated, { kind: 'v2', snapshot: migrated }, options), 'recovered');
      } catch {
        return new StateStore(options, migrateV2ToV3(migrateV1ToV2(backup.snapshot)), 'degraded');
      }
    }

    if (backup.kind === 'v2') {
      try {
        if (primary.kind === 'corrupt') {
          const corruptPath = join(directory, `state.corrupt.${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
          await rename(primaryPath, corruptPath);
        }
        const migrated = await migrateV2(directory, backup.snapshot, backup, options);
        return new StateStore(options, migrated, 'recovered');
      } catch {
        return new StateStore(options, migrateV2ToV3(backup.snapshot), 'degraded');
      }
    }

    if (backup.kind === 'v3') {
      try {
        if (primary.kind === 'corrupt') {
          const corruptPath = join(directory, `state.corrupt.${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
          await rename(primaryPath, corruptPath);
        }
        await writeAtomic(directory, primaryPath, JSON.stringify(backup.snapshot, null, 2));
        return new StateStore(options, backup.snapshot, 'recovered');
      } catch {
        return new StateStore(options, backup.snapshot, 'degraded');
      }
    }

    const entries = await readdir(directory).catch(() => [] as string[]);
    const priorArtifacts = entries.some(name => name === v1CheckpointName || name === v2CheckpointName || name.startsWith('state-') || name.startsWith('state.corrupt.'));
    if (primary.kind === 'missing' && backup.kind === 'missing' && !priorArtifacts) {
      const empty = createEmptySnapshot(options.server);
      const store = new StateStore(options, empty, 'ok');
      try {
        await writeSnapshotFile(directory, empty, false);
        return store;
      } catch {
        return new StateStore(options, empty, 'degraded');
      }
    }
    return new StateStore(options, createEmptySnapshot(options.server), 'degraded');
  }

  get snapshot(): AppSnapshot {
    return structuredClone(this.current);
  }

  get health(): StorageHealth {
    return { status: this.storageStatus };
  }

  update(mutator: (current: AppSnapshot) => AppSnapshot): Promise<AppSnapshot> {
    const operation = this.writeQueue.then(async () => {
      if (!this.writable) throw new Error('Storage is unavailable');
      const proposed = mutator(structuredClone(this.current));
      const next = validateSnapshot({ ...proposed, revision: this.current.revision + 1 });
      if (next.server.mode !== this.options.server.mode) throw new Error('Stored LumaByte data is invalid');
      try {
        await writeSnapshotFile(this.options.directory, next, true);
      } catch {
        this.storageStatus = 'degraded';
        this.writable = false;
        throw new Error('Storage is unavailable');
      }
      this.current = next;
      this.storageStatus = 'ok';
      return this.snapshot;
    });
    this.writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async close(): Promise<void> {
    await this.writeQueue;
  }
}
