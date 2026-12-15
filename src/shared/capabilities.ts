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
