import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { StateStore } from '../../src/server/state-store.js';
import type { AppSnapshot } from '../../src/server/state-schema.js';

const directories: string[] = [];
const server = { mode: 'development' as const, host: '127.0.0.1' as const, port: 4781 };
const emptySnapshot: AppSnapshot = {
  schemaVersion: 1,
  revision: 0,
  registrations: [],
  groups: [],
  presets: [],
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
    expect(file.schemaVersion).toBe(1);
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
