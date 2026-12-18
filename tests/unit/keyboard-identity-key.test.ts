import { spawn } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const powershellScript = join(process.cwd(), 'scripts', 'keyboard-identity-key.ps1');

async function runIdentityKeyHelper(mode: 'development' | 'production', root: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', powershellScript, '-Mode', mode, '-Create'], {
      windowsHide: true,
      env: { ...process.env, LOCALAPPDATA: root },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const chunks: Buffer[] = [];
    child.stdout.on('data', chunk => chunks.push(Buffer.from(chunk)));
    child.on('error', reject);
    child.on('close', code => {
      const key = Buffer.concat(chunks);
      for (const chunk of chunks) chunk.fill(0);
      if (code !== 0 || key.length !== 32) {
        key.fill(0);
        reject(new Error('Identity helper failed its sanitized round trip'));
      } else resolve(key);
    });
  });
}

test.skipIf(process.platform !== 'win32')('stores production and development identity keys in separate DPAPI-protected mode directories', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lumabyte-identity-'));
  const developmentKey = await runIdentityKeyHelper('development', root);
  const productionKey = await runIdentityKeyHelper('production', root);
  try {
    expect(developmentKey.length).toBe(32);
    expect(productionKey.length).toBe(32);
    expect(developmentKey.equals(productionKey)).toBe(false);
    expect((await stat(join(root, 'LumaByte', 'development', 'keyboard-identity.key.dpapi'))).size).toBeGreaterThan(32);
    expect((await stat(join(root, 'LumaByte', 'production', 'keyboard-identity.key.dpapi'))).size).toBeGreaterThan(32);
  } finally {
    developmentKey.fill(0);
    productionKey.fill(0);
    await rm(root, { recursive: true, force: true });
  }
});
