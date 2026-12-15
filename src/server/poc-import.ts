import { randomUUID } from 'node:crypto';
import { isIPv4 } from 'node:net';
import type { DeviceAlias } from '../shared/capabilities.js';
import { isPrivateOnSubnet } from './network.js';
import type { AppSnapshot, AuthorizedNetwork, DeviceIdentity, DeviceRegistration, TuyaProtocolVersion } from './state-schema.js';

interface PocDeviceRecord {
  readonly id: string;
  readonly cloudProductId?: string;
  readonly lanProductKey?: string;
  readonly observedProductKey?: string;
  readonly host?: string;
  readonly version?: TuyaProtocolVersion;
}

export interface PocRegistration {
  readonly localAddress: string;
  readonly netmask: string;
  readonly devices: Partial<Record<DeviceAlias, PocDeviceRecord>>;
}

const aliases = ['bulb-1', 'bulb-2'] as const satisfies readonly DeviceAlias[];
const names: Readonly<Record<DeviceAlias, string>> = {
  'bulb-1': 'LED BULB W5K',
  'bulb-2': 'Luminaria A60',
};
const versions = new Set<TuyaProtocolVersion>(['3.1', '3.2', '3.3', '3.4', '3.5']);

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function safeText(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) return false;
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

function parseNetwork(value: Record<string, unknown>): AuthorizedNetwork {
  if (typeof value.localAddress !== 'string' || typeof value.netmask !== 'string' ||
      !isIPv4(value.localAddress) || !isIPv4(value.netmask) ||
      !isPrivateOnSubnet(value.localAddress, value.localAddress, value.netmask)) {
    throw new Error('PoC registration is invalid');
  }
  return { localAddress: value.localAddress, netmask: value.netmask };
}

function parsePocDevice(value: unknown, network: AuthorizedNetwork): PocDeviceRecord | undefined {
  const item = object(value);
  if (!item || !safeText(item.id)) return undefined;
  for (const field of ['cloudProductId', 'lanProductKey', 'observedProductKey'] as const) {
    if (item[field] !== undefined && !safeText(item[field])) return undefined;
  }
  if (item.host !== undefined && (typeof item.host !== 'string' || !isIPv4(item.host) || !isPrivateOnSubnet(item.host, network.localAddress, network.netmask))) return undefined;
  if (item.version !== undefined && !versions.has(item.version as TuyaProtocolVersion)) return undefined;
  return {
    id: item.id,
    ...(item.cloudProductId !== undefined && { cloudProductId: item.cloudProductId as string }),
    ...(item.lanProductKey !== undefined && { lanProductKey: item.lanProductKey as string }),
    ...(item.observedProductKey !== undefined && { observedProductKey: item.observedProductKey as string }),
    ...(item.host !== undefined && { host: item.host as string }),
    ...(item.version !== undefined && { version: item.version as TuyaProtocolVersion }),
  };
}

export function parsePocRegistration(value: unknown): PocRegistration {
  const root = object(value);
  const rawDevices = root && object(root.devices);
  if (!root || !rawDevices) throw new Error('PoC registration is invalid');
  const network = parseNetwork(root);
  const devices: Partial<Record<DeviceAlias, PocDeviceRecord>> = {};
  for (const alias of aliases) {
    const parsed = parsePocDevice(rawDevices[alias], network);
    if (parsed) devices[alias] = parsed;
  }
  if (Object.keys(devices).length === 0) throw new Error('PoC registration is invalid');
  return { ...network, devices };
}

function toIdentity(device: PocDeviceRecord): DeviceIdentity {
  return {
    deviceId: device.id,
    ...(device.cloudProductId !== undefined && { cloudProductId: device.cloudProductId }),
    ...(device.lanProductKey !== undefined && { lanProductKey: device.lanProductKey }),
    ...(device.observedProductKey !== undefined && { observedProductKey: device.observedProductKey }),
    ...(device.host !== undefined && { host: device.host }),
    ...(device.version !== undefined && { version: device.version }),
  };
}

export function importPocRegistration(snapshot: AppSnapshot, value: unknown): AppSnapshot {
  if (snapshot.server.mode !== 'production') return snapshot;
  const poc = parsePocRegistration(value);
  const registrations = [...snapshot.registrations];
  const aliasesPresent = new Set(registrations.map(item => item.alias));
  const physicalIdsPresent = new Set(registrations.map(item => item.identity.deviceId));

  for (const alias of aliases) {
    const device = poc.devices[alias];
    if (!device || aliasesPresent.has(alias) || physicalIdsPresent.has(device.id)) continue;
    const registration: DeviceRegistration = {
      publicId: randomUUID(),
      alias,
      name: names[alias],
      identity: toIdentity(device),
    };
    registrations.push(registration);
    aliasesPresent.add(alias);
    physicalIdsPresent.add(device.id);
  }

  return {
    ...snapshot,
    registrations,
    network: snapshot.network ?? { localAddress: poc.localAddress, netmask: poc.netmask },
  };
}
