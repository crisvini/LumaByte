import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { closeManagementPipe, managementPipeName, startManagementPipe } from '../src/server/management-pipe.js';

function requestPipe(pipeName: string, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = createConnection(pipeName);
    let response = '';
    client.setEncoding('ascii');
    client.once('connect', () => client.write(request));
    client.on('data', chunk => { response += chunk; });
    client.once('error', reject);
    client.once('end', () => resolve(response.trim()));
  });
}

test('creates a protected management pipe for the current account only', async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows named pipe access control is only available on Windows');
    return;
  }

  const processId = 100_000_000 + randomInt(100_000_000);
  const pipe = await startManagementPipe(() => undefined, processId);
  assert.ok(pipe);
  t.after(async () => closeManagementPipe(pipe));

  const probe = join(process.cwd(), 'tests', 'ManagementPipeSecurity.Tests.ps1');
  const output = execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', probe,
    '-PipeName', `LumaByte-${processId}`,
  ], { encoding: 'utf8', timeout: 15_000 });
  assert.match(output, /current account is the only allowed pipe identity/i);
});

test('accepts only one local graceful stop request on Windows', async t => {
  if (process.platform !== 'win32') {
    t.skip('Windows named pipes are only available on Windows');
    return;
  }

  const processId = 100_000_000 + randomInt(100_000_000);
  const pipe = await startManagementPipe(() => { stopCalls += 1; }, processId);
  assert.ok(pipe);
  t.after(async () => closeManagementPipe(pipe));

  stopCalls = 0;
  const path = managementPipeName(processId);
  assert.equal(await requestPipe(path, 'START\n'), 'ERR');
  assert.equal(stopCalls, 0);
  assert.equal(await requestPipe(path, 'STOP\n'), 'OK');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(stopCalls, 1);
  assert.equal(await requestPipe(path, 'STOP\n'), 'ERR');
  assert.equal(stopCalls, 1);
});

let stopCalls = 0;

test('does not create a management pipe off Windows', async t => {
  if (process.platform === 'win32') {
    t.skip('This assertion applies to non-Windows platforms');
    return;
  }
  assert.equal(await startManagementPipe(() => { stopCalls += 1; }, process.pid), undefined);
});
