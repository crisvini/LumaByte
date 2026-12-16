import type { CommandTarget, Device, DeviceAvailability, Group, LightingState, RgbColor } from '../shared/contracts.js';

export function parseHexColor(value: string): RgbColor | undefined {
  const normalized = value.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return undefined;
  return {
    red: Number.parseInt(normalized.slice(0, 2), 16),
    green: Number.parseInt(normalized.slice(2, 4), 16),
    blue: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

export function formatHexColor(color: RgbColor): string {
  const channel = (value: number) => Math.min(255, Math.max(0, Math.round(value))).toString(16).padStart(2, '0');
  return `#${channel(color.red)}${channel(color.green)}${channel(color.blue)}`.toUpperCase();
}

export function toBrightnessPercent(state: LightingState): number {
  return Math.min(100, Math.max(0, Math.round(state.brightness / 10)));
}

export function confirmedLampColor(state: LightingState | null, availability: DeviceAvailability): string | null {
  if (availability !== 'online' || state?.power !== true) return null;
  if (state.mode === 'colour') return `rgb(${state.color.red} ${state.color.green} ${state.color.blue})`;

  const ratio = Math.min(1000, Math.max(0, state.temperature)) / 1000;
  const warm = [255, 190, 120];
  const cool = [207, 225, 255];
  const channels = warm.map((channel, index) => Math.round(channel + ((cool[index] ?? channel) - channel) * ratio));
  return `rgb(${channels.join(' ')})`;
}

export function resolveTargetDevices(
  target: CommandTarget | null,
  devices: readonly Device[],
  groups: readonly Group[],
): readonly Device[] {
  if (target === null) return [];
  if (target.type === 'all') return devices;
  if (target.type === 'device') return devices.filter(device => device.id === target.deviceId);

  const requestedIds = target.type === 'group'
    ? groups.find(group => group.id === target.groupId)?.deviceIds ?? []
    : target.deviceIds;
  const uniqueIds = new Set(requestedIds);
  return devices.filter(device => uniqueIds.has(device.id));
}
