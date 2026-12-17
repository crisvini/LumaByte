import { spawnSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const compiledTestsDirectory = resolve(repositoryRoot, 'dist/tests');
const vitestOnlyFiles = new Set(['ghoul-mk2-protocol.test.js']);
const files = (await readdir(compiledTestsDirectory))
  .filter(file => file.endsWith('.test.js') && !vitestOnlyFiles.has(file))
  .map(file => resolve(compiledTestsDirectory, file));

if (files.length === 0) throw new Error('No compiled Node test files were found.');

const result = spawnSync(process.execPath, ['--test', ...files], {
  cwd: repositoryRoot,
  env: process.env,
  stdio: 'inherit',
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
