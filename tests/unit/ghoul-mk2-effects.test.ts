import { expect, test } from 'vitest';
import type { KeyboardEffectConfiguration, KeyboardSoftwareEffect } from '../../src/shared/contracts.js';
import { directionLabels, isKeyboardLightingConfiguration, lightingNames } from '../../src/shared/keyboard-lighting.js';
import { LightingTimeline } from '../../src/server/peripherals/ghoul-mk2-effects.js';
import { buildGhoulMk2RgbFrame, validateGhoulMk2OutputReport } from '../../src/server/peripherals/ghoul-mk2-protocol.js';
import { selectKeyboardLightingConfiguration } from '../../src/server/state-schema.js';

function settings(effect: KeyboardSoftwareEffect, overrides: Partial<KeyboardEffectConfiguration> = {}) {
  return { mode: 'effect' as const, effect: { effect, colors: [{ red: 255, green: 255, blue: 255 }],
    brightnessPercent: 100, speed: 5, ...overrides } };
}

function frame(timeline: LightingTimeline, elapsed: number) {
  const value = timeline.render(elapsed);
  const encoded = 'columns' in value ? buildGhoulMk2RgbFrame(value.columns[1], value) : buildGhoulMk2RgbFrame(value);
  const bytes = encoded.reports.flatMap(report => {
    const { payloadLength } = validateGhoulMk2OutputReport(report);
    return Array.from(report.slice(8, 8 + payloadLength));
  });
  return Array.from({ length: 128 }, (_, i) => bytes.slice(i * 3, i * 3 + 3).join(','));
}

test.each(Object.keys(lightingNames) as KeyboardSoftwareEffect[])('%s respects the nonblack slot mask and elapsed time', effect => {
  const config = settings(effect);
  expect(isKeyboardLightingConfiguration(config)).toBe(true);
  const timeline = new LightingTimeline(config);
  const first = frame(timeline, 0);
  const samples = [30, 120, 330, 480, 930, 1440].map(time => frame(timeline, time));
  for (const sample of samples) {
    expect(sample.flatMap((value, i) => value === '0,0,0' ? [i] : [])).toEqual([47, 55, 63, 71, 79, 87, 95, 103, 111]);
  }
  if (effect === 'normal') expect(samples[3]).toEqual(first);
  else expect(samples.some(sample => sample.join() !== first.join())).toBe(true);
  if (!['spectrum', 'breath', 'normal'].includes(effect)) expect(samples.some(sample => new Set(sample).size > 3)).toBe(true);
  expect(frame(new LightingTimeline(settings(effect, { speedMultiplier: 2 })), 240)).toEqual(samples[3]);
  if (directionLabels[effect]) {
    timeline.configuration = settings(effect, { direction: 'reverse' });
    expect(frame(timeline, 2400)).toEqual(samples[3]);
  }
});

test('validates multiplier steps and rejects meaningless direction or speed', () => {
  for (const speedMultiplier of [0, 0.3, 5.25, Infinity]) {
    expect(isKeyboardLightingConfiguration(settings('rain', { speedMultiplier }))).toBe(false);
  }
  expect(isKeyboardLightingConfiguration(settings('rain', { speedMultiplier: 0.25 }))).toBe(true);
  expect(isKeyboardLightingConfiguration(settings('rain', { speedMultiplier: 5 }))).toBe(true);
  expect(isKeyboardLightingConfiguration(settings('stars', { direction: 'reverse' }))).toBe(false);
  expect(isKeyboardLightingConfiguration(settings('normal', { speedMultiplier: 1 }))).toBe(false);
});

test('preserves independent parameters across effect and static changes', () => {
  const cloud = settings('cloud', { speedMultiplier: 3.5, direction: 'reverse' });
  const roll = settings('roll', { speedMultiplier: 0.5 });
  const previous = selectKeyboardLightingConfiguration([], 'keyboard', cloud);
  const next = selectKeyboardLightingConfiguration(previous, 'keyboard', roll);
  const solid = selectKeyboardLightingConfiguration(next, 'keyboard', { mode: 'static', color: { red: 1, green: 2, blue: 3 } });
  expect(solid[0]?.effectSettings).toEqual([cloud.effect, roll.effect]);
  expect(solid[0]?.previousEffect).toEqual(roll.effect);
});
