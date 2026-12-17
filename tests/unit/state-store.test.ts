import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { StateStore, type MigrationStep } from '../../src/server/state-store.js';
import type { AppSnapshot } from '../../src/server/state-schema.js';

const directories: string[] = [];
const server = { mode: 'development' as const, host: '127.0.0.1' as const, port: 4781 };
const emptySnapshot: AppSnapshot = {
  schemaVersion: 2,
  revision: 0,
  registrations: [],
  peripherals: [],
  groups: [],
  presets: [],
  rgbPresets: [],
  preferences: { favoriteDeviceIds: [] },
  network: null,
  server,
};

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'lumabyte-store-'));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

test('creates a versioned empty snapshot and persists independent of other mode paths', async () => {
  const development = await temporaryDirectory();
  const production = await temporaryDirectory();
  const store = await StateStore.open({ directory: development, server });
  try {
    expect(store.snapshot).toEqual(emptySnapshot);
    expect(store.health.status).toBe('ok');
    const file = JSON.parse(await readFile(join(development, 'state.json'), 'utf8')) as AppSnapshot;
    expect(file.schemaVersion).toBe(2);
    expect(await readdir(production)).toEqual([]);
  } finally {
    await store.close();
  }
});

test('serializes concurrent updates and increments each revision once', async () => {
  const directory = await temporaryDirectory();
  const store = await StateStore.open({ directory, server });
  try {
    await Promise.all(Array.from({ length: 12 }, () => store.update(snapshot => ({
      ...snapshot,
      server: { ...snapshot.server, port: snapshot.server.port + 1 },
    }))));
    expect(store.snapshot.revision).toBe(12);
    expect(store.snapshot.server.port).toBe(4793);
  } finally {
    await store.close();
  }
});

test('keeps the previous valid snapshot as the backup after atomic writes', async () => {
  const directory = await temporaryDirectory();
  const store = await StateStore.open({ directory, server });
  try {
    await store.update(snapshot => ({ ...snapshot, server: { ...snapshot.server, port: 4782 } }));
    await store.update(snapshot => ({ ...snapshot, server: { ...snapshot.server, port: 4783 } }));
    const primary = JSON.parse(await readFile(join(directory, 'state.json'), 'utf8')) as AppSnapshot;
    const backup = JSON.parse(await readFile(join(directory, 'state.json.bak'), 'utf8')) as AppSnapshot;
    expect(primary.server.port).toBe(4783);
    expect(backup.server.port).toBe(4782);
    expect((await readdir(directory)).filter(name => name.endsWith('.tmp'))).toEqual([]);
  } finally {
    await store.close();
  }
});

test('preserves a corrupt primary, promotes a valid backup, and keeps mutations enabled', async () => {
  const directory = await temporaryDirectory();
  const corruptContent = '{invalid synthetic snapshot';
  const backup: AppSnapshot = { ...emptySnapshot, revision: 6, server: { ...server, port: 4790 } };
  await writeFile(join(directory, 'state.json'), corruptContent, 'utf8');
  await writeFile(join(directory, 'state.json.bak'), JSON.stringify(backup), 'utf8');

  const store = await StateStore.open({ directory, server });
  try {
    expect(store.health.status).toBe('recovered');
    expect(store.snapshot.revision).toBe(6);
    expect(JSON.parse(await readFile(join(directory, 'state.json'), 'utf8'))).toEqual(backup);
    const corruptName = (await readdir(directory)).find(name => name.startsWith('state.corrupt.'));
    expect(corruptName).toBeDefined();
    expect(await readFile(join(directory, corruptName as string), 'utf8')).toBe(corruptContent);
    await store.update(snapshot => ({ ...snapshot, server: { ...snapshot.server, port: 4791 } }));
    expect(store.snapshot.server.port).toBe(4791);
  } finally {
    await store.close();
  }
});

test('blocks mutations when neither snapshot nor backup validates', async () => {
  const directory = await temporaryDirectory();
  await writeFile(join(directory, 'state.json'), '{not json', 'utf8');
  await writeFile(join(directory, 'state.json.bak'), JSON.stringify({ schemaVersion: 99 }), 'utf8');
  const store = await StateStore.open({ directory, server });
  try {
    expect(store.health.status).toBe('degraded');
    await expect(store.update(snapshot => snapshot)).rejects.toThrow('Storage is unavailable');
  } finally {
    await store.close();
  }
});

