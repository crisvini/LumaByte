import type { KeyboardEffectConfiguration, KeyboardLightingConfiguration, KeyboardSoftwareEffect, RgbColor } from './contracts.js';

export const lightingNames = {
  rainbow: 'Rainbow', corrugated: 'Corrugated', cloud: 'Cloud', serpentine: 'Serpentine', spectrum: 'Spectrum',
  breath: 'Breath', normal: 'Normal', stars: 'Stars', flowers: 'Flowers', roll: 'Roll', wave: 'Wave',
  cartoon: 'Cartoon', rain: 'Rain',
} as const;
export type VisibleEffect = keyof typeof lightingNames;
export function visibleEffect(name: KeyboardSoftwareEffect): name is VisibleEffect {
  return Object.hasOwn(lightingNames, name);
}

export const directionLabels: Partial<Record<KeyboardSoftwareEffect, readonly [string, string]>> = {
  rainbow: ['Left to right', 'Right to left'],
  corrugated: ['Right to left', 'Left to right'],
  cloud: ['Right to left', 'Left to right'],
  serpentine: ['Forward', 'Reverse'],
  flowers: ['Forward', 'Reverse'],
  roll: ['Bottom to top', 'Top to bottom'],
  rain: ['Top to bottom', 'Bottom to top'],
};

export function animationSpeed(settings: KeyboardEffectConfiguration): number {
  return settings.speedMultiplier ?? (settings.effect === 'rainbow' ? 12_400 / (18_000 - (settings.speed - 1) * 1_400) : 1);
}

export const keyboardSoftwareEffects = [...Object.keys(lightingNames) as VisibleEffect[], 'breathing', 'pulse', 'color-cycle', 'sequence', 'shimmer', 'fire', 'sparkle'] as const satisfies readonly KeyboardSoftwareEffect[];
const effects = new Set<string>(keyboardSoftwareEffects);

function integerInRange(value: unknown, minimum: number, maximum: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum;
}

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
  if (Object.keys(effect).some(key => !['effect', 'colors', 'brightnessPercent', 'speed', 'speedMultiplier', 'direction', 'patternSize', 'density', 'trailLength'].includes(key)) || typeof effect.effect !== 'string' || !effects.has(effect.effect) ||
      !Array.isArray(effect.colors) || effect.colors.length < 1 || effect.colors.length > 8 ||
      !effect.colors.every(isColor) || !Number.isInteger(effect.brightnessPercent) ||
      Number(effect.brightnessPercent) < 1 || Number(effect.brightnessPercent) > 100 ||
      !Number.isInteger(effect.speed) || Number(effect.speed) < 1 || Number(effect.speed) > 10) return false;
  const name = effect.effect as KeyboardSoftwareEffect;
  if (visibleEffect(name) && name !== 'rainbow' && effect.colors.length !== 1) return false;
  if ('speedMultiplier' in effect && (!visibleEffect(name) || name === 'normal' || typeof effect.speedMultiplier !== 'number' ||
      !Number.isInteger(effect.speedMultiplier * 4) || effect.speedMultiplier < 0.25 || effect.speedMultiplier > 5)) return false;
  if ('direction' in effect && (!directionLabels[name] || (effect.direction !== 'forward' && effect.direction !== 'reverse'))) return false;
  if ('patternSize' in effect && (name !== 'rainbow' || !integerInRange(effect.patternSize, 6, 18))) return false;
  if ('density' in effect && (name !== 'stars' || !integerInRange(effect.density, 1, 24))) return false;
  if ('trailLength' in effect && (!['wave', 'cartoon', 'stars'].includes(name) || !integerInRange(effect.trailLength, 2, 12))) return false;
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
  const period = 12_400 / animationSpeed(settings);
  const phase = column / (settings.patternSize ?? 18) - (settings.direction === 'reverse' ? -1 : 1) * (elapsedMs % period) / period;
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
    case 'normal':
      color = settings.colors[0]!;
      break;
    case 'breath': {
      const phase = (elapsed * animationSpeed(settings) / 2000) % 1;
      level *= (1 - Math.abs(phase * 2 - 1)) ** 1.8;
      color = settings.colors[0]!;
      break;
    }
    case 'spectrum':
      color = spectrumColor(elapsed * animationSpeed(settings) / 3000);
      break;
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
    default:
      throw new Error('This effect requires the Ghoul spatial renderer');
  }

  return scaleNonblack(color, level);
}

function pseudoRandom(value: number): number {
  const result = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return result - Math.floor(result);
}

export function spectrumColor(phase: number): RgbColor {
  const color = hsvToRgb(phase - Math.floor(phase));
  const gamma = (channel: number) => Math.round(254 * (channel / 255) ** 1.7);
  return { red: gamma(color.red), green: gamma(color.green), blue: gamma(color.blue) };
}

export function scaleNonblack(color: RgbColor, level: number): RgbColor {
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
