import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeDataPoints } from '../src/server/state-adapter.js';
import { encodeColor } from '../src/server/profiles.js';

test('normalizes complete white reports to the shared contract', () => {
  assert.deepEqual(normalizeDataPoints('bulb-1', { '20': true, '21': 'white', '22': 500, '23': 700 }), {
    power: true,
    mode: 'white',
    brightness: 500,
    temperature: 700,
  });
});

test('converts the HSV wire value to canonical RGB and preserves its brightness', () => {
  const points = { '20': true, '21': 'colour', '24': encodeColor({ hue: 0, saturation: 1000, value: 500 }) };
  assert.deepEqual(normalizeDataPoints('bulb-2', points), {
    power: true,
    mode: 'colour',
    color: { red: 255, green: 0, blue: 0 },
    brightness: 500,
  });
});

test('keeps incomplete, unsupported, and malformed reports explicitly unknown', () => {
  assert.equal(normalizeDataPoints('bulb-1', { '20': true, '21': 'white', '22': 500 }), null);
  assert.equal(normalizeDataPoints('bulb-1', { '20': true, '21': 'scene', '22': 500, '23': 700 }), null);
  assert.equal(normalizeDataPoints('bulb-1', { '20': true, '21': 'colour', '24': 'not-a-color' }), null);
  assert.equal(normalizeDataPoints('bulb-1', { '20': 'true', '21': 'white', '22': 500, '23': 700 }), null);
  assert.equal(normalizeDataPoints('bulb-1', { '20': true, '21': 'white', '22': 1001, '23': 700 }), null);
});
