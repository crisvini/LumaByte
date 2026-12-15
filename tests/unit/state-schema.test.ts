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
