import type { KeyboardEffectConfiguration, KeyboardLightingConfiguration, KeyboardSoftwareEffect, RgbColor } from './contracts.js';

export const keyboardSoftwareEffects = ['rainbow', 'breathing', 'pulse', 'color-cycle', 'sequence', 'shimmer', 'fire', 'sparkle'] as const satisfies readonly KeyboardSoftwareEffect[];
const effects = new Set<string>(keyboardSoftwareEffects);

function isColor(value: unknown): value is RgbColor {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return Object.keys(candidate).length === 3 && ['red', 'green', 'blue'].every(key =>
    Number.isInteger(candidate[key]) && Number(candidate[key]) >= 0 && Number(candidate[key]) <= 255) &&
    (Number(candidate.red) !== 0 || Number(candidate.green) !== 0 || Number(candidate.blue) !== 0);
}

export function isKeyboardLightingConfiguration(value: unknown): value is KeyboardLightingConfiguration {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const configuration = value as Record<string, unknown>;
  if (configuration.mode === 'static') {
    return Object.keys(configuration).length === 2 && isColor(configuration.color);
  }
  if (configuration.mode !== 'effect' || Object.keys(configuration).length !== 2 ||
      !configuration.effect || typeof configuration.effect !== 'object' || Array.isArray(configuration.effect)) return false;
  const effect = configuration.effect as Record<string, unknown>;
  if (Object.keys(effect).length !== 4 || typeof effect.effect !== 'string' || !effects.has(effect.effect) ||
      !Array.isArray(effect.colors) || effect.colors.length < 1 || effect.colors.length > 8 ||
      !effect.colors.every(isColor) || !Number.isInteger(effect.brightnessPercent) ||
      Number(effect.brightnessPercent) < 1 || Number(effect.brightnessPercent) > 100 ||
      !Number.isInteger(effect.speed) || Number(effect.speed) < 1 || Number(effect.speed) > 10) return false;
  if ((effect.effect === 'color-cycle' || effect.effect === 'sequence') && effect.colors.length < 2) return false;
  if ((effect.effect === 'breathing' || effect.effect === 'pulse' || effect.effect === 'shimmer' || effect.effect === 'fire' || effect.effect === 'sparkle') && effect.colors.length !== 1) return false;
  return true;
}

export function keyboardLightingInitialColor(configuration: KeyboardLightingConfiguration): RgbColor {
  if (configuration.mode === 'static') return configuration.color;
  if (configuration.effect.effect === 'rainbow') return { red: 254, green: 0, blue: 0 };
  return configuration.effect.colors[0] ?? { red: 254, green: 0, blue: 0 };
}

export function renderRainbowColumn(settings: KeyboardEffectConfiguration, elapsedMs: number, column: number): RgbColor {
  const period = 18_000 - (settings.speed - 1) * 1_400;
  const phase = column / 18 - (elapsedMs % period) / period;
  return scaleNonblack(hsvToRgb(phase - Math.floor(phase)), settings.brightnessPercent / 100);
}

