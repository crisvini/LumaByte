import { expect, test } from 'vitest';
import type { CommandMemberStatus, CommandResult, CommandTarget, Device, Group, Preset } from '../../src/shared/contracts.js';
import { verifiedLampCapabilities } from '../../src/shared/capabilities.js';
import { isValidLightingState } from '../../src/server/state-schema.js';

test('exposes only physically proven lamp capabilities', () => {
  for (const alias of ['bulb-1', 'bulb-2'] as const) {
    expect(verifiedLampCapabilities[alias]).toEqual({
      power: true,
      modes: ['white', 'colour'],
      white: {
        brightness: { minimum: 10, maximum: 1000, step: 1 },
        temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' },
      },
      color: {
        brightness: { minimum: 0, maximum: 1000, step: 1 },
        red: { minimum: 0, maximum: 255, step: 1 },
        green: { minimum: 0, maximum: 255, step: 1 },
        blue: { minimum: 0, maximum: 255, step: 1 },
      },
    });
  }
});

test('requires independent color brightness in normalized lighting states', () => {
  expect(isValidLightingState({
    power: true,
    mode: 'colour',
    color: { red: 255, green: 128, blue: 0 },
    brightness: 502,
  })).toBe(true);
  expect(isValidLightingState({
    power: true,
    mode: 'colour',
    color: { red: 255, green: 128, blue: 0 },
    brightness: 1001,
  })).toBe(false);
});

test('keeps device, group, preset, and command data strongly typed', () => {
  const device = {
    id: 'device-1',
    name: 'Living room',
    model: 'LED BULB W5K',
    availability: 'online',
    capabilities: verifiedLampCapabilities['bulb-1'],
    state: { power: true, mode: 'colour', color: { red: 0, green: 64, blue: 102 }, brightness: 640 },
  } satisfies Device;
  const group = { id: 'group-1', name: 'Living room', deviceIds: [device.id] } satisfies Group;
  const preset = {
    id: 'preset-1',
    name: 'Blue',
    category: 'favorite',
    state: { power: true, mode: 'colour', color: { red: 0, green: 64, blue: 102 }, brightness: 640 },
  } satisfies Preset;
  const target = { type: 'group', groupId: group.id } satisfies CommandTarget;
  const result = {
    commandId: 'command-1',
    target,
    status: 'confirmed',
    results: [{ deviceId: device.id, status: 'confirmed' }],
  } satisfies CommandResult;
  const superseded: CommandMemberStatus = 'superseded';

  expect([device.state, preset.state, result.results[0]?.status, superseded]).toEqual([
    { power: true, mode: 'colour', color: { red: 0, green: 64, blue: 102 }, brightness: 640 },
    { power: true, mode: 'colour', color: { red: 0, green: 64, blue: 102 }, brightness: 640 },
    'confirmed',
    'superseded',
  ]);
});
