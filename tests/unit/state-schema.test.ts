import { expect, test } from 'vitest';
import { createV2RollbackSnapshot, migrateV1ToV2, migrateV2ToV3, selectKeyboardLightingConfiguration, validateSnapshot, validateV1Snapshot, validateV2Snapshot } from '../../src/server/state-schema.js';

const server = { mode: 'development', host: '127.0.0.1', port: 4781 } as const;
const lampId = '00000000-0000-4000-8000-000000000001';
const secondLampId = '00000000-0000-4000-8000-000000000002';

test('converts v1 snapshots while preserving the legacy data and revision', () => {
  const source = {
    schemaVersion: 1,
    revision: 4,
    registrations: [{ publicId: lampId, alias: 'bulb-1', name: 'Desk', identity: { deviceId: 'synthetic-one' } }],
    groups: [{ id: secondLampId, name: 'Workspace', deviceIds: [lampId] }],
    presets: [{
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Amber',
      category: 'preset',
      state: { power: true, mode: 'colour', color: { red: 255, green: 128, blue: 0 }, brightness: 502 },
    }],
    preferences: { favoriteDeviceIds: [lampId] },
    network: null,
    server,
  };

  const legacy = validateV1Snapshot(source);
  const migrated = migrateV1ToV2(source);
  expect(migrated.revision).toBe(4);
  expect(migrated.registrations).toEqual(legacy.registrations);
  expect(migrated.groups).toEqual([{
    id: secondLampId,
    name: 'Workspace',
    members: [{ type: 'lamp', id: lampId }],
    deviceIds: [lampId],
  }]);
  expect(migrated.presets).toEqual(legacy.presets);
  expect(migrated.preferences).toEqual(legacy.preferences);
  expect(migrated.peripherals).toEqual([]);
  expect(migrated.rgbPresets).toEqual([]);
});

test('keeps legacy RGB preset normalization and rejects dangling legacy members', () => {
  const source = {
    schemaVersion: 1,
    revision: 2,
    registrations: [],
    groups: [],
    presets: [{
      id: '00000000-0000-4000-8000-000000000004',
      name: 'Amber',
      category: 'preset',
      state: { power: true, mode: 'colour', color: { red: 128, green: 64, blue: 0 } },
    }],
    preferences: { favoriteDeviceIds: [] },
    network: null,
    server,
  };
  expect(validateV1Snapshot(source).presets[0]?.state).toEqual({
    power: true,
    mode: 'colour',
    color: { red: 255, green: 128, blue: 0 },
    brightness: 502,
  });
  expect(() => validateV1Snapshot({
    ...source,
    groups: [{ id: secondLampId, name: 'Dangling', deviceIds: [lampId] }],
  })).toThrow('Stored LumaByte data is invalid');
});

test('validates typed membership projections and private keyed fingerprints', () => {
  const snapshot = {
    schemaVersion: 2,
    revision: 7,
    registrations: [{ publicId: lampId, alias: 'bulb-1', name: 'Desk', identity: { deviceId: 'synthetic-one' } }],
    peripherals: [{ id: secondLampId, name: 'Keyboard', model: 'Mancer Ghoul MK2', identityFingerprint: `hmac-sha256:${'a'.repeat(64)}` }],
    groups: [{
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Mixed',
      members: [{ type: 'lamp', id: lampId }, { type: 'keyboard', id: secondLampId }],
      deviceIds: [lampId],
    }],
    presets: [],
    rgbPresets: [{ id: '00000000-0000-4000-8000-000000000004', name: 'Red', color: { red: 254, green: 0, blue: 0 } }],
    preferences: { favoriteDeviceIds: [lampId] },
    network: null,
    server,
  };
  expect(validateV2Snapshot(snapshot)).toEqual(snapshot);
  expect(() => validateV2Snapshot({
    ...snapshot,
    peripherals: [{ ...snapshot.peripherals[0], identityFingerprint: 'USB path must not be stored' }],
  })).toThrow('Stored LumaByte data is invalid');
  expect(() => validateV2Snapshot({
    ...snapshot,
    peripherals: [
      ...snapshot.peripherals,
      { ...snapshot.peripherals[0], id: '00000000-0000-4000-8000-000000000006', identityFingerprint: snapshot.peripherals[0]!.identityFingerprint.toUpperCase() },
    ],
  })).toThrow('Stored LumaByte data is invalid');
  expect(() => validateV2Snapshot({
    ...snapshot,
    groups: [{ ...snapshot.groups[0], deviceIds: [] }],
  })).toThrow('Stored LumaByte data is invalid');
});

test('migrates v2 to v3, validates saved keyboard configurations and exports a safe v2 rollback projection', () => {
  const v2 = {
    schemaVersion: 2,
    revision: 11,
    registrations: [{ publicId: lampId, alias: 'bulb-1', name: 'Desk', identity: { deviceId: 'synthetic-one' } }],
    peripherals: [{ id: secondLampId, name: 'Keyboard', model: 'Mancer Ghoul MK2', identityFingerprint: `hmac-sha256:${'a'.repeat(64)}` }],
    groups: [{ id: '00000000-0000-4000-8000-000000000003', name: 'Mixed', members: [{ type: 'lamp', id: lampId }, { type: 'keyboard', id: secondLampId }], deviceIds: [lampId] }],
    presets: [],
    rgbPresets: [{ id: '00000000-0000-4000-8000-000000000004', name: 'Red', color: { red: 254, green: 0, blue: 0 } }],
    preferences: { favoriteDeviceIds: [lampId] },
    network: null,
    server,
  };
  const migrated = migrateV2ToV3(v2);
  const v3 = validateSnapshot({
    ...migrated,
    keyboardLighting: [{ keyboardId: secondLampId, configuration: { mode: 'static', color: { red: 32, green: 64, blue: 128 } } }],
    keyboardLightingPresets: [{
      id: '00000000-0000-4000-8000-000000000005', name: 'Breathing blue', category: 'favorite',
      configuration: { mode: 'effect', effect: { effect: 'breathing', colors: [{ red: 32, green: 64, blue: 128 }], brightnessPercent: 75, speed: 4 } },
    }],
  });
  expect(v3.revision).toBe(11);
  expect(v3.keyboardLighting).toHaveLength(1);
  expect(v3.keyboardLightingPresets[0]?.configuration.mode).toBe('effect');
  const selectedEffect = selectKeyboardLightingConfiguration([], secondLampId, v3.keyboardLightingPresets[0]!.configuration);
  const sharedColor = selectKeyboardLightingConfiguration(selectedEffect, secondLampId, { mode: 'static', color: { red: 5, green: 6, blue: 7 } });
  const changedSharedColor = selectKeyboardLightingConfiguration(sharedColor, secondLampId, { mode: 'static', color: { red: 8, green: 9, blue: 10 } });
  expect(sharedColor[0]?.previousEffect).toEqual((v3.keyboardLightingPresets[0]!.configuration as Extract<typeof v3.keyboardLightingPresets[number]['configuration'], { mode: 'effect' }>).effect);
  expect(changedSharedColor[0]?.previousEffect).toEqual(sharedColor[0]?.previousEffect);
  expect(createV2RollbackSnapshot(v3)).toEqual(validateV2Snapshot(v2));
  expect(() => validateSnapshot({
    ...v3,
    keyboardLighting: [{ keyboardId: secondLampId, configuration: { mode: 'static', color: { red: 0, green: 0, blue: 0 } } }],
  })).toThrow('Stored LumaByte data is invalid');
});
