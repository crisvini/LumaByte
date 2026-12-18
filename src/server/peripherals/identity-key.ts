import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The DPAPI blob is scoped to a mode-specific local data directory and current user. */
export async function readKeyboardIdentityKey(allowCreate: boolean, mode: 'development' | 'production' = 'development'): Promise<Buffer> {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolveKey, reject) => {
    const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
      join(root, 'scripts', 'keyboard-identity-key.ps1'), '-Mode', mode, ...(allowCreate ? ['-Create'] : [])],
    { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    let size = 0;
    const timeout = setTimeout(() => child.kill(), 15_000);
    child.stdout.on('data', (chunk: Buffer) => { size += chunk.length; if (size <= 32) chunks.push(chunk); else { chunk.fill(0); child.kill(); } });
    child.on('error', () => { clearTimeout(timeout); for (const chunk of chunks) chunk.fill(0); reject(new Error('Keyboard identity unavailable')); });
    child.on('close', code => {
      clearTimeout(timeout);
      const key = Buffer.concat(chunks);
      for (const chunk of chunks) chunk.fill(0);
      if (code !== 0 || size !== 32 || key.length !== 32) { key.fill(0); reject(new Error('Keyboard identity unavailable')); return; }
      resolveKey(key);
    });
  });
}
