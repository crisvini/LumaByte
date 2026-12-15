import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const jobs = [
  {
    name: 'TypeScript server compiler',
    args: ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.server.json', '--watch'],
  },
  {
    name: 'Fastify development server',
    args: ['--env-file-if-exists=.env.development', 'dist/src/server/index.js'],
    env: { LUMABYTE_MODE: 'development' },
  },
  {
    name: 'Vite development server',
    args: ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5173', '--strictPort'],
  },
];

/** @type {import('node:child_process').ChildProcess[]} */
const children = [];
let stopping = false;

/** @param {number} exitCode */
function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const child of children) child.kill();
}

for (const job of jobs) {
  const child = spawn(process.execPath, job.args, {
    cwd: projectRoot,
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, ...job.env },
  });
  children.push(child);
  child.once('error', (error) => {
    process.stderr.write(`${job.name} failed to start: ${error.message}\n`);
    stop(1);
  });
  child.once('exit', (code, signal) => {
    if (stopping) return;
    stop(code ?? (signal === 'SIGINT' ? 0 : 1));
  });
}

process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
