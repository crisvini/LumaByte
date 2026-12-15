import { spawn, type ChildProcess } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSuccessfulTypeScriptBuild } from '../src/server/dev-watch.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const compiler = spawn(process.execPath, [
  'node_modules/typescript/bin/tsc', '-p', 'tsconfig.server.json', '--watch', '--preserveWatchOutput', '--pretty', 'false',
], { cwd: projectRoot, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
const vite = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5173', '--strictPort',
], { cwd: projectRoot, stdio: 'inherit', windowsHide: true });

let backend: ChildProcess | undefined;
let compilerOutput = '';
let successfulBuilds = 0;
let restartPending = false;
let stopping = false;

function stop(exitCode: number): void {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  backend?.kill();
  compiler.kill();
  vite.kill();
}

function startBackend(): void {
  if (stopping) return;
  const child = spawn(process.execPath, [
    '--env-file-if-exists=.env.development', 'dist/src/server/index.js',
  ], {
    cwd: projectRoot,
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, LUMABYTE_MODE: 'development' },
  });
  backend = child;
  child.once('error', () => {
    process.stderr.write('The development backend could not start.\n');
    stop(1);
  });
  child.once('exit', (code, signal) => {
    if (backend !== child) return;
    backend = undefined;
    if (restartPending && !stopping) {
      restartPending = false;
      startBackend();
      return;
    }
    if (!stopping) stop(code ?? (signal === 'SIGINT' ? 0 : 1));
  });
}

function restartBackend(): void {
  if (stopping || restartPending || !backend) return;
  restartPending = true;
  if (!backend.kill()) {
    restartPending = false;
    backend = undefined;
    startBackend();
  }
}

compiler.stdout?.on('data', (chunk: Buffer) => {
  const lines = `${compilerOutput}${chunk.toString()}`.split(/\r?\n/);
  compilerOutput = lines.pop() ?? '';
  for (const line of lines) {
    process.stdout.write(`${line}\n`);
    if (isSuccessfulTypeScriptBuild(line)) {
      if (successfulBuilds > 0) restartBackend();
      successfulBuilds++;
    }
  }
});

compiler.once('error', () => {
  process.stderr.write('The TypeScript watch compiler could not start.\n');
  stop(1);
});
compiler.once('exit', (code) => { if (!stopping) stop(code ?? 1); });
vite.once('error', () => {
  process.stderr.write('The Vite development server could not start.\n');
  stop(1);
});
vite.once('exit', (code) => { if (!stopping) stop(code ?? 1); });

process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
startBackend();
