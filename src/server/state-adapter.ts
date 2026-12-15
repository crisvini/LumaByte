import type { LightingState, RgbColor } from '../shared/contracts.js';
import type { DeviceAlias } from '../shared/capabilities.js';
import { decodeColor } from './profiles.js';

type RawDataPoints = Readonly<Record<string, unknown>>;

function integer(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

export function hsvToRgb(hueValue: number, saturationValue: number, brightnessValue: number): RgbColor {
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

export function rgbToHsv(color: RgbColor): { readonly hue: number; readonly saturation: number; readonly value: number } {
  if (![color.red, color.green, color.blue].every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255)) {
    throw new Error('Color outside range');
  }
  const red = color.red / 255;
  const green = color.green / 255;
  const blue = color.blue / 255;
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  let hue = 0;
  if (delta !== 0) {
    if (maximum === red) hue = 60 * (((green - blue) / delta) % 6);
    else if (maximum === green) hue = 60 * ((blue - red) / delta + 2);
    else hue = 60 * ((red - green) / delta + 4);
  }
  if (hue < 0) hue += 360;
  return {
    hue: Math.round(hue) % 360,
    saturation: maximum === 0 ? 0 : Math.round((delta / maximum) * 1000),
    value: Math.round(maximum * 1000),
  };
}

export function hexToRgb(value: string): RgbColor {
  const hex = value.startsWith('#') ? value.slice(1) : value;
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) throw new Error('Invalid HEX color');
  return {
    red: Number.parseInt(hex.slice(0, 2), 16),
    green: Number.parseInt(hex.slice(2, 4), 16),
    blue: Number.parseInt(hex.slice(4, 6), 16),
  };
}

export function rgbToHex(color: RgbColor): string {
  if (![color.red, color.green, color.blue].every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255)) {
    throw new Error('Color outside range');
  }
  return `#${[color.red, color.green, color.blue].map(channel => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export function percentToNativeBrightness(percent: number): number {
  if (!Number.isFinite(percent) || percent < 1 || percent > 100) throw new Error('Brightness outside range');
  return Math.round(percent * 10);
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
      return { power, mode, color: hsvToRgb(hsv.hue, hsv.saturation, 1000), brightness: hsv.value };
    } catch {
      return null;
    }
  }

  return null;
}
