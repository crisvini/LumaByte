import { expect, test } from 'vitest';
import { aggregateMixedRgbState, type RgbMemberState } from '../../src/shared/mixed-rgb-state.js';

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
