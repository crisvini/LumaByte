import { expect, test } from 'vitest';
import { validateSnapshot } from '../../src/server/state-schema.js';

test('migrates saved color presets that embedded brightness in RGB channels', () => {
  const snapshot = validateSnapshot({
    schemaVersion: 1,
    revision: 4,
    registrations: [],
    groups: [],
    presets: [{
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Amber',
      category: 'preset',
      state: { power: true, mode: 'colour', color: { red: 128, green: 64, blue: 0 } },
    }],
    preferences: { favoriteDeviceIds: [] },
    network: null,
    server: { mode: 'development', host: '127.0.0.1', port: 4781 },
  });

  expect(snapshot.presets[0]?.state).toEqual({
    power: true,
    mode: 'colour',
    color: { red: 255, green: 128, blue: 0 },
    brightness: 502,
  });
});

test('persists overlapping groups while requiring every member to be a registered device', () => {
  const snapshot = validateSnapshot({
    schemaVersion: 1,
    revision: 2,
    registrations: [
      { publicId: '00000000-0000-4000-8000-000000000001', alias: 'bulb-1', name: 'Desk', identity: { deviceId: 'synthetic-one' } },
      { publicId: '00000000-0000-4000-8000-000000000002', alias: 'bulb-2', name: 'Floor', identity: { deviceId: 'synthetic-two' } },
    ],
    groups: [
      { id: '00000000-0000-4000-8000-000000000003', name: 'Room', deviceIds: [
        '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
      ] },
      { id: '00000000-0000-4000-8000-000000000004', name: 'Workspace', deviceIds: [
        '00000000-0000-4000-8000-000000000002',
      ] },
    ],
    presets: [],
    preferences: { favoriteDeviceIds: [] },
    network: null,
    server: { mode: 'development', host: '127.0.0.1', port: 4781 },
  });

  expect(snapshot.groups.map(group => group.deviceIds)).toEqual([
    ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'],
    ['00000000-0000-4000-8000-000000000002'],
  ]);
  expect(() => validateSnapshot({
    ...snapshot,
    groups: [{ ...snapshot.groups[0]!, deviceIds: ['00000000-0000-4000-8000-000000000099'] }],
  })).toThrow('Stored LumaByte data is invalid');
});