function legacySnapshot() {
  const firstId = '00000000-0000-4000-8000-000000000011';
  const secondId = '00000000-0000-4000-8000-000000000012';
  return {
    schemaVersion: 1,
    revision: 18,
    registrations: [
      { publicId: firstId, alias: 'bulb-1', name: 'Desk', identity: { deviceId: 'synthetic-one' } },
      { publicId: secondId, alias: 'bulb-2', name: 'Floor', identity: { deviceId: 'synthetic-two' } },
    ],
    groups: [
      { id: '00000000-0000-4000-8000-000000000013', name: 'Main', deviceIds: [secondId, firstId] },
      { id: '00000000-0000-4000-8000-000000000014', name: 'Desk group', deviceIds: [firstId] },
    ],
    presets: [{
      id: '00000000-0000-4000-8000-000000000015',
      name: 'Evening',
      category: 'preset',
      state: { power: true, mode: 'white', brightness: 420, temperature: 310 },
    }],
    preferences: { favoriteDeviceIds: [secondId] },
    network: { localAddress: '192.168.1.25', netmask: '255.255.255.0' },
    server,
  } as const;
}

test('migrates v1 through a verified checkpoint and matching v2 backup without changing revisions', async () => {
  const directory = await temporaryDirectory();
  const source = legacySnapshot();
  await writeFile(join(directory, 'state.json'), JSON.stringify(source), 'utf8');
  const store = await StateStore.open({ directory, server });
  try {
    expect(store.health.status).toBe('ok');
    expect(store.snapshot.schemaVersion).toBe(2);
    expect(store.snapshot.revision).toBe(source.revision);
    expect(store.snapshot.registrations.map(item => [item.publicId, item.name])).toEqual(source.registrations.map(item => [item.publicId, item.name]));
    expect(store.snapshot.groups.map(item => [item.id, item.name, item.deviceIds])).toEqual(source.groups.map(item => [item.id, item.name, item.deviceIds]));
    expect(store.snapshot.groups[0]?.members).toEqual(source.groups[0]?.deviceIds.map(id => ({ type: 'lamp', id })));
    expect(store.snapshot.presets).toHaveLength(1);
    expect(store.snapshot.preferences).toEqual(source.preferences);
    expect(store.snapshot.network).toEqual(source.network);
    expect(JSON.parse(await readFile(join(directory, 'state.json.bak'), 'utf8'))).toEqual(store.snapshot);
    expect(JSON.parse(await readFile(join(directory, 'state.v1-checkpoint.json'), 'utf8'))).toEqual(source);
  } finally {
    await store.close();
  }
});

test.each<MigrationStep>([
  'before-checkpoint', 'after-checkpoint', 'before-backup', 'after-backup', 'before-primary', 'after-primary',
])('recovers an interrupted migration at %s without losing the v1 source', async step => {
  const directory = await temporaryDirectory();
  const source = legacySnapshot();
  await writeFile(join(directory, 'state.json'), JSON.stringify(source), 'utf8');
  let interrupted = false;
  const firstOpen = await StateStore.open({
    directory,
    server,
    onMigrationStep: current => {
      if (!interrupted && current === step) {
        interrupted = true;
        throw new Error('synthetic migration interruption');
      }
    },
  });
  expect(firstOpen.health.status).toBe('degraded');
  await firstOpen.close();
  const recovered = await StateStore.open({ directory, server });
  try {
    expect(recovered.health.status).toBe('ok');
    expect(recovered.snapshot.schemaVersion).toBe(2);
    expect(recovered.snapshot.revision).toBe(source.revision);
    expect(recovered.snapshot.groups.map(group => group.id)).toEqual(source.groups.map(group => group.id));
    expect(JSON.parse(await readFile(join(directory, 'state.v1-checkpoint.json'), 'utf8'))).toEqual(source);
  } finally {
    await recovered.close();
  }
});

test('never recovers over an unsupported newer primary or backup', async () => {
  const newerPrimaryDirectory = await temporaryDirectory();
  const newerPrimary = '{"schemaVersion":3,"preserve":"primary"}';
  await writeFile(join(newerPrimaryDirectory, 'state.json'), newerPrimary, 'utf8');
  await writeFile(join(newerPrimaryDirectory, 'state.json.bak'), JSON.stringify(emptySnapshot), 'utf8');
  const blockedPrimary = await StateStore.open({ directory: newerPrimaryDirectory, server });
  expect(blockedPrimary.health.status).toBe('degraded');
  await expect(blockedPrimary.update(snapshot => snapshot)).rejects.toThrow('Storage is unavailable');
  expect(await readFile(join(newerPrimaryDirectory, 'state.json'), 'utf8')).toBe(newerPrimary);
  await blockedPrimary.close();

  const newerBackupDirectory = await temporaryDirectory();
  const newerBackup = '{"schemaVersion":99,"preserve":"backup"}';
  await writeFile(join(newerBackupDirectory, 'state.json'), JSON.stringify(emptySnapshot), 'utf8');
  await writeFile(join(newerBackupDirectory, 'state.json.bak'), newerBackup, 'utf8');
  const blockedBackup = await StateStore.open({ directory: newerBackupDirectory, server });
  expect(blockedBackup.health.status).toBe('degraded');
  await expect(blockedBackup.update(snapshot => snapshot)).rejects.toThrow('Storage is unavailable');
  expect(await readFile(join(newerBackupDirectory, 'state.json.bak'), 'utf8')).toBe(newerBackup);
  await blockedBackup.close();
});

