import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { once } from 'node:events';
import { join } from 'node:path';

test('reports an occupied loopback port without affecting its owner', async () => {
  const blocker = createServer();
  await new Promise<void>((resolve, reject) => {
    blocker.once('error', reject);
    blocker.listen(0, '127.0.0.1', () => resolve());
  });
  const address = blocker.address();
  assert.ok(address && typeof address === 'object');

  try {
    const child = spawn(process.execPath, [join(process.cwd(), 'dist', 'src', 'server', 'index.js')], {
      cwd: process.cwd(),
      windowsHide: true,
      env: { ...process.env, LUMABYTE_MODE: 'development', LUMABYTE_HOST: '127.0.0.1', LUMABYTE_PORT: String(address.port) },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => { stderr += chunk; });
    const [code] = await once(child, 'exit') as [number | null, NodeJS.Signals | null];

    assert.equal(code, 1);
    assert.match(stderr, new RegExp(`Port ${address.port} is already in use`));
    assert.equal(blocker.listening, true);
  } finally {
    await new Promise<void>(resolve => blocker.close(() => resolve()));
  }
});
