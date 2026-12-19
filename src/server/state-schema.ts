import { isIPv4 } from 'node:net';
import type { Group, GroupMember, KeyboardEffectConfiguration, KeyboardLightingPreset, KeyboardLightingSelection, LightingState, Preferences, Preset, RgbColor, RgbPreset } from '../shared/contracts.js';
import { copyKeyboardEffect, isKeyboardLightingConfiguration } from '../shared/keyboard-lighting.js';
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

/** Private identity material is a keyed fingerprint only; raw USB identities never enter the snapshot. */
export interface StoredPeripheralRegistration {
  readonly id: string;
  readonly name: string;
  readonly model: 'Mancer Ghoul MK2';
  readonly identityFingerprint: string;
}

export interface V2AppSnapshot {
  readonly schemaVersion: 2;
  readonly revision: number;
  readonly registrations: readonly DeviceRegistration[];
  readonly peripherals: readonly StoredPeripheralRegistration[];
  readonly groups: readonly Group[];
  readonly presets: readonly Preset[];
  readonly rgbPresets: readonly RgbPreset[];
  readonly preferences: Preferences;
  readonly network: AuthorizedNetwork | null;
  readonly server: ServerSettings;
}

export interface AppSnapshot extends Omit<V2AppSnapshot, 'schemaVersion'> {
  readonly schemaVersion: 3;
  readonly keyboardLighting: readonly KeyboardLightingSelection[];
  readonly keyboardLightingPresets: readonly KeyboardLightingPreset[];
}

export function selectKeyboardLightingConfiguration(
  selections: readonly KeyboardLightingSelection[],
  keyboardId: string,
  configuration: import('../shared/contracts.js').KeyboardLightingConfiguration,
): readonly KeyboardLightingSelection[] {
  const previous = selections.find(item => item.keyboardId === keyboardId);
  const settings = new Map((previous?.effectSettings ?? []).map(item => [item.effect, item]));
  const last = previous?.configuration.mode === 'effect' ? previous.configuration.effect : previous?.previousEffect;
  if (last) settings.set(last.effect, last);
  if (configuration.mode === 'effect') settings.delete(configuration.effect.effect);
  const staticColor = configuration.mode === 'static' ? configuration.color
    : previous?.configuration.mode === 'static' ? previous.configuration.color : previous?.staticColor;
  const previousEffect = configuration.mode === 'static'
    ? previous?.configuration.mode === 'effect' ? previous.configuration.effect : previous?.previousEffect
    : undefined;
  return [
    ...selections.filter(item => item.keyboardId !== keyboardId),
    { keyboardId, configuration, ...(previousEffect && { previousEffect: copyKeyboardEffect(previousEffect) }),
      ...(settings.size && { effectSettings: [...settings.values()].map(copyKeyboardEffect) }),
      ...(configuration.mode === 'effect' && staticColor && { staticColor: { ...staticColor } }) },
  ];
}

export interface LegacyGroup {
  readonly id: string;
  readonly name: string;
  readonly deviceIds: readonly string[];
}

