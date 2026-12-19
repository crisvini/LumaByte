import { expect, test } from 'vitest';
import { GhoulMk2RainbowFrame } from '../../src/server/peripherals/ghoul-mk2-rainbow.js';
import { buildGhoulMk2RgbFrame, validateGhoulMk2OutputReport } from '../../src/server/peripherals/ghoul-mk2-protocol.js';

function rainbow(elapsed: number, speed = 10, brightnessPercent = 100) {
  return new GhoulMk2RainbowFrame({
    effect: 'rainbow', colors: [{ red: 1, green: 0, blue: 0 }], speed, brightnessPercent,
  }, elapsed);
}

test('moves a continuous spectrum one position right in 300 ms at maximum speed', () => {
  const start = rainbow(0);
  expect(start.colorAt(1)).toEqual({ r: 255, g: 0, b: 0 });
  expect(start.colorAt(9)).toEqual({ r: 255, g: 85, b: 0 });
  expect(start.colorAt(49)).toEqual({ r: 0, g: 255, b: 0 });
  expect(start.colorAt(97)).toEqual({ r: 0, g: 0, b: 255 });
  expect(rainbow(300).columns.slice(1)).toEqual(start.columns.slice(0, -1));
  expect(rainbow(1000, 1).columns.slice(1)).toEqual(start.columns.slice(0, -1));
  expect(rainbow(30).colorAt(9).g).toBeLessThan(85);
  expect(rainbow(30).colorAt(9).g).toBeGreaterThan(70);
  expect(rainbow(5400).columns).toEqual(start.columns);
  expect(rainbow(0, 10, 50).colorAt(1).r).toBe(128);
});

test.each([1, 100])('encodes simultaneous colors at %i percent with the captured mask and padding', brightness => {
  const pattern = rainbow(930, 5, brightness);
  const frame = buildGhoulMk2RgbFrame(pattern.columns[1], pattern);
  expect(frame.reports).toHaveLength(7);
  const payload = frame.reports.flatMap(report => {
    const { payloadLength } = validateGhoulMk2OutputReport(report);
    return [...report.slice(8, 8 + payloadLength)];
  });
  expect(frame.reports[6]!.slice(56)).toEqual(frame.reports[5]!.slice(56));
  const colors = Array.from({ length: 128 }, (_, i) => payload.slice(i * 3, i * 3 + 3).join(','));
  expect(colors.flatMap((c, i) => c === '0,0,0' ? [i] : [])).toEqual([47,55,63,71,79,87,95,103,111]);
  const distinct = new Set(colors).size - 1; // Exclude inactive slots. Low brightness quantizes neighboring hues.
  if (brightness === 100) expect(distinct).toBe(18);
  else expect(distinct).toBeGreaterThanOrEqual(12);
});
