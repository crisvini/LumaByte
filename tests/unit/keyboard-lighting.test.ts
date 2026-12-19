import { expect, test } from 'vitest';
import type { RgbColor } from '../../src/shared/contracts.js';
import { isKeyboardLightingConfiguration, renderKeyboardLighting } from '../../src/shared/keyboard-lighting.js';

const blue = { red: 0, green: 0, blue: 255 } as const;
const red = { red: 255, green: 0, blue: 0 } as const;

test('accepts only bounded, nonblack static and software effect configurations', () => {
  expect(isKeyboardLightingConfiguration({ mode: 'static', color: red })).toBe(true);
  expect(isKeyboardLightingConfiguration({ mode: 'static', color: { red: 0, green: 0, blue: 0 } })).toBe(false);
  expect(isKeyboardLightingConfiguration({
    mode: 'effect', effect: { effect: 'color-cycle', colors: [red, blue], brightnessPercent: 1, speed: 10 },
  })).toBe(true);
  expect(isKeyboardLightingConfiguration({
    mode: 'effect', effect: { effect: 'wave', colors: [red, blue], brightnessPercent: 100, speed: 5 },
  })).toBe(false);
  expect(isKeyboardLightingConfiguration({
    mode: 'effect', effect: { effect: 'sequence', colors: [red], brightnessPercent: 100, speed: 5 },
  })).toBe(false);
  expect(isKeyboardLightingConfiguration({
    mode: 'effect', effect: { effect: 'pulse', colors: [red], brightnessPercent: 0, speed: 5 },
  })).toBe(false);
});

test('accepts custom sequences from two through eight colors and software parameter bounds', () => {
  const effect = (colors: readonly RgbColor[], brightnessPercent = 1, speed = 1) => ({
    mode: 'effect' as const,
    effect: { effect: 'sequence' as const, colors, brightnessPercent, speed },
  });
  expect(isKeyboardLightingConfiguration(effect([red, blue]))).toBe(true);
  expect(isKeyboardLightingConfiguration(effect(Array.from({ length: 8 }, (_, index) => index % 2 ? blue : red), 100, 10))).toBe(true);
  expect(isKeyboardLightingConfiguration(effect([red]))).toBe(false);
  expect(isKeyboardLightingConfiguration(effect(Array.from({ length: 9 }, (_, index) => index % 2 ? blue : red)))).toBe(false);
  expect(isKeyboardLightingConfiguration(effect([red, blue], 0, 5))).toBe(false);
  expect(isKeyboardLightingConfiguration(effect([red, blue], 101, 5))).toBe(false);
  expect(isKeyboardLightingConfiguration(effect([red, blue], 50, 0))).toBe(false);
  expect(isKeyboardLightingConfiguration(effect([red, blue], 50, 11))).toBe(false);
});

test.each(['rainbow', 'breathing', 'pulse', 'color-cycle', 'sequence', 'shimmer', 'fire', 'sparkle'] as const)(
  'renders %s deterministically without black frames or out-of-range channels', effect => {
    const colors = effect === 'breathing' || effect === 'pulse' || effect === 'shimmer' || effect === 'fire' || effect === 'sparkle' ? [blue] : [red, blue];
    const configuration = { mode: 'effect' as const, effect: { effect, colors, brightnessPercent: 1, speed: 10 } };
    const frames = [0, 100, 2_000, 8_000, 24_000].map(time => renderKeyboardLighting(configuration, time));
    expect(frames.every(frame => frame.red !== 0 || frame.green !== 0 || frame.blue !== 0)).toBe(true);
    expect(frames.every(frame => [frame.red, frame.green, frame.blue].every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255))).toBe(true);
    expect(renderKeyboardLighting(configuration, 1_000)).toEqual(renderKeyboardLighting(configuration, 1_000));
  },
);

test('fire flickers irregularly and sparkle produces brief bright flashes', () => {
  const configuration = (effect: 'fire' | 'sparkle', speed = 5) => ({
    mode: 'effect' as const, effect: { effect, colors: [red], brightnessPercent: 100, speed },
  });
  const fire = Array.from({ length: 100 }, (_, i) => renderKeyboardLighting(configuration('fire'), i * 30));
  const sparkle = Array.from({ length: 100 }, (_, i) => renderKeyboardLighting(configuration('sparkle'), i * 30));
  expect(new Set(fire.map(frame => JSON.stringify(frame))).size).toBeGreaterThan(30);
  expect(sparkle.filter(frame => frame.red > 180).length).toBeGreaterThan(0);
  expect(sparkle.filter(frame => frame.red < 50).length).toBeGreaterThan(30);
  expect(renderKeyboardLighting(configuration('fire', 1), 800)).not.toEqual(renderKeyboardLighting(configuration('fire', 10), 800));
  expect(isKeyboardLightingConfiguration({ mode: 'effect', effect: { ...configuration('sparkle').effect, colors: [red, blue] } })).toBe(false);
});

test('interpolates palettes and custom sequences and scales brightness', () => {
  const cycle = { mode: 'effect' as const, effect: { effect: 'color-cycle' as const, colors: [red, blue], brightnessPercent: 100, speed: 1 } };
  const halfway = renderKeyboardLighting(cycle, 4_000);
  expect(halfway).toEqual({ red: 128, green: 0, blue: 128 });

  const dim = renderKeyboardLighting({ mode: 'effect', effect: { effect: 'pulse', colors: [red], brightnessPercent: 25, speed: 2 } }, 500);
  expect(dim.red).toBeLessThan(255);
  expect(dim.red).toBeGreaterThanOrEqual(1);

  const sequence = { mode: 'effect' as const, effect: { effect: 'sequence' as const, colors: [red, blue], brightnessPercent: 100, speed: 1 } };
  expect(renderKeyboardLighting(sequence, 0)).toEqual(red);
  expect(renderKeyboardLighting(sequence, 1_500)).toEqual({ red: 128, green: 0, blue: 128 });
  expect(renderKeyboardLighting(sequence, 3_000)).toEqual(blue);
  expect(renderKeyboardLighting(sequence, 6_000)).toEqual(red);
});

test('fastest pulse and sequence avoid abrupt changes at the qualified frame interval', () => {
  for (const effect of ['pulse', 'sequence'] as const) {
    const configuration = { mode: 'effect' as const, effect: { effect, colors: effect === 'pulse' ? [red] : [red, blue], brightnessPercent: 100, speed: 10 } };
    const frames = Array.from({ length: 31 }, (_, index) => renderKeyboardLighting(configuration, index * 100));
    for (let index = 1; index < frames.length; index++) {
      expect(Math.abs(frames[index]!.red - frames[index - 1]!.red)).toBeLessThan(55);
      expect(Math.abs(frames[index]!.blue - frames[index - 1]!.blue)).toBeLessThan(55);
    }
  }
});
