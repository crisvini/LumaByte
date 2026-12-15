import type { DeviceAlias } from '../shared/capabilities.js';
import type { CommandTarget, LightingCommandRequest, RgbColor } from '../shared/contracts.js';
import type { DeviceIdentity, TuyaProtocolVersion } from './state-schema.js';
import { isValidLightingState } from './state-schema.js';

export interface DeviceCreateBody {
  readonly candidateId: string;
  readonly name: string;
}

export interface DevicePatchBody {
  readonly name: string;
}

export interface GroupCreateBody {
  readonly name: string;
  readonly deviceIds: readonly string[];
}

export interface GroupPatchBody {
  readonly name?: string;
  readonly deviceIds?: readonly string[];
}

export interface PresetCreateBody {
  readonly name: string;
  readonly category: 'preset' | 'favorite';
  readonly state: import('../shared/contracts.js').LightingState;
}

export interface PresetPatchBody {
  readonly name?: string;
  readonly category?: 'preset' | 'favorite';
  readonly state?: import('../shared/contracts.js').LightingState;
}

export interface PreferencesPatchBody {
  readonly favoriteDeviceIds: readonly string[];
}

export interface LightingCommandRequestBody {
  readonly target: CommandTarget;
  readonly action: LightingCommandRequest;
}

export interface CandidateRegistration {
  readonly alias: DeviceAlias;
  readonly identity: DeviceIdentity;
}

