import { copyFile, mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { AppSnapshot, ServerSettings } from './state-schema.js';
import { createEmptySnapshot, validateSnapshot } from './state-schema.js';

export interface StateStoreOptions {
  readonly directory: string;
  readonly server: ServerSettings;
}

export interface StorageHealth {
  readonly status: 'ok' | 'recovered' | 'degraded';
}

interface SnapshotRead {
  readonly exists: boolean;
  readonly snapshot?: AppSnapshot;
}

const maximumSnapshotBytes = 5 * 1024 * 1024;

function errorCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

async function flushFile(path: string): Promise<void> {
  const handle = await open(path, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function readSnapshot(path: string, expectedMode: ServerSettings['mode']): Promise<SnapshotRead> {
  try {
    const file = await stat(path);
    if (!file.isFile() || file.size > maximumSnapshotBytes) return { exists: true };
    const snapshot = validateSnapshot(JSON.parse(await readFile(path, 'utf8')) as unknown);
    if (snapshot.server.mode !== expectedMode) return { exists: true };
    return { exists: true, snapshot };
  } catch (error) {
    return errorCode(error) === 'ENOENT' ? { exists: false } : { exists: true };
  }
}

async function writeSnapshotFile(directory: string, snapshot: AppSnapshot, rotateBackup: boolean): Promise<void> {
  const primary = join(directory, 'state.json');
  const backup = join(directory, 'state.json.bak');
  const temporary = join(directory, `state.${randomUUID()}.tmp`);
  const backupTemporary = join(directory, `state-backup.${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, 'wx');
    try {
      await handle.writeFile(JSON.stringify(snapshot, null, 2), 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }

    if (rotateBackup && (await readSnapshot(primary, snapshot.server.mode)).snapshot) {
      await copyFile(primary, backupTemporary);
      await flushFile(backupTemporary);
      await rename(backupTemporary, backup);
    }
    await rename(temporary, primary);
  } catch {
    await Promise.all([
      rm(temporary, { force: true }).catch(() => undefined),
      rm(backupTemporary, { force: true }).catch(() => undefined),
    ]);
    throw new Error('Storage is unavailable');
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
    const primary = join(directory, 'state.json');
    const backup = join(directory, 'state.json.bak');
    await mkdir(directory, { recursive: true });

    const primaryResult = await readSnapshot(primary, options.server.mode);
    if (primaryResult.snapshot) return new StateStore(options, primaryResult.snapshot, 'ok');

    const backupResult = await readSnapshot(backup, options.server.mode);
    if (backupResult.snapshot) {
      try {
        if (primaryResult.exists) {
          const corrupt = join(directory, `state.corrupt.${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
          await rename(primary, corrupt);
        }
        const recoveryFile = join(directory, `state-recovery.${randomUUID()}.tmp`);
        try {
          await copyFile(backup, recoveryFile);
          await flushFile(recoveryFile);
          await rename(recoveryFile, primary);
        } finally {
          await rm(recoveryFile, { force: true }).catch(() => undefined);
        }
        return new StateStore(options, backupResult.snapshot, 'recovered');
      } catch {
        return new StateStore(options, backupResult.snapshot, 'degraded');
      }
    }

    if (!primaryResult.exists && !backupResult.exists) {
      const empty = createEmptySnapshot(options.server);
      const store = new StateStore(options, empty, 'ok');
      await writeSnapshotFile(directory, empty, false);
      return store;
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
