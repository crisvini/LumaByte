import { isIPv4 } from 'node:net';
import type { Group, LightingState, Preferences, Preset, RgbColor } from '../shared/contracts.js';
import type { DeviceAlias } from '../shared/capabilities.js';
import type { RuntimeMode } from './runtime-config.js';
import { isPrivateOnSubnet } from './network.js';
import { hsvToRgb, rgbToHsv } from './state-adapter.js';

export interface ServerSettings {
  readonly mode: RuntimeMode;
  readonly host: '127.0.0.1';
  readonly port: number;
}

export interface AuthorizedNetwork {
  readonly localAddress: string;
  readonly netmask: string;
}

export type TuyaProtocolVersion = '3.1' | '3.2' | '3.3' | '3.4' | '3.5';

export interface DeviceIdentity {
  readonly deviceId: string;
  readonly cloudProductId?: string;
  readonly lanProductKey?: string;
  readonly observedProductKey?: string;
  readonly host?: string;
  readonly version?: TuyaProtocolVersion;
}

export interface DeviceRegistration {
  readonly publicId: string;
  readonly alias: DeviceAlias;
  readonly name: string;
  readonly identity: DeviceIdentity;
}

export interface AppSnapshot {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly registrations: readonly DeviceRegistration[];
  readonly groups: readonly Group[];
  readonly presets: readonly Preset[];
  readonly preferences: Preferences;
  readonly network: AuthorizedNetwork | null;
  readonly server: ServerSettings;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const protocolVersions = new Set<TuyaProtocolVersion>(['3.1', '3.2', '3.3', '3.4', '3.5']);

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function nonEmptyText(value: unknown, maxLength = 128): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength && !containsControlCharacter(value);
}

function validName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && value.trim() === value && !containsControlCharacter(value);
}

function validColor(value: unknown): boolean {
  const color = object(value);
  return Boolean(color && exactKeys(color, ['red', 'green', 'blue']) &&
    ['red', 'green', 'blue'].every(channel => Number.isInteger(color[channel]) && Number(color[channel]) >= 0 && Number(color[channel]) <= 255));
}

export function isValidLightingState(value: unknown): value is LightingState {
  const state = object(value);
  if (!state || !exactKeys(state, state.mode === 'white'
    ? ['power', 'mode', 'brightness', 'temperature']
    : state.mode === 'colour' ? ['power', 'mode', 'color', 'brightness'] : []) || typeof state.power !== 'boolean') return false;
  if (state.mode === 'white') {
    return Number.isInteger(state.brightness) && Number(state.brightness) >= 10 && Number(state.brightness) <= 1000 &&
      Number.isInteger(state.temperature) && Number(state.temperature) >= 0 && Number(state.temperature) <= 1000;
  }
  return state.mode === 'colour' && exactKeys(state, ['power', 'mode', 'color', 'brightness']) && validColor(state.color) &&
    Number.isInteger(state.brightness) && Number(state.brightness) >= 0 && Number(state.brightness) <= 1000;
}

function parseStoredLightingState(value: unknown): LightingState | undefined {
  if (isValidLightingState(value)) return value;
  const state = object(value);
  if (!state || !exactKeys(state, ['power', 'mode', 'color']) || typeof state.power !== 'boolean' ||
      state.mode !== 'colour' || !validColor(state.color)) return undefined;
  const hsv = rgbToHsv(state.color as RgbColor);
  return {
    power: state.power,
    mode: 'colour',
    color: hsvToRgb(hsv.hue, hsv.saturation, 1000),
    brightness: hsv.value,
  };
}

function validNetwork(value: unknown): value is AuthorizedNetwork {
  const network = object(value);
  if (!network || !exactKeys(network, ['localAddress', 'netmask']) || typeof network.localAddress !== 'string' ||
      typeof network.netmask !== 'string' || !isIPv4(network.localAddress) || !isIPv4(network.netmask)) return false;
  const localAddress = network.localAddress;
  const netmask = network.netmask;
  const mask = netmask.split('.').reduce((result, octet) => ((result << 8) | Number(octet)) >>> 0, 0);
  const binary = mask.toString(2).padStart(32, '0');
  const prefixLength = binary.indexOf('0') < 0 ? 32 : binary.indexOf('0');
  return prefixLength >= 1 && prefixLength <= 30 && /^0*$/.test(binary.slice(prefixLength)) &&
    isPrivateOnSubnet(localAddress, localAddress, netmask);
}

function parseIdentity(value: unknown, network: AuthorizedNetwork | null): DeviceIdentity | undefined {
  const identity = object(value);
  if (!identity || !exactKeys(identity, ['deviceId', 'cloudProductId', 'lanProductKey', 'observedProductKey', 'host', 'version']) || !nonEmptyText(identity.deviceId)) return undefined;
  const deviceId = identity.deviceId;
  for (const field of ['cloudProductId', 'lanProductKey', 'observedProductKey'] as const) {
    if (identity[field] !== undefined && !nonEmptyText(identity[field])) return undefined;
  }
  if (identity.host !== undefined && (typeof identity.host !== 'string' || !isIPv4(identity.host) || !network || !isPrivateOnSubnet(identity.host, network.localAddress, network.netmask))) return undefined;
  if (identity.version !== undefined && !protocolVersions.has(identity.version as TuyaProtocolVersion)) return undefined;
  return {
    deviceId,
    ...(identity.cloudProductId !== undefined && { cloudProductId: identity.cloudProductId as string }),
    ...(identity.lanProductKey !== undefined && { lanProductKey: identity.lanProductKey as string }),
    ...(identity.observedProductKey !== undefined && { observedProductKey: identity.observedProductKey as string }),
    ...(identity.host !== undefined && { host: identity.host as string }),
    ...(identity.version !== undefined && { version: identity.version as TuyaProtocolVersion }),
  };
}