export interface LegacyAppSnapshot {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly registrations: readonly DeviceRegistration[];
  readonly groups: readonly LegacyGroup[];
  readonly presets: readonly Preset[];
  readonly preferences: Preferences;
  readonly network: AuthorizedNetwork | null;
  readonly server: ServerSettings;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const protocolVersions = new Set<TuyaProtocolVersion>(['3.1', '3.2', '3.3', '3.4', '3.5']);
const fingerprintPattern = /^hmac-sha256:[0-9a-f]{64}$/i;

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

function validColor(value: unknown): value is RgbColor {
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
  const hsv = rgbToHsv(state.color);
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

function parseServer(value: unknown): ServerSettings | undefined {
  const server = object(value);
  if (!server || !exactKeys(server, ['mode', 'host', 'port']) ||
      (server.mode !== 'development' && server.mode !== 'production') || server.host !== '127.0.0.1' ||
      !Number.isInteger(server.port) || Number(server.port) < 1 || Number(server.port) > 65535) return undefined;
  return server as unknown as ServerSettings;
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

function parsePreset(value: unknown): Preset | undefined {
  const preset = object(value);
  if (!preset || !exactKeys(preset, ['id', 'name', 'category', 'state']) || typeof preset.id !== 'string' || !uuidPattern.test(preset.id) ||
      !validName(preset.name) || (preset.category !== 'preset' && preset.category !== 'favorite')) return undefined;
  const state = parseStoredLightingState(preset.state);
  return state ? { id: preset.id, name: preset.name, category: preset.category, state } : undefined;
}

function parseV1Group(value: unknown): LegacyGroup | undefined {
  const group = object(value);
  if (!group || !exactKeys(group, ['id', 'name', 'deviceIds']) || typeof group.id !== 'string' || !uuidPattern.test(group.id) ||
      !validName(group.name) || !Array.isArray(group.deviceIds) || !group.deviceIds.every(id => typeof id === 'string') ||
      new Set(group.deviceIds).size !== group.deviceIds.length) return undefined;
  return { id: group.id, name: group.name, deviceIds: group.deviceIds as string[] };
}

function parseGroup(value: unknown): Group | undefined {
  const group = object(value);
  if (!group || !exactKeys(group, ['id', 'name', 'members', 'deviceIds']) || typeof group.id !== 'string' || !uuidPattern.test(group.id) ||
      !validName(group.name) || !Array.isArray(group.members) || !Array.isArray(group.deviceIds)) return undefined;
  const members: GroupMember[] = [];
  for (const value of group.members) {
    const member = object(value);
    if (!member || !exactKeys(member, ['type', 'id']) || !validId(member.id) || (member.type !== 'lamp' && member.type !== 'keyboard')) return undefined;
    members.push({ type: member.type, id: member.id });
  }
  if (new Set(members.map(member => `${member.type}:${member.id}`)).size !== members.length ||
      !group.deviceIds.every(validId) || new Set(group.deviceIds).size !== group.deviceIds.length) return undefined;
  const lampProjection = members.filter((member): member is Extract<GroupMember, { type: 'lamp' }> => member.type === 'lamp').map(member => member.id);
  if (JSON.stringify(lampProjection) !== JSON.stringify(group.deviceIds)) return undefined;
  return { id: group.id, name: group.name, members, deviceIds: group.deviceIds as string[] };
}

function parsePeripheral(value: unknown): StoredPeripheralRegistration | undefined {
  const peripheral = object(value);
  if (!peripheral || !exactKeys(peripheral, ['id', 'name', 'model', 'identityFingerprint']) ||
      typeof peripheral.id !== 'string' || !uuidPattern.test(peripheral.id) || !validName(peripheral.name) ||
      peripheral.model !== 'Mancer Ghoul MK2' || typeof peripheral.identityFingerprint !== 'string' || !fingerprintPattern.test(peripheral.identityFingerprint)) return undefined;
  return {
    id: peripheral.id,
    name: peripheral.name,
    model: 'Mancer Ghoul MK2',
    identityFingerprint: peripheral.identityFingerprint,
  };
}

function parseRgbPreset(value: unknown): RgbPreset | undefined {
  const preset = object(value);
  if (!preset || !exactKeys(preset, ['id', 'name', 'color']) || typeof preset.id !== 'string' || !uuidPattern.test(preset.id) ||
      !validName(preset.name) || !validColor(preset.color)) return undefined;
  return { id: preset.id, name: preset.name, color: preset.color };
}

function parseCommon(value: Record<string, unknown>): {
  readonly revision: number;
  readonly registrations: readonly DeviceRegistration[];
  readonly presets: readonly Preset[];
  readonly preferences: Preferences;
  readonly network: AuthorizedNetwork | null;
  readonly server: ServerSettings;
} {
  if (!Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !Array.isArray(value.registrations) || !Array.isArray(value.presets)) {
    throw new Error('Stored LumaByte data is invalid');
  }
  let network: AuthorizedNetwork | null = null;
  if (value.network !== null) {
    if (!validNetwork(value.network)) throw new Error('Stored LumaByte data is invalid');
    network = value.network;
  }
  const server = parseServer(value.server);
  const registrations = value.registrations.map(item => parseRegistration(item, network));
  const presets = value.presets.map(parsePreset);
  if (!server || registrations.some(item => !item) || presets.some(item => !item)) throw new Error('Stored LumaByte data is invalid');

  const devices = registrations as DeviceRegistration[];
  const deviceIds = new Set(devices.map(item => item.publicId));
  const physicalIds = new Set(devices.map(item => item.identity.deviceId));
  const aliases = new Set(devices.map(item => item.alias));
  const validPresets = presets as Preset[];
  if (deviceIds.size !== devices.length || physicalIds.size !== devices.length || aliases.size !== devices.length ||
      new Set(validPresets.map(item => item.id)).size !== validPresets.length) throw new Error('Stored LumaByte data is invalid');

  const preferences = object(value.preferences);
  if (!preferences || !exactKeys(preferences, ['favoriteDeviceIds']) || !Array.isArray(preferences.favoriteDeviceIds) ||
      !preferences.favoriteDeviceIds.every(id => typeof id === 'string' && deviceIds.has(id)) ||
      new Set(preferences.favoriteDeviceIds).size !== preferences.favoriteDeviceIds.length) throw new Error('Stored LumaByte data is invalid');

  return {
    revision: Number(value.revision), registrations: devices, presets: validPresets,
    preferences: { favoriteDeviceIds: preferences.favoriteDeviceIds as string[] }, network, server,
  };
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value);
}

export function validateV1Snapshot(value: unknown): LegacyAppSnapshot {
  const snapshot = object(value);
  if (!snapshot || !exactKeys(snapshot, ['schemaVersion', 'revision', 'registrations', 'groups', 'presets', 'preferences', 'network', 'server']) ||
      snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.groups)) throw new Error('Stored LumaByte data is invalid');
  const common = parseCommon(snapshot);
  const groups = snapshot.groups.map(parseV1Group);
  if (groups.some(item => !item) || (groups as LegacyGroup[]).some(group => group.deviceIds.some(id => !common.registrations.some(registration => registration.publicId === id))) ||
      new Set((groups as LegacyGroup[]).map(group => group.id)).size !== groups.length) throw new Error('Stored LumaByte data is invalid');
  return { schemaVersion: 1, ...common, groups: groups as LegacyGroup[] };
}

export function migrateV1ToV2(value: unknown): V2AppSnapshot {
  const legacy = validateV1Snapshot(value);
  return validateV2Snapshot({
    schemaVersion: 2,
    revision: legacy.revision,
    registrations: legacy.registrations,
    peripherals: [],
    groups: legacy.groups.map(group => ({
      id: group.id,
      name: group.name,
      members: group.deviceIds.map(id => ({ type: 'lamp' as const, id })),
      deviceIds: group.deviceIds,
    })),
    presets: legacy.presets,
    rgbPresets: [],
    preferences: legacy.preferences,
    network: legacy.network,
    server: legacy.server,
  });
}

export function createEmptySnapshot(server: ServerSettings): AppSnapshot {
  return {
    schemaVersion: 3,
    revision: 0,
    registrations: [],
    peripherals: [],
    groups: [],
    presets: [],
    rgbPresets: [],
    keyboardLighting: [],
    keyboardLightingPresets: [],
    preferences: { favoriteDeviceIds: [] },
    network: null,
    server,
  };
}

export function validateV2Snapshot(value: unknown): V2AppSnapshot {
  const snapshot = object(value);
  if (!snapshot || !exactKeys(snapshot, ['schemaVersion', 'revision', 'registrations', 'peripherals', 'groups', 'presets', 'rgbPresets', 'preferences', 'network', 'server']) ||
      snapshot.schemaVersion !== 2 || !Array.isArray(snapshot.peripherals) || !Array.isArray(snapshot.groups) || !Array.isArray(snapshot.rgbPresets)) {
    throw new Error('Stored LumaByte data is invalid');
  }
  const common = parseCommon(snapshot);
  const peripherals = snapshot.peripherals.map(parsePeripheral);
  const groups = snapshot.groups.map(parseGroup);
  const rgbPresets = snapshot.rgbPresets.map(parseRgbPreset);
  if (peripherals.some(item => !item) || groups.some(item => !item) || rgbPresets.some(item => !item)) throw new Error('Stored LumaByte data is invalid');
  const validPeripherals = peripherals as StoredPeripheralRegistration[];
  const validGroups = groups as Group[];
  const validRgbPresets = rgbPresets as RgbPreset[];
  const lampIds = new Set(common.registrations.map(item => item.publicId));
  const keyboardIds = new Set(validPeripherals.map(item => item.id));
  if (new Set(validPeripherals.map(item => item.id)).size !== validPeripherals.length ||
      new Set(validPeripherals.map(item => item.identityFingerprint.toLowerCase())).size !== validPeripherals.length ||
      new Set(validGroups.map(item => item.id)).size !== validGroups.length ||
      new Set(validRgbPresets.map(item => item.id)).size !== validRgbPresets.length ||
      validGroups.some(group => group.members.some(member => member.type === 'lamp' ? !lampIds.has(member.id) : !keyboardIds.has(member.id)))) {
    throw new Error('Stored LumaByte data is invalid');
  }
  return {
    schemaVersion: 2,
    ...common,
    peripherals: validPeripherals,
    groups: validGroups,
    rgbPresets: validRgbPresets,
  };
}

export function migrateV2ToV3(value: unknown): AppSnapshot {
  const snapshot = validateV2Snapshot(value);
  return { ...snapshot, schemaVersion: 3, keyboardLighting: [], keyboardLightingPresets: [] };
}

export function validateSnapshot(value: unknown): AppSnapshot {
  const snapshot = object(value);
  if (!snapshot || snapshot.schemaVersion !== 3 || !Array.isArray(snapshot.keyboardLighting) ||
      !Array.isArray(snapshot.keyboardLightingPresets) ||
      !exactKeys(snapshot, ['schemaVersion', 'revision', 'registrations', 'peripherals', 'groups', 'presets', 'rgbPresets', 'preferences', 'network', 'server', 'keyboardLighting', 'keyboardLightingPresets'])) {
    throw new Error('Stored LumaByte data is invalid');
  }
  const { keyboardLighting, keyboardLightingPresets, ...remaining } = snapshot;
  const previous = validateV2Snapshot({ ...remaining, schemaVersion: 2 });
  const validKeyboardIds = new Set(previous.peripherals.map(peripheral => peripheral.id));
  const lighting: KeyboardLightingSelection[] = [];
  for (const value of keyboardLighting as unknown[]) {
    const entry = object(value);
    if (!entry || !exactKeys(entry, ['keyboardId', 'configuration', 'previousEffect', 'effectSettings', 'staticColor']) || typeof entry.keyboardId !== 'string' ||
        !validKeyboardIds.has(entry.keyboardId) || !isKeyboardLightingConfiguration(entry.configuration) ||
        (entry.staticColor !== undefined && !isKeyboardLightingConfiguration({ mode: 'static', color: entry.staticColor })) ||
        (entry.effectSettings !== undefined && (!Array.isArray(entry.effectSettings) ||
          !entry.effectSettings.every(effect => isKeyboardLightingConfiguration({ mode: 'effect', effect })) ||
          new Set(entry.effectSettings.map(effect => effect.effect)).size !== entry.effectSettings.length)) ||
        (entry.previousEffect !== undefined && !isKeyboardLightingConfiguration({ mode: 'effect', effect: entry.previousEffect })) ||
        lighting.some(item => item.keyboardId === entry.keyboardId)) {
      throw new Error('Stored LumaByte data is invalid');
    }
    lighting.push({
      keyboardId: entry.keyboardId,
      configuration: entry.configuration,
      ...(entry.staticColor !== undefined && { staticColor: { ...entry.staticColor as RgbColor } }),
      ...(Array.isArray(entry.effectSettings) && { effectSettings: entry.effectSettings.map(copyKeyboardEffect) }),
      ...(entry.previousEffect !== undefined ? { previousEffect: copyKeyboardEffect(entry.previousEffect as KeyboardEffectConfiguration) } : {}),
    });
  }
  const presets: KeyboardLightingPreset[] = [];
  for (const value of keyboardLightingPresets as unknown[]) {
    const preset = object(value);
    if (!preset || !exactKeys(preset, ['id', 'name', 'category', 'configuration']) || typeof preset.id !== 'string' ||
        !uuidPattern.test(preset.id) || !validName(preset.name) || (preset.category !== 'favorite' && preset.category !== 'preset') ||
        !isKeyboardLightingConfiguration(preset.configuration) || presets.some(item => item.id === preset.id)) {
      throw new Error('Stored LumaByte data is invalid');
    }
    presets.push({ id: preset.id, name: preset.name, category: preset.category, configuration: preset.configuration });
  }
  return { ...previous, schemaVersion: 3, keyboardLighting: lighting, keyboardLightingPresets: presets };
}

/** Remove Stage 8-only metadata while preserving every Stage 7 field for an offline rollback package. */
export function createV2RollbackSnapshot(value: unknown): V2AppSnapshot {
  const snapshot = validateSnapshot(value);
  return validateV2Snapshot({
    schemaVersion: 2,
    revision: snapshot.revision,
    registrations: snapshot.registrations,
    peripherals: snapshot.peripherals,
    groups: snapshot.groups,
    presets: snapshot.presets,
    rgbPresets: snapshot.rgbPresets,
    preferences: snapshot.preferences,
    network: snapshot.network,
    server: snapshot.server,
  });
}
