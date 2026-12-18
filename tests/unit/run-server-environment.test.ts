import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { loadRunServerEnvironment } from '../../scripts/run-server-environment.js';

const originalMode = process.env.LUMABYTE_MODE;
const originalPeripheralMode = process.env.LUMABYTE_PERIPHERAL_MODE;

afterEach(() => {
  if (originalMode === undefined) delete process.env.LUMABYTE_MODE;
  else process.env.LUMABYTE_MODE = originalMode;
  if (originalPeripheralMode === undefined) delete process.env.LUMABYTE_PERIPHERAL_MODE;
  else process.env.LUMABYTE_PERIPHERAL_MODE = originalPeripheralMode;
});

test('loads the production env file for the Task Scheduler launcher and keeps production mode fixed', () => {
  const directory = mkdtempSync(join(tmpdir(), 'lumabyte-run-server-'));
  const envPath = join(directory, '.env.production');
  writeFileSync(envPath, 'LUMABYTE_MODE=development\nLUMABYTE_PERIPHERAL_MODE=read-only\n', 'utf8');
  delete process.env.LUMABYTE_MODE;
  delete process.env.LUMABYTE_PERIPHERAL_MODE;

  try {
    loadRunServerEnvironment('production', envPath);
    expect(process.env.LUMABYTE_MODE).toBe('production');
    expect(process.env.LUMABYTE_PERIPHERAL_MODE).toBe('read-only');
  } finally {
    unlinkSync(envPath);
    rmdirSync(directory);
  }
});

test('keeps inherited deployment settings ahead of mode-specific env file values', () => {
  const directory = mkdtempSync(join(tmpdir(), 'lumabyte-run-server-'));
  const envPath = join(directory, '.env.production');
  writeFileSync(envPath, 'LUMABYTE_PERIPHERAL_MODE=read-only\n', 'utf8');
  process.env.LUMABYTE_PERIPHERAL_MODE = 'disabled';

  try {
    loadRunServerEnvironment('production', envPath);
    expect(process.env.LUMABYTE_PERIPHERAL_MODE).toBe('disabled');
    expect(process.env.LUMABYTE_MODE).toBe('production');
  } finally {
    unlinkSync(envPath);
    rmdirSync(directory);
  }
});
