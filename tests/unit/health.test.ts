import { expect, test } from 'vitest';
import { createHealthReport } from '../../src/server/health.js';
import type { Device } from '../../src/shared/contracts.js';
import { verifiedLampCapabilities } from '../../src/shared/capabilities.js';

const devices: Device[] = [
  {
    id: 'synthetic-public-id',
    name: 'Desk lamp',
    model: 'LED BULB W5K',
    availability: 'offline',
    capabilities: verifiedLampCapabilities['bulb-1'],
    state: null,
  },
];

test('keeps health available when a lamp is disconnected and reports counts without private records', () => {
  const result = createHealthReport({
    mode: 'production',
    port: 4780,
    storage: { status: 'ok' },
    devices,
    runtimeDiagnostics: [{ alias: 'bulb-1', status: 'device_disconnected' }],
  });

  expect(result.httpStatus).toBe(200);
  expect(result.body.status).toBe('ok');
  expect(result.body.devices).toEqual({ online: 0, offline: 1, unknown: 0 });
  expect(result.body.diagnostics).toContainEqual({
    code: 'device_disconnected',
    message: 'A local device is disconnected.',
    alias: 'bulb-1',
  });
  expect(JSON.stringify(result)).not.toMatch(/synthetic-public-id|deviceId|localKey|payload/i);
});

test('reports unavailable credentials separately from storage and marks degraded storage unavailable', () => {
  const credentials = createHealthReport({
    mode: 'production',
    port: 4780,
    storage: { status: 'ok' },
    devices,
    runtimeDiagnostics: [{ alias: 'bulb-1', status: 'credentials_unavailable' }],
  });
  expect(credentials.httpStatus).toBe(200);
  expect(credentials.body.diagnostics[0].code).toBe('credentials_unavailable');

  const storage = createHealthReport({
    mode: 'production',
    port: 4780,
    storage: { status: 'degraded' },
    devices: [],
    runtimeDiagnostics: [],
  });
  expect(storage.httpStatus).toBe(503);
  expect(storage.body.status).toBe('degraded');
  expect(storage.body.diagnostics[0].code).toBe('storage_unavailable');
});

test('reports successful backup recovery without marking device outages as a service failure', () => {
  const result = createHealthReport({
    mode: 'development',
    port: 4781,
    storage: { status: 'recovered' },
    devices: [{ ...devices[0], availability: 'unknown' }],
    runtimeDiagnostics: [],
  });
  expect(result.httpStatus).toBe(200);
  expect(result.body.storage.status).toBe('recovered');
  expect(result.body.status).toBe('ok');
});
