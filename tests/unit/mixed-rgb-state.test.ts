import { expect, test } from 'vitest';
import { aggregateMixedRgbState, mixedRgbMemberStates, type RgbMemberState } from '../../src/shared/mixed-rgb-state.js';
import type { Device, GroupMember, PeripheralRegistration } from '../../src/shared/contracts.js';

const lamp = { type: 'lamp' as const, id: 'lamp-id' };
const keyboard = { type: 'keyboard' as const, id: 'keyboard-id' };
const red = { red: 254, green: 0, blue: 0 };
const blue = { red: 0, green: 0, blue: 254 };

function member(overrides: Partial<RgbMemberState> & Pick<RgbMemberState, 'member'>): RgbMemberState {
  return {
    supportsRgb: true,
    availability: 'online',
    observedColor: null,
    ...overrides,
  };
}

test('reports uniform only when all comparable online observations match', () => {
  expect(aggregateMixedRgbState([
    member({ member: lamp, observedColor: red }),
    member({ member: keyboard, observedColor: red }),
  ])).toEqual({ status: 'uniform', color: red, unsupportedMembers: [], offlineMembers: [] });
});

test('reports known differences as mixed while keeping unsupported and offline members separate', () => {
  expect(aggregateMixedRgbState([
    member({ member: lamp, observedColor: red }),
    member({ member: keyboard, observedColor: blue }),
    member({ member: { type: 'keyboard', id: 'unsupported' }, supportsRgb: false }),
    member({ member: { type: 'lamp', id: 'offline' }, availability: 'offline' }),
  ])).toEqual({
    status: 'mixed',
    unsupportedMembers: [{ type: 'keyboard', id: 'unsupported' }],
    offlineMembers: [{ type: 'lamp', id: 'offline' }],
  });
});

test('reports incomplete observations as unknown and all applicable members offline as unavailable', () => {
  expect(aggregateMixedRgbState([
    member({ member: lamp, observedColor: red }),
    member({ member: keyboard, observedColor: null }),
  ]).status).toBe('unknown');
  expect(aggregateMixedRgbState([
    member({ member: lamp, availability: 'offline', observedColor: red }),
    member({ member: keyboard, availability: 'offline' }),
  ])).toEqual({ status: 'unavailable', unsupportedMembers: [], offlineMembers: [lamp, keyboard] });
});

test('reports not applicable when no member supports RGB', () => {
  expect(aggregateMixedRgbState([
    member({ member: lamp, supportsRgb: false }),
    member({ member: keyboard, supportsRgb: false }),
  ])).toEqual({
    status: 'not-applicable',
    unsupportedMembers: [lamp, keyboard],
    offlineMembers: [],
  });
});

test('uses observed lamp colors and never infers a keyboard color from its protocol acknowledgement', () => {
  const lampDevice = {
    id: lamp.id, name: 'Desk lamp', model: 'LED BULB W5K', availability: 'online',
    capabilities: {
      power: true, modes: ['white', 'colour'],
      white: { brightness: { minimum: 10, maximum: 1000, step: 1 }, temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' } },
      color: { brightness: { minimum: 0, maximum: 1000, step: 1 }, red: { minimum: 0, maximum: 255, step: 1 }, green: { minimum: 0, maximum: 255, step: 1 }, blue: { minimum: 0, maximum: 255, step: 1 } },
    },
    state: { power: true, mode: 'colour', color: red, brightness: 700 },
  } satisfies Device;
  const keyboardPeripheral = {
    id: keyboard.id, name: 'Studio keyboard', model: 'Mancer Ghoul MK2', availability: 'online', connectionState: 'connected',
    capabilities: { rgb: { supportedColors: [red], temporary: true }, effects: false, brightness: false,
      speed: false, direction: false, lightingPower: false },
  } satisfies PeripheralRegistration;
  const members: readonly GroupMember[] = [lamp, keyboard];

  const states = mixedRgbMemberStates(members, [lampDevice], [keyboardPeripheral]);
  expect(states).toEqual([
    { member: lamp, supportsRgb: true, availability: 'online', observedColor: red },
    { member: keyboard, supportsRgb: true, availability: 'online', observedColor: null },
  ]);
  expect(aggregateMixedRgbState(states).status).toBe('unknown');
});

test('counts a range-based keyboard RGB capability as applicable without claiming color readback', () => {
  const rangedKeyboard: PeripheralRegistration = {
    id: keyboard.id, name: 'Studio keyboard', model: 'Mancer Ghoul MK2', availability: 'online', connectionState: 'connected',
    capabilities: { rgb: { supportedColors: [], supportedRange: { minimum: 0, maximum: 255, blackSupported: false }, temporary: true },
      effects: false, brightness: false, speed: false, direction: false, lightingPower: false },
  };
  const states = mixedRgbMemberStates([keyboard], [], [rangedKeyboard]);
  expect(states).toEqual([{ member: keyboard, supportsRgb: true, availability: 'online', observedColor: null }]);
  expect(aggregateMixedRgbState(states).status).toBe('unknown');
});

test('recomputes RGB aggregation as a member moves online, becomes unknown, and goes offline', () => {
  const lampDevice = {
    id: lamp.id, name: 'Desk lamp', model: 'LED BULB W5K', availability: 'online',
    capabilities: {
      power: true, modes: ['white', 'colour'],
      white: { brightness: { minimum: 10, maximum: 1000, step: 1 }, temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' } },
      color: { brightness: { minimum: 0, maximum: 1000, step: 1 }, red: { minimum: 0, maximum: 255, step: 1 }, green: { minimum: 0, maximum: 255, step: 1 }, blue: { minimum: 0, maximum: 255, step: 1 } },
    },
    state: { power: true, mode: 'colour', color: red, brightness: 700 },
  } satisfies Device;
  const online = mixedRgbMemberStates([lamp], [lampDevice], []);
  expect(aggregateMixedRgbState(online).status).toBe('uniform');

  const reconnectingDevice: Device = { ...lampDevice, availability: 'unknown', state: null };
  const reconnecting = mixedRgbMemberStates([lamp], [reconnectingDevice], []);
  expect(aggregateMixedRgbState(reconnecting).status).toBe('unknown');

  const offlineDevice: Device = { ...lampDevice, availability: 'offline', state: null };
  const offline = mixedRgbMemberStates([lamp], [offlineDevice], []);
  expect(aggregateMixedRgbState(offline).status).toBe('unavailable');
});