/** Render a uniform effect or the reference color for Rainbow. */
export function renderKeyboardLighting(configuration: KeyboardLightingConfiguration, elapsedMs: number): RgbColor {
  if (configuration.mode === 'static') return configuration.color;
  const settings = configuration.effect;
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const speed = settings.speed;
  let color: RgbColor;
  let level = settings.brightnessPercent / 100;

  switch (settings.effect) {
    case 'rainbow':
      return renderRainbowColumn(settings, elapsed, 0);
    case 'breathing': {
      const phase = (elapsed / (10_000 - (speed - 1) * 750)) % 1;
      level *= 0.06 + 0.94 * (0.5 - 0.5 * Math.cos(phase * Math.PI * 2));
      color = settings.colors[0]!;
      break;
    }
    case 'pulse': {
      const phase = (elapsed / (8_000 - (speed - 1) * 600)) % 1;
      const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
      level *= 0.08 + 0.92 * wave * wave;
      color = settings.colors[0]!;
      break;
    }
    case 'shimmer': {
      const time = elapsed * (0.45 + speed * 0.075) / 1000;
      level *= 0.76 + 0.15 * Math.sin(time * 2.4) + 0.09 * Math.sin(time * 5.3 + 0.7);
      color = settings.colors[0]!;
      break;
    }
    case 'fire': {
      // A deterministic, irregular flame flicker; the selected color tints the flame.
      const t = elapsed * (0.5 + speed * 0.15) / 1000;
      const flicker = 0.5 + 0.5 * Math.sin(t * 8.1 + Math.sin(t * 2.7) * 1.7) * Math.sin(t * 3.7 + 0.8);
      color = interpolate(settings.colors[0]!, { red: 255, green: 85, blue: 0 }, 0.35 + flicker * 0.45);
      level *= 0.25 + flicker * 0.75;
      break;
    }
    case 'sparkle': {
      // Short, irregular flashes against a dim base, across the whole board.
      const t = elapsed * (0.5 + speed * 0.15) / 1000;
      const cycle = Math.floor(t * 2);
      const phase = (t * 2) - cycle;
      const peak = 0.2 + 0.6 * pseudoRandom(cycle);
      const flash = Math.max(0, 1 - Math.abs(phase - peak) / 0.1);
      color = interpolate(settings.colors[0]!, { red: 255, green: 255, blue: 255 }, flash * 0.65);
      level *= 0.12 + flash * 0.88;
      break;
    }
    case 'color-cycle': {
      const phase = (elapsed / (16_000 - (speed - 1) * 1_200)) % 1;
      const scaled = phase * settings.colors.length;
      const index = Math.floor(scaled);
      color = interpolate(settings.colors[index % settings.colors.length]!, settings.colors[(index + 1) % settings.colors.length]!, scaled - index);
      break;
    }
    case 'sequence': {
      const stepMs = 3_000 - (speed - 1) * 200;
      const position = elapsed / stepMs;
      const index = Math.floor(position) % settings.colors.length;
      const progress = position - Math.floor(position);
      const eased = progress * progress * (3 - 2 * progress);
      color = interpolate(settings.colors[index]!, settings.colors[(index + 1) % settings.colors.length]!, eased);
      break;
    }
  }

  return scaleNonblack(color, level);
}

function pseudoRandom(value: number): number {
  const result = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return result - Math.floor(result);
}

function scaleNonblack(color: RgbColor, level: number): RgbColor {
  const scaled = {
    red: Math.round(color.red * level),
    green: Math.round(color.green * level),
    blue: Math.round(color.blue * level),
  };
  if (scaled.red !== 0 || scaled.green !== 0 || scaled.blue !== 0) return scaled;
  const channel = color.red >= color.green && color.red >= color.blue ? 'red'
    : color.green >= color.blue ? 'green' : 'blue';
  return { ...scaled, [channel]: 1 };
}

function interpolate(from: RgbColor, to: RgbColor, position: number): RgbColor {
  return {
    red: Math.round(from.red + (to.red - from.red) * position),
    green: Math.round(from.green + (to.green - from.green) * position),
    blue: Math.round(from.blue + (to.blue - from.blue) * position),
  };
}

function hsvToRgb(hue: number): RgbColor {
  const sector = hue * 6;
  const index = Math.floor(sector);
  const fraction = sector - index;
  const rising = Math.round(255 * fraction);
  const falling = 255 - rising;
  switch (index % 6) {
    case 0: return { red: 255, green: rising, blue: 0 };
    case 1: return { red: falling, green: 255, blue: 0 };
    case 2: return { red: 0, green: 255, blue: rising };
    case 3: return { red: 0, green: falling, blue: 255 };
    case 4: return { red: rising, green: 0, blue: 255 };
    default: return { red: 255, green: 0, blue: falling };
  }
}

export function copyKeyboardEffect(effect: KeyboardEffectConfiguration): KeyboardEffectConfiguration {
  return { ...effect, colors: effect.colors.map(color => ({ ...color })) };
}
