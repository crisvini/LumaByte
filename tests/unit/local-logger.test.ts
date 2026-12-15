import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { createRotatingLogger } from '../../src/server/local-logger.js';

const directories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'lumabyte-logs-'));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

test('serializes writes and retains only the configured rotating files', async () => {
  const directory = await temporaryDirectory();
  const logger = await createRotatingLogger(directory, { maxBytes: 180, files: 3 });
  await Promise.all(Array.from({ length: 12 }, (_, index) => logger.record({
    code: index % 2 ? 'device_connected' : 'device_disconnected',
    mode: 'production',
    alias: 'bulb-1',
  })));
  await logger.close();

  const files = (await readdir(join(directory, 'logs'))).sort();
  expect(files).toEqual(['app.1.log', 'app.2.log', 'app.log']);
  for (const file of files) {
    const content = await readFile(join(directory, 'logs', file), 'utf8');
    expect(content.trim().split('\n')).toHaveLength(1);
    expect(content).toMatch(/"alias":"bulb-1"/);
  }
});

test('writes only allowlisted event fields and flushes before close resolves', async () => {
  const directory = await temporaryDirectory();
  const logger = await createRotatingLogger(directory);
  await logger.record({
    code: 'server_started',
    mode: 'development',
    alias: 'bulb-2',
    rawPayload: 'synthetic-sensitive-data',
    deviceId: 'synthetic-device-id',
  } as never);
  await logger.close();

  const content = await readFile(join(directory, 'logs', 'app.log'), 'utf8');
  expect(content).toContain('server_started');
  expect(content).not.toMatch(/rawPayload|synthetic-sensitive-data|synthetic-device-id/);
});