export interface PublicDiscoveryCandidate {
  readonly id: string;
  readonly alias: DeviceAlias;
  readonly name: string;
  readonly model: string;
  readonly protocol?: TuyaProtocolVersion;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

function validName(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 64 || value.trim() !== value) return false;
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validIdList(value: unknown): value is string[] {
  return stringArray(value) && value.every(validId) && new Set(value).size === value.length;
}

function validRgbColor(value: unknown): value is RgbColor {
  const color = record(value);
  return Boolean(color && exactKeys(color, ['red', 'green', 'blue']) &&
    ['red', 'green', 'blue'].every(channel => Number.isInteger(color[channel]) && Number(color[channel]) >= 0 && Number(color[channel]) <= 255));
}

export function parseLightingCommand(value: unknown): LightingCommandRequest | undefined {
  const command = record(value);
  if (!command || typeof command.type !== 'string') return undefined;
  if (command.type === 'preset') {
    return exactKeys(command, ['type', 'presetId']) && validId(command.presetId)
      ? { type: 'preset', presetId: command.presetId }
      : undefined;
  }
  if (command.type === 'power') {
    return exactKeys(command, ['type', 'value']) && typeof command.value === 'boolean'
      ? { type: 'power', value: command.value }
      : undefined;
  }
  if (command.type === 'color') {
    return exactKeys(command, ['type', 'color']) && validRgbColor(command.color)
      ? { type: 'color', color: command.color }
      : undefined;
  }
  if (command.type === 'brightness') {
    return exactKeys(command, ['type', 'percent']) && Number.isInteger(command.percent) && Number(command.percent) >= 1 && Number(command.percent) <= 100
      ? { type: 'brightness', percent: Number(command.percent) }
      : undefined;
  }
  if (command.type === 'mode') {
    return exactKeys(command, ['type', 'value']) && (command.value === 'white' || command.value === 'colour')
      ? { type: 'mode', value: command.value }
      : undefined;
  }
  if (command.type === 'temperature') {
    return exactKeys(command, ['type', 'value']) && Number.isInteger(command.value) && Number(command.value) >= 0 && Number(command.value) <= 1000
      ? { type: 'temperature', value: Number(command.value) }
      : undefined;
  }
  return undefined;
}

export function parseLightingCommandRequest(value: unknown): LightingCommandRequestBody | undefined {
  const body = record(value);
  if (!body || !exactKeys(body, ['target', 'action'])) return undefined;
  const target = record(body.target);
  if (!target || typeof target.type !== 'string') return undefined;

  let parsedTarget: CommandTarget | undefined;
  if (target.type === 'device' && exactKeys(target, ['type', 'deviceId']) && validId(target.deviceId)) {
    parsedTarget = { type: 'device', deviceId: target.deviceId };
  } else if (target.type === 'group' && exactKeys(target, ['type', 'groupId']) && validId(target.groupId)) {
    parsedTarget = { type: 'group', groupId: target.groupId };
  } else if (target.type === 'selection' && exactKeys(target, ['type', 'deviceIds']) &&
      Array.isArray(target.deviceIds) && target.deviceIds.length > 0 && target.deviceIds.every(validId)) {
    parsedTarget = { type: 'selection', deviceIds: [...new Set(target.deviceIds as string[])] };
  } else if (target.type === 'all' && exactKeys(target, ['type'])) {
    parsedTarget = { type: 'all' };
  }
  if (!parsedTarget) return undefined;

  const action = parseLightingCommand(body.action);
  return action ? { target: parsedTarget, action } : undefined;
}

function validCandidateId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function isEmptyObject(value: unknown): boolean {
  const body = record(value);
  return Boolean(body && Object.keys(body).length === 0);
}

export function parseDeviceCreate(value: unknown): DeviceCreateBody | undefined {
  const body = record(value);
  if (!body || !exactKeys(body, ['candidateId', 'name']) || !validCandidateId(body.candidateId) || !validName(body.name)) return undefined;
  return { candidateId: body.candidateId, name: body.name };
}

export function parseDevicePatch(value: unknown): DevicePatchBody | undefined {
  const body = record(value);
  if (!body || !exactKeys(body, ['name']) || !validName(body.name)) return undefined;
  return { name: body.name };
}

export function parseGroupCreate(value: unknown): GroupCreateBody | undefined {
  const body = record(value);
  if (!body || !exactKeys(body, ['name', 'deviceIds']) || !validName(body.name) || !validIdList(body.deviceIds) || body.deviceIds.length === 0) return undefined;
  return { name: body.name, deviceIds: body.deviceIds };
}

export function parseGroupPatch(value: unknown): GroupPatchBody | undefined {
  const body = record(value);
  if (!body || !exactKeys(body, ['name', 'deviceIds']) || Object.keys(body).length === 0) return undefined;
  if (body.name !== undefined && !validName(body.name)) return undefined;
  if (body.deviceIds !== undefined && (!validIdList(body.deviceIds) || body.deviceIds.length === 0)) return undefined;
  return {
    ...(body.name !== undefined && { name: body.name as string }),
    ...(body.deviceIds !== undefined && { deviceIds: body.deviceIds as string[] }),
  };
}

export function parsePresetCreate(value: unknown): PresetCreateBody | undefined {
  const body = record(value);
  if (!body || !exactKeys(body, ['name', 'category', 'state']) || !validName(body.name) ||
      (body.category !== 'preset' && body.category !== 'favorite') || !isValidLightingState(body.state)) return undefined;
  return { name: body.name, category: body.category, state: body.state };
}

export function parsePresetPatch(value: unknown): PresetPatchBody | undefined {
  const body = record(value);
  if (!body || !exactKeys(body, ['name', 'category', 'state']) || Object.keys(body).length === 0) return undefined;
  if (body.name !== undefined && !validName(body.name)) return undefined;
  if (body.category !== undefined && body.category !== 'preset' && body.category !== 'favorite') return undefined;
  if (body.state !== undefined && !isValidLightingState(body.state)) return undefined;
  return {
    ...(body.name !== undefined && { name: body.name as string }),
    ...(body.category !== undefined && { category: body.category as 'preset' | 'favorite' }),
    ...(body.state !== undefined && { state: body.state }),
  };
}

export function parsePreferencesPatch(value: unknown): PreferencesPatchBody | undefined {
  const body = record(value);
  if (!body || !exactKeys(body, ['favoriteDeviceIds']) || !validIdList(body.favoriteDeviceIds)) return undefined;
  return { favoriteDeviceIds: body.favoriteDeviceIds };
}

export function validResourceId(value: unknown): value is string {
  return validId(value);
}
