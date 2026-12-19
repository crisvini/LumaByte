import type { KeyboardEffectConfiguration, KeyboardLightingConfiguration } from '../../shared/contracts.js';
import { animationSpeed, renderKeyboardLighting, scaleNonblack, spectrumColor, visibleEffect } from '../../shared/keyboard-lighting.js';
import { GhoulMk2RainbowFrame, positions } from './ghoul-mk2-rainbow.js';
import type { GhoulMk2Rgb } from './ghoul-mk2-protocol.js';
import { cartoon, flowers, rain, roll, serpentine, wave } from './ghoul-mk2-timing.js';

const activeSlots = positions.flatMap((position, slot) => position < 0 ? [] : [slot]);
const slotIndex = positions.map((_, slot) => activeSlots.indexOf(slot));
const cycle = (phase: number) => phase - Math.floor(phase);

// Interpolate the measured intensity envelope between landmarks. Darkness
// is limited to the smallest nonblack value by scaleNonblack.
function envelope(phase: number, samples: readonly number[]): number {
  const offset = cycle(phase) * samples.length;
  const i = Math.floor(offset);
  return (samples[i]! + (samples[(i + 1) % samples.length]! - samples[i]!) * (offset - i)) / 254;
}
const ridge = [254, 195, 144, 102, 68, 40, 20, 40, 68, 102, 144, 195];
const cloud = [254, 198, 150, 107, 71, 40, 21, 7, 0, 0, 0, 0, 0, 0, 0, 94];
const drop = [254, 173, 107, 59, 22, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 112];
const decay = [213, 133, 63, 23, 7, 5, 3, 1, 0];
const waveDecay = [173, 93, 33, 15, 6, 4, 2, 0];

function flash(age: number, curve: readonly number[], length = curve.length - 1): number {
  if (age > 0) age *= (curve.length - 1) / length;
  if (age < -1 || age >= curve.length - 1) return 0;
  const i = Math.floor(age);
  const from = curve[i] ?? 0;
  return (from + (curve[i + 1]! - from) * (age - i)) / 254;
}

function pulses(tick: number, length: number, peaks: readonly number[], curve: readonly number[], trail?: number): number {
  let level = 0;
  for (const peak of peaks) {
    const age = cycle((tick - peak) / length) * length;
    level = Math.max(level, flash(age, curve, trail), flash(age - length, curve, trail));
  }
  return level;
}

function stars(tick: number, slot: number, density = 11, trail = 8): number {
  // Approximately eleven new lights per 31 ms in the reference. A stateless
  // hash keeps the same animation timeline when frames are skipped.
  let level = 0;
  for (let t = Math.floor(tick) + 1; t > tick - trail; t--) {
    let seed = Math.imul(t, 0x9e3779b1) ^ Math.imul(slot + 1, 0x85ebca6b);
    seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
    seed = Math.imul(seed ^ (seed >>> 15), 0x846ca68b);
    if ((seed >>> 0) / 2 ** 32 < density / 119) level = Math.max(level, flash(tick - t, decay, trail));
  }
  return level;
}

function sample(settings: KeyboardEffectConfiguration, time: number, index: number, slot: number): GhoulMk2Rgb {
  const x = positions[slot]! - 1;
  let color = settings.colors[0]!;
  let level = 1;
  switch (settings.effect) {
    case 'corrugated':
      level = envelope(time / 1500 + x / 13.8 - 0.39, ridge);
      break;
    case 'cloud':
      level = envelope(time / 2000 + x / 18.4 - 0.12, cloud);
      break;
    case 'serpentine':
    case 'rain': {
      const snake = settings.effect === 'serpentine';
      const phase = (snake ? serpentine : rain)[index]!;
      if (phase < 0) color = snake ? { red: 254, green: 199, blue: 0 } : { red: 0, green: 254, blue: 17 };
      else level = envelope(time / 1500 - phase / 1000, snake ? ridge : drop);
      break;
    }
    case 'flowers':
    case 'roll':
      color = spectrumColor(time / 3000 - (settings.effect === 'roll' ? roll : flowers)[index]! / 1000);
      break;
    case 'wave':
      level = pulses(time / 31.25, 12, wave[index]!, waveDecay, settings.trailLength);
      break;
    case 'cartoon':
      level = pulses(time / 31, 50, cartoon[index]!, decay, settings.trailLength);
      break;
    case 'stars':
      level = stars(time / 31, slot, settings.density, settings.trailLength);
      break;
    default:
      throw new Error('Unsupported spatial effect');
  }
  const rgb = scaleNonblack(color, level * settings.brightnessPercent / 100);
  return { r: rgb.red, g: rgb.green, b: rgb.blue };
}

export class GhoulMk2EffectFrame {
  readonly columns: readonly GhoulMk2Rgb[];

  constructor(settings: KeyboardEffectConfiguration, time: number) {
    this.columns = activeSlots.map((slot, index) => sample(settings, time, index, slot));
  }

  colorAt(slot: number): GhoulMk2Rgb {
    return this.columns[slotIndex[slot]!]!;
  }
}

/** Advance from the manager's monotonic clock, preserving phase across edits. */
export class LightingTimeline {
  private time = 0;
  private last = 0;

  constructor(public configuration: KeyboardLightingConfiguration) {}

  render(elapsed: number) {
    const configuration = this.configuration;
    if (configuration.mode === 'effect' && visibleEffect(configuration.effect.effect)) {
      const settings = configuration.effect;
      this.time += (elapsed - this.last) * animationSpeed(settings) * (settings.direction === 'reverse' ? -1 : 1);
      this.last = elapsed;
      const normalized = { ...settings, speedMultiplier: 1, direction: 'forward' as const };
      if (settings.effect === 'rainbow') return new GhoulMk2RainbowFrame(normalized, this.time);
      if (!['normal', 'spectrum', 'breath'].includes(settings.effect)) return new GhoulMk2EffectFrame(settings, this.time);
      const rgb = renderKeyboardLighting({ mode: 'effect', effect: normalized }, this.time);
      return { r: rgb.red, g: rgb.green, b: rgb.blue };
    }
    const rgb = renderKeyboardLighting(configuration, elapsed);
    return { r: rgb.red, g: rgb.green, b: rgb.blue };
  }
}
