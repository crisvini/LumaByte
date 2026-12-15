import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DeviceAlias } from '../shared/capabilities.js';

export interface CredentialReader {
  read(alias: DeviceAlias): Promise<Buffer>;
}

export interface DpapiCredentialReaderOptions {
  readonly helperPath?: string;
  readonly powershellPath?: string;
  readonly timeoutMs?: number;
}

export class DpapiCredentialReader implements CredentialReader {
  private readonly helperPath: string;
  private readonly powershellPath: string;
  private readonly timeoutMs: number;

  constructor(options: DpapiCredentialReaderOptions = {}) {
    const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../');
    const windowsRoot = process.env.SystemRoot || 'C:\\Windows';
    this.helperPath = options.helperPath ?? join(projectRoot, 'scripts', 'Read-LumaByteLocalKey.ps1');
    this.powershellPath = options.powershellPath ?? join(windowsRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  read(alias: DeviceAlias): Promise<Buffer> {
    return new Promise((resolveCredential, rejectCredential) => {
      const child = spawn(this.powershellPath, [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        this.helperPath,
        '-Alias',
        alias,
      ], { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });

      const chunks: Buffer[] = [];
      let finished = false;
      const clearChunks = (): void => {
        for (const chunk of chunks) chunk.fill(0);
        chunks.length = 0;
      };
      const finishWithError = (): void => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        clearChunks();
        rejectCredential(new Error('Credential unavailable or unreadable'));
      };
      const timeout = setTimeout(() => {
        child.kill();
        finishWithError();
      }, this.timeoutMs);
      timeout.unref();

      child.stdout.on('data', (chunk: Buffer) => {
        if (finished) {
          chunk.fill(0);
          return;
        }
        chunks.push(chunk);
      });
      child.on('error', finishWithError);
      child.on('close', code => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        const key = Buffer.concat(chunks);
        clearChunks();
        if (code !== 0 || key.length !== 16) {
          key.fill(0);
          rejectCredential(new Error('Credential unavailable or unreadable'));
          return;
        }
        resolveCredential(key);
      });
    });
  }
}
