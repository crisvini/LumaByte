import { expect, test } from 'vitest';
import type { CommandMemberStatus, CommandResult, CommandTarget, Device, Group, MixedCommandResult, PeripheralDiscoveryCandidate, PeripheralCapabilities, Preset } from '../../src/shared/contracts.js';
import { ghoulMk2Capabilities, peripheralSupportsRgb, verifiedLampCapabilities } from '../../src/shared/capabilities.js';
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

test('validates RGB colors against the declared profile and keeps lighting off unsupported', () => {
  const colorRange: PeripheralCapabilities['rgb'] = {
    temporary: true,
    supportedColors: [{ red: 254, green: 0, blue: 0 }],
    supportedRange: { minimum: 0, maximum: 255, blackSupported: false },
  };

  expect(ghoulMk2Capabilities.rgb).toMatchObject({
    supportedColors: [], supportedRange: { minimum: 0, maximum: 255, blackSupported: false }, temporary: true,
  });
  for (const value of [0, 1, 254, 255]) {
    expect(peripheralSupportsRgb(ghoulMk2Capabilities.rgb, { red: value, green: 1, blue: 0 })).toBe(true);
  }
  expect(peripheralSupportsRgb(ghoulMk2Capabilities.rgb, { red: 255, green: 255, blue: 255 })).toBe(true);
  expect(peripheralSupportsRgb(ghoulMk2Capabilities.rgb, { red: 0, green: 0, blue: 0 })).toBe(false);
  expect(peripheralSupportsRgb(colorRange, { red: 255, green: 255, blue: 255 })).toBe(true);
  expect(peripheralSupportsRgb(colorRange, { red: 0, green: 0, blue: 0 })).toBe(false);
  expect(peripheralSupportsRgb(colorRange, { red: 1, green: 2, blue: 3 })).toBe(true);
  expect(peripheralSupportsRgb(colorRange, { red: 256, green: 0, blue: 0 })).toBe(false);
  expect(ghoulMk2Capabilities).toMatchObject({ effects: false, brightness: false, speed: false, direction: false, lightingPower: false });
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
  const group = { id: 'group-1', name: 'Living room', members: [{ type: 'lamp', id: device.id }], deviceIds: [device.id] } satisfies Group;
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

test('models typed peripheral membership, qualified RGB capabilities, acknowledgement, and observation separately', () => {
  const group: Group = {
    id: 'group-id',
    name: 'Studio',
    members: [{ type: 'lamp', id: 'lamp-id' }, { type: 'keyboard', id: 'keyboard-id' }],
    deviceIds: ['lamp-id'],
  };
  const candidate: PeripheralDiscoveryCandidate = {
    id: 'candidate-id',
    model: 'Mancer Ghoul MK2',
    capabilities: {
      rgb: { supportedColors: [{ red: 254, green: 0, blue: 0 }], temporary: true },
      effects: false,
      brightness: false,
      speed: false,
      direction: false,
      lightingPower: false,
    },
  };
  const operation: MixedCommandResult = {
    operationId: 'operation-id',
    target: { type: 'group', groupId: group.id },
    action: { type: 'color', color: { red: 254, green: 0, blue: 0 } },
    status: 'acknowledged',
    acceptedAt: '2026-12-17T12:00:00.000Z',
    members: [{
      member: { type: 'keyboard', id: 'keyboard-id' },
      status: 'acknowledged',
      observation: { status: 'unknown' },
    }],
  };
  expect([group.deviceIds, candidate.capabilities.rgb.supportedColors, operation.members[0]?.observation]).toEqual([
    ['lamp-id'], [{ red: 254, green: 0, blue: 0 }], { status: 'unknown' },
  ]);
});
