import type { DeviceCapabilities } from './contracts.js';

export type DeviceAlias = 'bulb-1' | 'bulb-2';

const provenCapabilities = {
  power: true,
  modes: ['white', 'colour'],
  white: {
    brightness: { minimum: 10, maximum: 1000, step: 1 },
    temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' },
  },
  color: {
    hue: { minimum: 0, maximum: 360, step: 1 },
    saturation: { minimum: 0, maximum: 1000, step: 1 },
    value: { minimum: 0, maximum: 1000, step: 1 },
  },
} as const satisfies DeviceCapabilities;

export const verifiedLampCapabilities: Readonly<Record<DeviceAlias, DeviceCapabilities>> = {
  'bulb-1': provenCapabilities,
  'bulb-2': provenCapabilities,
};