test('opens a valid primary without its backup and recreates the backup on the next mutation', async () => {
  const directory = await temporaryDirectory();
  const primary: AppSnapshot = { ...emptySnapshot, revision: 5, server: { ...server, port: 4792 } };
  await writeFile(join(directory, 'state.json'), JSON.stringify(primary), 'utf8');
  const store = await StateStore.open({ directory, server });
  try {
    expect(store.health.status).toBe('ok');
    expect(store.snapshot).toEqual(primary);
    await store.update(snapshot => ({ ...snapshot, server: { ...snapshot.server, port: 4793 } }));
    expect(JSON.parse(await readFile(join(directory, 'state.json.bak'), 'utf8'))).toEqual(primary);
  } finally {
    await store.close();
  }
});

test('does not rewrite a valid primary with a same-revision mismatched backup', async () => {
  const directory = await temporaryDirectory();
  const primary: AppSnapshot = { ...emptySnapshot, revision: 5, server: { ...server, port: 4792 } };
  const backup: AppSnapshot = { ...primary, server: { ...server, port: 4793 } };
  const primaryBytes = JSON.stringify(primary);
  const backupBytes = JSON.stringify(backup);
  await writeFile(join(directory, 'state.json'), primaryBytes, 'utf8');
  await writeFile(join(directory, 'state.json.bak'), backupBytes, 'utf8');
  const store = await StateStore.open({ directory, server });
  try {
    expect(store.health.status).toBe('degraded');
    await expect(store.update(snapshot => snapshot)).rejects.toThrow('Storage is unavailable');
    expect(await readFile(join(directory, 'state.json'), 'utf8')).toBe(primaryBytes);
    expect(await readFile(join(directory, 'state.json.bak'), 'utf8')).toBe(backupBytes);
  } finally {
    await store.close();
  }
});

test('reopens an already migrated snapshot without converting it again', async () => {
  const directory = await temporaryDirectory();
  const source = legacySnapshot();
  await writeFile(join(directory, 'state.json'), JSON.stringify(source), 'utf8');
  const first = await StateStore.open({ directory, server });
  const firstSnapshot = first.snapshot;
  await first.close();
  const second = await StateStore.open({ directory, server });
  try {
    expect(second.health.status).toBe('ok');
    expect(second.snapshot).toEqual(firstSnapshot);
    expect(second.snapshot.groups.map(group => group.members.length)).toEqual([2, 1]);
  } finally {
    await second.close();
  }
});

test('preserves v2 mixed data and later lamp edits across disable and re-enable restarts', async () => {
  const directory = await temporaryDirectory();
  const store = await StateStore.open({ directory, server });
  const lampId = '00000000-0000-4000-8000-000000000021';
  const keyboardId = '00000000-0000-4000-8000-000000000022';
  try {
    await store.update(snapshot => ({
      ...snapshot,
      registrations: [{ publicId: lampId, alias: 'bulb-1', name: 'Desk', identity: { deviceId: 'synthetic-lamp' } }],
      peripherals: [{ id: keyboardId, name: 'Keyboard', model: 'Mancer Ghoul MK2', identityFingerprint: `hmac-sha256:${'b'.repeat(64)}` }],
      groups: [{ id: '00000000-0000-4000-8000-000000000023', name: 'Mixed room', members: [{ type: 'lamp', id: lampId }, { type: 'keyboard', id: keyboardId }], deviceIds: [lampId] }],
      rgbPresets: [{ id: '00000000-0000-4000-8000-000000000024', name: 'Qualified red', color: { red: 254, green: 0, blue: 0 } }],
    }));
    await store.update(snapshot => ({
      ...snapshot,
      registrations: snapshot.registrations.map(item => item.publicId === lampId ? { ...item, name: 'Renamed desk' } : item),
      preferences: { favoriteDeviceIds: [lampId] },
    }));
  } finally {
    await store.close();
  }
  const reopened = await StateStore.open({ directory, server });
  try {
    expect(reopened.snapshot.revision).toBe(2);
    expect(reopened.snapshot.registrations[0]?.name).toBe('Renamed desk');
    expect(reopened.snapshot.peripherals[0]?.id).toBe(keyboardId);
    expect(reopened.snapshot.groups[0]?.members).toEqual([{ type: 'lamp', id: lampId }, { type: 'keyboard', id: keyboardId }]);
    expect(reopened.snapshot.rgbPresets[0]?.color).toEqual({ red: 254, green: 0, blue: 0 });
    expect(reopened.snapshot.preferences.favoriteDeviceIds).toEqual([lampId]);
  } finally {
    await reopened.close();
  }
});
