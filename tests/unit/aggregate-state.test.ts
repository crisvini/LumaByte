import { expect, test } from 'vitest';
import { verifiedLampCapabilities } from '../../src/shared/capabilities.js';
import type { Device, LightingState } from '../../src/shared/contracts.js';
import { aggregateLightingState } from '../../src/shared/aggregate-state.js';

function lamp(id: string, availability: Device['availability'], state: LightingState | null): Device {
  return {
    id,
    name: id,
    model: 'LED BULB W5K',
    availability,
    capabilities: verifiedLampCapabilities['bulb-1'],
    state,
  };
}

test('classifies all-on, all-off, and mixed power independently', () => {
  const white = (power: boolean): LightingState => ({ power, mode: 'white', brightness: 400, temperature: 650 });

  expect(aggregateLightingState([
    lamp('one', 'online', white(true)), lamp('two', 'online', white(true)),
  ]).power).toEqual({ status: 'all-on' });
  expect(aggregateLightingState([
    lamp('one', 'online', white(false)), lamp('two', 'online', white(false)),
  ]).power).toEqual({ status: 'all-off' });
  expect(aggregateLightingState([
    lamp('one', 'online', white(true)), lamp('two', 'online', white(false)),
  ]).power).toEqual({ status: 'mixed' });
});

test('reports empty and unknown members as unknown, and offline members as unavailable', () => {
  expect(aggregateLightingState([])).toEqual({
    deviceCount: 0,
    power: { status: 'unknown' },
    mode: { status: 'unknown' },
    color: { status: 'unknown' },
    brightness: { status: 'unknown' },
    temperature: { status: 'unknown' },
  });

  const unknown = aggregateLightingState([lamp('one', 'unknown', null)]);
  expect(unknown.power.status).toBe('unknown');
  expect(unknown.brightness.status).toBe('unknown');

  const offline = aggregateLightingState([
    lamp('one', 'online', { power: true, mode: 'white', brightness: 400, temperature: 650 }),
    lamp('two', 'offline', { power: true, mode: 'white', brightness: 400, temperature: 650 }),
  ]);
  expect(offline.power).toEqual({ status: 'unavailable' });
  expect(offline.mode).toEqual({ status: 'unavailable' });
  expect(offline.temperature).toEqual({ status: 'unavailable' });
});

test('returns mixed color and brightness without averaging device values', () => {
  const state = aggregateLightingState([
    lamp('one', 'online', { power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 200 }),
    lamp('two', 'online', { power: true, mode: 'colour', color: { red: 0, green: 0, blue: 255 }, brightness: 600 }),
  ]);

  expect(state.mode).toEqual({ status: 'uniform', value: 'colour' });
  expect(state.color).toEqual({ status: 'mixed' });
  expect(state.brightness).toEqual({ status: 'mixed' });
  expect(state.temperature).toEqual({ status: 'not-applicable' });
});

test('does not compare mode-dependent values across white and color devices', () => {
  const state = aggregateLightingState([
    lamp('one', 'online', { power: true, mode: 'white', brightness: 400, temperature: 650 }),
    lamp('two', 'online', { power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 400 }),
  ]);

  expect(state.mode).toEqual({ status: 'mixed' });
  expect(state.color).toEqual({ status: 'not-applicable' });
  expect(state.brightness).toEqual({ status: 'not-applicable' });
  expect(state.temperature).toEqual({ status: 'not-applicable' });
});

test('compares white brightness and relative temperature only for white devices', () => {
  const state = aggregateLightingState([
    lamp('one', 'online', { power: true, mode: 'white', brightness: 400, temperature: 650 }),
    lamp('two', 'online', { power: false, mode: 'white', brightness: 400, temperature: 650 }),
  ]);

  expect(state.power).toEqual({ status: 'mixed' });
  expect(state.brightness).toEqual({ status: 'uniform', value: 400 });
  expect(state.temperature).toEqual({ status: 'uniform', value: 650 });
  expect(state.color).toEqual({ status: 'not-applicable' });
});
