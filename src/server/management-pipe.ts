import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { join } from 'node:path';

export function managementPipeName(processId: number): string {
  if (!Number.isSafeInteger(processId) || processId < 1) throw new Error('A valid process ID is required');
  return `\\\\.\\pipe\\LumaByte-${processId}`;
}

type PipeHost = ChildProcessByStdio<Writable, Readable, Readable>;

export interface ManagementPipe {
  readonly host: PipeHost;
  closePromise?: Promise<void>;
}

const hostScript = join(process.cwd(), 'scripts', 'lumabyte-management-pipe.ps1');

export async function startManagementPipe(
  onStop: () => void,
  processId = process.pid,
): Promise<ManagementPipe | undefined> {
  if (process.platform !== 'win32') return undefined;
  managementPipeName(processId);

  const host = spawn('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    hostScript,
    '-PipeName',
    `LumaByte-${processId}`,
    '-ParentProcessId',
    String(process.pid),
  ], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const pipe: ManagementPipe = { host };
  let ready = false;
  let stopDelivered = false;
  let stdoutBuffer = '';
  let stderrBuffer = '';

  host.stdout.setEncoding('utf8');
  host.stderr.setEncoding('utf8');

  const started = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The account-restricted management pipe host did not become ready within 10 seconds.')), 10_000);
    timer.unref();
    const finish = (error?: Error): void => {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    host.once('error', error => finish(error));
    host.once('close', code => {
      if (!ready) finish(new Error(`The management pipe host exited before becoming ready (exit ${code ?? 'unknown'}): ${stderrBuffer.trim() || stdoutBuffer.trim() || 'no diagnostic was returned'}`));
    });
    host.stdout.on('data', chunk => {
      stdoutBuffer += chunk;
      let lineEnd = stdoutBuffer.indexOf('\n');
      while (lineEnd >= 0) {
        const line = stdoutBuffer.slice(0, lineEnd).replace(/\r$/, '');
        stdoutBuffer = stdoutBuffer.slice(lineEnd + 1);
        if (line === 'READY' && !ready) {
          ready = true;
          finish();
        } else if (line === 'STOP' && ready && !stopDelivered) {
          stopDelivered = true;
          setImmediate(onStop);
        }
        lineEnd = stdoutBuffer.indexOf('\n');
      }
    });
    host.stderr.on('data', chunk => {
      stderrBuffer = `${stderrBuffer}${chunk}`.slice(-2048);
    });
  });

  try {
    await started;
    return pipe;
  } catch (error) {
    if (host.exitCode === null && !host.killed) host.kill();
    const original = error instanceof Error ? error.message : 'unknown error';
    throw new Error(original, { cause: error });
  }
}

export function closeManagementPipe(pipe: ManagementPipe | undefined): Promise<void> {
  if (!pipe || pipe.host.exitCode !== null || pipe.host.killed) return Promise.resolve();
  if (pipe.closePromise) return pipe.closePromise;

  pipe.closePromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pipe.host.kill();
      reject(new Error('The account-restricted management pipe host did not close cleanly.'));
    }, 3000);
    timer.unref();
    pipe.host.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    pipe.host.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    pipe.host.stdin.end('CLOSE\n');
  });
  return pipe.closePromise;
}
