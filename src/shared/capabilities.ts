import type { DeviceCapabilities, PeripheralCapabilities, RgbColor } from './contracts.js';

export type DeviceAlias = 'bulb-1' | 'bulb-2';

const provenCapabilities = {
  power: true,
  modes: ['white', 'colour'],
  white: {
    brightness: { minimum: 10, maximum: 1000, step: 1 },
    temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' },
  },
  color: {
    brightness: { minimum: 0, maximum: 1000, step: 1 },
    red: { minimum: 0, maximum: 255, step: 1 },
    green: { minimum: 0, maximum: 255, step: 1 },
    blue: { minimum: 0, maximum: 255, step: 1 },
  },
} as const satisfies DeviceCapabilities;

export const verifiedLampCapabilities: Readonly<Record<DeviceAlias, DeviceCapabilities>> = {
  'bulb-1': provenCapabilities,
  'bulb-2': provenCapabilities,
};

export const ghoulMk2Capabilities: PeripheralCapabilities = Object.freeze({
  rgb: Object.freeze({
    supportedColors: Object.freeze([]),
    supportedRange: Object.freeze({ minimum: 0, maximum: 255, blackSupported: false }),
    temporary: true,
  }),
  effects: false,
  brightness: false,
  speed: false,
  direction: false,
  lightingPower: false,
});

export function peripheralSupportsRgb(capabilities: PeripheralCapabilities['rgb'], color: RgbColor): boolean {
  if (!capabilities.temporary || ![color.red, color.green, color.blue].every(channel =>
    Number.isInteger(channel) && channel >= 0 && channel <= 255)) return false;
  if (capabilities.supportedColors.some(candidate =>
    candidate.red === color.red && candidate.green === color.green && candidate.blue === color.blue)) return true;

  const range = capabilities.supportedRange;
  if (!range || !Number.isInteger(range.minimum) || !Number.isInteger(range.maximum)
      || range.minimum < 0 || range.maximum > 255 || range.minimum > range.maximum) return false;
  if (![color.red, color.green, color.blue].every(channel => channel >= range.minimum && channel <= range.maximum)) return false;
  return range.blackSupported || color.red !== 0 || color.green !== 0 || color.blue !== 0;
}
