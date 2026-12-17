import { WindowsHidTransport } from './windows-hid-transport.js';

const transport = new WindowsHidTransport();
let opened = false;

try {
  const runtime = await transport.start();
  if (runtime.architecture !== 'x64' || runtime.sessionId !== 0) {
    throw new Error('validation-context-mismatch');
  }
  const discovery = await transport.discover();
  if (discovery.kind !== 'supported') {
    throw new Error(discovery.kind === 'ambiguous' ? 'ambiguous-device'
      : discovery.kind === 'unsupported' ? 'unsupported-device'
        : discovery.kind === 'none' ? 'device-not-found' : 'device-unavailable');
  }
  await transport.open();
  opened = true;
  await transport.close();
  opened = false;
  const afterClose = await transport.discover();
  if (afterClose.kind !== 'supported') {
    throw new Error('device-unavailable');
  }
  process.stdout.write('Session 0 Ghoul MK2 read-only open and close passed; no HID reports were sent.\n');
} catch (error) {
  const code = error && typeof error === 'object' && 'code' in error
    ? String(error.code)
    : error instanceof Error ? error.message : 'validation-failed';
  const permittedCodes = new Set([
    'busy', 'access-denied', 'disconnected', 'helper-unavailable', 'helper-crashed',
    'helper-timeout', 'protocol-error', 'ambiguous-device', 'io-error',
    'validation-context-mismatch', 'unsupported-device', 'device-not-found', 'device-unavailable',
  ]);
  process.stderr.write(`Session 0 Ghoul MK2 read-only validation failed: ${permittedCodes.has(code) ? code : 'validation-failed'}.\n`);
  process.exitCode = 1;
} finally {
  if (opened) await transport.close().catch(() => undefined);
  await transport.dispose();
}
