import { expect, test } from 'vitest';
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

test.each(['rainbow', 'breathing', 'pulse', 'color-cycle', 'sequence'] as const)(
  'renders %s deterministically without black frames or out-of-range channels', effect => {
    const colors = effect === 'breathing' || effect === 'pulse' ? [blue] : [red, blue];
    const configuration = { mode: 'effect' as const, effect: { effect, colors, brightnessPercent: 1, speed: 10 } };
    const frames = [0, 100, 2_000, 8_000, 24_000].map(time => renderKeyboardLighting(configuration, time));
    expect(frames.every(frame => frame.red !== 0 || frame.green !== 0 || frame.blue !== 0)).toBe(true);
    expect(frames.every(frame => [frame.red, frame.green, frame.blue].every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255))).toBe(true);
    expect(renderKeyboardLighting(configuration, 1_000)).toEqual(renderKeyboardLighting(configuration, 1_000));
  },
);

test('interpolates a palette, scales brightness, and holds custom sequence colors for each step', () => {
  const cycle = { mode: 'effect' as const, effect: { effect: 'color-cycle' as const, colors: [red, blue], brightnessPercent: 100, speed: 1 } };
  const halfway = renderKeyboardLighting(cycle, 2_000);
  expect(halfway).toEqual({ red: 128, green: 0, blue: 128 });

  const dim = renderKeyboardLighting({ mode: 'effect', effect: { effect: 'pulse', colors: [red], brightnessPercent: 25, speed: 2 } }, 500);
  expect(dim.red).toBeLessThan(255);
  expect(dim.red).toBeGreaterThanOrEqual(1);

  const sequence = { mode: 'effect' as const, effect: { effect: 'sequence' as const, colors: [red, blue], brightnessPercent: 100, speed: 1 } };
  expect(renderKeyboardLighting(sequence, 0)).toEqual(red);
  expect(renderKeyboardLighting(sequence, 1_499)).toEqual(red);
  expect(renderKeyboardLighting(sequence, 1_500)).toEqual(blue);
});