function parseRegistration(value: unknown, network: AuthorizedNetwork | null): DeviceRegistration | undefined {
  const registration = object(value);
  if (!registration || !exactKeys(registration, ['publicId', 'alias', 'name', 'identity']) ||
      typeof registration.publicId !== 'string' || !uuidPattern.test(registration.publicId) ||
      (registration.alias !== 'bulb-1' && registration.alias !== 'bulb-2') || !validName(registration.name)) return undefined;
  const identity = parseIdentity(registration.identity, network);
  return identity ? { publicId: registration.publicId, alias: registration.alias, name: registration.name, identity } : undefined;
}

function parseGroup(value: unknown): Group | undefined {
  const group = object(value);
  if (!group || !exactKeys(group, ['id', 'name', 'deviceIds']) || typeof group.id !== 'string' || !uuidPattern.test(group.id) ||
      !validName(group.name) || !Array.isArray(group.deviceIds) || !group.deviceIds.every(id => typeof id === 'string') ||
      new Set(group.deviceIds).size !== group.deviceIds.length) return undefined;
  return { id: group.id, name: group.name, deviceIds: group.deviceIds as string[] };
}

function parsePreset(value: unknown): Preset | undefined {
  const preset = object(value);
  if (!preset || !exactKeys(preset, ['id', 'name', 'category', 'state']) || typeof preset.id !== 'string' || !uuidPattern.test(preset.id) ||
      !validName(preset.name) || (preset.category !== 'preset' && preset.category !== 'favorite')) return undefined;
  const state = parseStoredLightingState(preset.state);
  return state ? { id: preset.id, name: preset.name, category: preset.category, state } : undefined;
}

export function createEmptySnapshot(server: ServerSettings): AppSnapshot {
  return {
    schemaVersion: 1,
    revision: 0,
    registrations: [],
    groups: [],
    presets: [],
    preferences: { favoriteDeviceIds: [] },
    network: null,
    server,
  };
}

export function validateSnapshot(value: unknown): AppSnapshot {
  const snapshot = object(value);
  if (!snapshot || !exactKeys(snapshot, ['schemaVersion', 'revision', 'registrations', 'groups', 'presets', 'preferences', 'network', 'server']) ||
      snapshot.schemaVersion !== 1 || !Number.isSafeInteger(snapshot.revision) || Number(snapshot.revision) < 0 ||
      !Array.isArray(snapshot.registrations) || !Array.isArray(snapshot.groups) || !Array.isArray(snapshot.presets)) {
    throw new Error('Stored LumaByte data is invalid');
  }

  let network: AuthorizedNetwork | null = null;
  if (snapshot.network !== null) {
    if (!validNetwork(snapshot.network)) throw new Error('Stored LumaByte data is invalid');
    network = snapshot.network;
  }
  const server = object(snapshot.server);
  if (!server || !exactKeys(server, ['mode', 'host', 'port']) ||
      (server.mode !== 'development' && server.mode !== 'production') || server.host !== '127.0.0.1' ||
      !Number.isInteger(server.port) || Number(server.port) < 1 || Number(server.port) > 65535) {
    throw new Error('Stored LumaByte data is invalid');
  }

  const registrations = snapshot.registrations.map(item => parseRegistration(item, network));
  const groups = snapshot.groups.map(parseGroup);
  const presets = snapshot.presets.map(parsePreset);
  if (registrations.some(item => !item) || groups.some(item => !item) || presets.some(item => !item)) {
    throw new Error('Stored LumaByte data is invalid');
  }
  const devices = registrations as DeviceRegistration[];
  const deviceIds = new Set(devices.map(item => item.publicId));
  const physicalIds = new Set(devices.map(item => item.identity.deviceId));
  const aliases = new Set(devices.map(item => item.alias));
  const validGroups = groups as Group[];
  const validPresets = presets as Preset[];
  if (deviceIds.size !== devices.length || physicalIds.size !== devices.length || aliases.size !== devices.length ||
      validGroups.some(item => item.deviceIds.some(id => !deviceIds.has(id))) ||
      new Set(validGroups.map(item => item.id)).size !== validGroups.length ||
      new Set(validPresets.map(item => item.id)).size !== validPresets.length) {
    throw new Error('Stored LumaByte data is invalid');
  }

  const preferences = object(snapshot.preferences);
  if (!preferences || !exactKeys(preferences, ['favoriteDeviceIds']) || !Array.isArray(preferences.favoriteDeviceIds) ||
      !preferences.favoriteDeviceIds.every(id => typeof id === 'string' && deviceIds.has(id)) ||
      new Set(preferences.favoriteDeviceIds).size !== preferences.favoriteDeviceIds.length) {
    throw new Error('Stored LumaByte data is invalid');
  }

  return {
    schemaVersion: 1,
    revision: Number(snapshot.revision),
    registrations: devices,
    groups: validGroups,
    presets: validPresets,
    preferences: { favoriteDeviceIds: preferences.favoriteDeviceIds as string[] },
    network,
    server: server as unknown as ServerSettings,
  };
}
