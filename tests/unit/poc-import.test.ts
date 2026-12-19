import { expect, test } from 'vitest';
import { importPocRegistration } from '../../src/server/poc-import.js';
import type { AppSnapshot } from '../../src/server/state-schema.js';

const initial: AppSnapshot = {
  schemaVersion: 3,
  revision: 0,
  registrations: [],
  peripherals: [],
  groups: [],
  presets: [],
  rgbPresets: [],
  keyboardLighting: [],
  keyboardLightingPresets: [],
  preferences: { favoriteDeviceIds: [] },
  network: null,
  server: { mode: 'production', host: '127.0.0.1', port: 4780 },
};

const registration = {
  localAddress: '192.168.70.22',
  netmask: '255.255.252.0',
  devices: {
    'bulb-1': { id: 'synthetic-device-1', cloudProductId: 'cloud-model-1', observedProductKey: 'lan-model-1', host: '192.168.70.10', version: '3.5' },
    'bulb-2': { id: 'synthetic-device-2', cloudProductId: 'cloud-model-2', observedProductKey: 'lan-model-2', host: '192.168.70.11', version: '3.3' },
  },
  credentialMaterial: { fixtureOnly: true },
};

test('imports both existing aliases once without copying credential material', () => {
  const imported = importPocRegistration(initial, registration);
  const repeated = importPocRegistration(imported, registration);
  expect(imported.registrations).toHaveLength(2);
  expect(imported.registrations.map(device => device.alias)).toEqual(['bulb-1', 'bulb-2']);
  expect(repeated).toEqual(imported);
  expect(imported.network).toEqual({ localAddress: '192.168.70.22', netmask: '255.255.252.0' });
  expect(JSON.stringify(imported)).not.toContain('credentialMaterial');
  expect(imported.registrations.every(device => device.publicId.length === 36)).toBe(true);
});

test('does not create a duplicate when a private identity is already registered', () => {
  const imported = importPocRegistration(initial, registration);
  const withOneExisting = { ...initial, registrations: imported.registrations.slice(0, 1) };
  const merged = importPocRegistration(withOneExisting, registration);
  expect(merged.registrations).toHaveLength(2);
  expect(merged.registrations[0]).toEqual(withOneExisting.registrations[0]);
});

test('rejects an import from outside the authorized private subnet', () => {
  expect(() => importPocRegistration(initial, {
    ...registration,
    localAddress: '203.0.113.4',
  })).toThrow('PoC registration is invalid');
});
