import type { LightingState } from '../shared/contracts.js';
import type { DeviceAlias } from '../shared/capabilities.js';
import { decodeColor } from './profiles.js';

type RawDataPoints = Readonly<Record<string, unknown>>;

function integer(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

function hsvToRgb(hueValue: number, saturationValue: number, brightnessValue: number): { red: number; green: number; blue: number } {
  const hue = hueValue % 360;
  const saturation = saturationValue / 1000;
  const brightness = brightnessValue / 1000;
  const chroma = brightness * saturation;
  const secondary = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
  const offset = brightness - chroma;

  let rgb: readonly [number, number, number];
  if (hue < 60) rgb = [chroma, secondary, 0];
  else if (hue < 120) rgb = [secondary, chroma, 0];
  else if (hue < 180) rgb = [0, chroma, secondary];
  else if (hue < 240) rgb = [0, secondary, chroma];
  else if (hue < 300) rgb = [secondary, 0, chroma];
  else rgb = [chroma, 0, secondary];
  const [red, green, blue] = rgb;

  return {
    red: Math.round((red + offset) * 255),
    green: Math.round((green + offset) * 255),
    blue: Math.round((blue + offset) * 255),
  };
}

export function normalizeDataPoints(_alias: DeviceAlias, dataPoints: RawDataPoints): LightingState | null {
  if (typeof dataPoints['20'] !== 'boolean') return null;
  const power = dataPoints['20'];
  const mode = dataPoints['21'];

  if (mode === 'white') {
    const brightness = dataPoints['22'];
    const temperature = dataPoints['23'];
    if (!integer(brightness, 10, 1000) || !integer(temperature, 0, 1000)) return null;
    return { power, mode, brightness, temperature };
  }

  if (mode === 'colour' && typeof dataPoints['24'] === 'string') {
    try {
      const hsv = decodeColor(dataPoints['24']);
      return { power, mode, color: hsvToRgb(hsv.hue, hsv.saturation, hsv.value) };
    } catch {
      return null;
    }
  }

  return null;
}
