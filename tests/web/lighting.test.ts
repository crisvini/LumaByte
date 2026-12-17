import { expect, test } from 'vitest';
import type { Device, Group, LightingState } from '../../src/shared/contracts.js';
import { confirmedLampColor, formatHexColor, parseHexColor, resolveTargetDevices, toBrightnessPercent } from '../../src/web/lighting.js';

test('parses and formats six-digit HEX without changing RGB channel values', () => {
  expect(parseHexColor('#12aB34')).toEqual({ red: 18, green: 171, blue: 52 });
  expect(formatHexColor({ red: 18, green: 171, blue: 52 })).toBe('#12AB34');
  expect(parseHexColor('#12AB3')).toBeUndefined();
  expect(parseHexColor('#12AB34FF')).toBeUndefined();
});

test('maps normalized white and color brightness to the control percentage', () => {
  const white: LightingState = { power: true, mode: 'white', brightness: 1000, temperature: 600 };
  const color: LightingState = { power: true, mode: 'colour', color: { red: 255, green: 0, blue: 20 }, brightness: 0 };
  expect(toBrightnessPercent(white)).toBe(100);
  expect(toBrightnessPercent(color)).toBe(0);
});

test('derives ambient color only from confirmed online lighting state', () => {
  expect(confirmedLampColor({ power: true, mode: 'colour', color: { red: 91, green: 157, blue: 225 }, brightness: 680 }, 'online'))
    .toBe('rgb(91 157 225)');
  expect(confirmedLampColor({ power: true, mode: 'white', brightness: 430, temperature: 0 }, 'online'))
    .toBe('rgb(255 190 120)');
  expect(confirmedLampColor({ power: true, mode: 'white', brightness: 430, temperature: 1000 }, 'online'))
    .toBe('rgb(207 225 255)');
  expect(confirmedLampColor({ power: false, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 1000 }, 'online'))
    .toBeNull();
  expect(confirmedLampColor({ power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 1000 }, 'offline'))
    .toBeNull();
  expect(confirmedLampColor(null, 'unknown')).toBeNull();
});

const device = (id: string, name: string): Device => ({
  id, name, model: 'LED BULB W5K', availability: 'online',
  capabilities: {
    power: true, modes: ['white', 'colour'],
    white: { brightness: { minimum: 10, maximum: 1000, step: 1 }, temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' } },
    color: {
      brightness: { minimum: 0, maximum: 1000, step: 1 },
      red: { minimum: 0, maximum: 255, step: 1 }, green: { minimum: 0, maximum: 255, step: 1 }, blue: { minimum: 0, maximum: 255, step: 1 },
    },
  },
  state: { power: true, mode: 'white', brightness: 600, temperature: 400 },
});

test('resolves temporary selection targets once and ignores unknown IDs', () => {
  const first = device('device-a', 'Desk');
  const second = device('device-b', 'Corner');
  const group: Group = { id: 'group-a', name: 'Reading', members: [{ type: 'lamp', id: 'device-b' }], deviceIds: ['device-b'] };

  expect(resolveTargetDevices({ type: 'selection', deviceIds: ['device-a', 'device-a', 'unknown'] }, [first, second], [group]))
    .toEqual([first]);
  expect(resolveTargetDevices({ type: 'group', groupId: 'group-a' }, [first, second], [group]))
    .toEqual([second]);
});
