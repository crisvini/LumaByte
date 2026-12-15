import { expect, test } from 'vitest';
import * as adapter from '../../src/server/state-adapter.js';

type Rgb = { readonly red: number; readonly green: number; readonly blue: number };
type Hsv = { readonly hue: number; readonly saturation: number; readonly value: number };

function exportedFunction<T>(name: string): T {
  const value = (adapter as unknown as Record<string, unknown>)[name];
  expect(value, `${name} must be exported`).toBeTypeOf('function');
  return value as T;
}

test('converts primary RGB colors to HSV and back', () => {
  const rgbToHsv = exportedFunction<(color: Rgb) => Hsv>('rgbToHsv');
  const hsvToRgb = exportedFunction<(hue: number, saturation: number, value: number) => Rgb>('hsvToRgb');

  expect(rgbToHsv({ red: 255, green: 0, blue: 0 })).toEqual({ hue: 0, saturation: 1000, value: 1000 });
  expect(rgbToHsv({ red: 0, green: 255, blue: 0 })).toEqual({ hue: 120, saturation: 1000, value: 1000 });
  expect(rgbToHsv({ red: 0, green: 0, blue: 255 })).toEqual({ hue: 240, saturation: 1000, value: 1000 });
  expect(hsvToRgb(90, 1000, 1000)).toEqual({ red: 128, green: 255, blue: 0 });
});

test('converts HEX and RGB without changing channel values', () => {
  const hexToRgb = exportedFunction<(value: string) => Rgb>('hexToRgb');
  const rgbToHex = exportedFunction<(color: Rgb) => string>('rgbToHex');

  expect(hexToRgb('#17A2B8')).toEqual({ red: 23, green: 162, blue: 184 });
  expect(rgbToHex({ red: 23, green: 162, blue: 184 })).toBe('#17A2B8');
  expect(() => hexToRgb('#12XZ89')).toThrow();
});

test('maps brightness percentages to native values with minimum distinct from power off', () => {
  const percentToNativeBrightness = exportedFunction<(percent: number) => number>('percentToNativeBrightness');

  expect(percentToNativeBrightness(1)).toBe(10);
  expect(percentToNativeBrightness(12.4)).toBe(124);
  expect(percentToNativeBrightness(100)).toBe(1000);
  expect(() => percentToNativeBrightness(0)).toThrow();
  expect(() => percentToNativeBrightness(101)).toThrow();
});

test('normalizes DP24 color and brightness independently', () => {
  expect(adapter.normalizeDataPoints('bulb-1', { '20': true, '21': 'colour', '24': '000003e803e8' })).toEqual({
    power: true,
    mode: 'colour',
    color: { red: 255, green: 0, blue: 0 },
    brightness: 1000,
  });
});
