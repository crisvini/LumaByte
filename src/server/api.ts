import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isIPv4 } from 'node:net';
import type { CommandMemberStatus, CommandResult, Device, Group, LightingCommand, LightingState, Preferences, Preset } from '../shared/contracts.js';
import { verifiedLampCapabilities, type DeviceAlias } from '../shared/capabilities.js';
import { ApiError } from './api-errors.js';
import {
  isEmptyObject,
  parseDeviceCreate,
  parseDevicePatch,
  parseGroupCreate,
  parseGroupPatch,
  parseLightingCommandRequest,
  parsePreferencesPatch,
  parsePresetCreate,
  parsePresetPatch,
  validResourceId,
  type PublicDiscoveryCandidate,
} from './api-validation.js';
import type { AppSnapshot, DeviceIdentity, DeviceRegistration, TuyaProtocolVersion } from './state-schema.js';
import { isValidLightingState } from './state-schema.js';
import { StateStore } from './state-store.js';
import { isPrivateOnSubnet } from './network.js';
import type { RuntimeDiagnostic } from './device-runtime.js';

export type DiscoveryCandidate = PublicDiscoveryCandidate;

export interface DeviceRegistrationSeed {
  readonly alias: DeviceAlias;
  readonly identity: DeviceIdentity;
}

export interface DeviceApiService {
  listDevices(registrations: readonly DeviceRegistration[]): readonly Device[];
  readonly stateRevision?: number;
  submitCommand?(commandId: string, deviceId: string, action: LightingCommand): CommandResult | undefined;
  commandResults?(): readonly CommandResult[];
  discover(): Promise<readonly DiscoveryCandidate[]>;
  consumeCandidate(candidateId: string): DeviceRegistrationSeed | undefined;
  sync(registrations: readonly DeviceRegistration[]): void | Promise<void>;
  diagnostics?(): readonly RuntimeDiagnostic[];
}

export interface ApiServices {
  readonly store: StateStore;
  readonly devices: DeviceApiService;
  readonly bootId: string;
}

interface RouteIdParams {
  readonly id: string;
}

interface NormalizedStateResponse {
  readonly bootId: string;
  readonly revision: number;
  readonly devices: readonly Device[];
  readonly groups: readonly Group[];
  readonly presets: readonly Preset[];
  readonly favorites: readonly string[];
  readonly preferences: Preferences;
  readonly commands: readonly CommandResult[];
}

interface NormalizedCommandAcceptance {
  readonly commandId: string;
  readonly result: CommandResult;
}

const displayNames: Readonly<Record<DeviceAlias, string>> = {
  'bulb-1': 'LED BULB W5K',
  'bulb-2': 'Luminaria A60',
};

const protocols = new Set<TuyaProtocolVersion>(['3.1', '3.2', '3.3', '3.4', '3.5']);
const publicCommandStatuses = new Set<CommandMemberStatus>(['requested', 'pending', 'confirmed', 'unavailable', 'unsupported', 'superseded', 'failed']);

function normalizeCommandResult(value: unknown, registrations: readonly DeviceRegistration[], expectedDeviceId?: string): CommandResult | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  if (!validResourceId(candidate.commandId) || typeof candidate.target !== 'object' || candidate.target === null || Array.isArray(candidate.target)) return undefined;
  const target = candidate.target as Record<string, unknown>;
  if (target.type !== 'device' || !validResourceId(target.deviceId) ||
      (expectedDeviceId !== undefined && target.deviceId !== expectedDeviceId) ||
      !registrations.some(registration => registration.publicId === target.deviceId) ||
      typeof candidate.status !== 'string' || !publicCommandStatuses.has(candidate.status as CommandMemberStatus) ||
      !Array.isArray(candidate.results)) return undefined;
  const result = candidate.results.find(item => typeof item === 'object' && item !== null && !Array.isArray(item) &&
    (item as Record<string, unknown>).deviceId === target.deviceId) as Record<string, unknown> | undefined;
  if (!result || typeof result.status !== 'string' || !publicCommandStatuses.has(result.status as CommandMemberStatus)) return undefined;
  const status = candidate.status as CommandMemberStatus;
  const memberStatus = result.status as CommandMemberStatus;
  if (memberStatus !== status) return undefined;
  return {
    commandId: candidate.commandId,
    target: { type: 'device', deviceId: target.deviceId },
    status,
    results: [{ deviceId: target.deviceId, status: memberStatus }],
  };
}

function normalizedCommandResults(services: ApiServices, snapshot: AppSnapshot): readonly CommandResult[] {
  if (!services.devices.commandResults) return [];
  const results = services.devices.commandResults();
  if (!Array.isArray(results)) throw new Error('Command results are invalid');
  return results.slice(-100).flatMap(result => {
    const normalized = normalizeCommandResult(result, snapshot.registrations);
    return normalized ? [normalized] : [];
  });
}

function isSafeText(value: unknown, maximumLength: number): value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > maximumLength) return false;
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

function failValidation(): never {
  throw new ApiError(400, 'invalid_request', 'Request validation failed');
}

function ensureEmptyBody(value: unknown): void {
  if (!isEmptyObject(value)) failValidation();
}

function serviceUnavailable(code: string, message: string): ApiError {
  return new ApiError(503, code, message);
}

async function updateSnapshot(
  store: StateStore,
  mutator: (snapshot: AppSnapshot) => AppSnapshot,
): Promise<AppSnapshot> {
  try {
    return await store.update(mutator);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.message === 'Storage is unavailable') {
      throw serviceUnavailable('storage_unavailable', 'Local storage is unavailable');
    }
    throw serviceUnavailable('storage_unavailable', 'Local storage could not be updated');
  }
}

function publicCandidate(candidate: DiscoveryCandidate): PublicDiscoveryCandidate {
  if (candidate.alias !== 'bulb-1' && candidate.alias !== 'bulb-2') {
    throw serviceUnavailable('discovery_unavailable', 'Discovery returned an invalid candidate');
  }
  const alias = candidate.alias;
  const id = typeof candidate.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(candidate.id) ? candidate.id : '';
  if (!id) throw serviceUnavailable('discovery_unavailable', 'Discovery returned an invalid candidate');
  const name = isSafeText(candidate.name, 64) ? candidate.name : displayNames[alias];
  const model = isSafeText(candidate.model, 64) ? candidate.model : displayNames[alias];
  return {
    id,
    alias,
    name,
    model,
    ...(candidate.protocol && protocols.has(candidate.protocol) && { protocol: candidate.protocol }),
  };
}

function normalizeDevice(registration: DeviceRegistration, reported: Device | undefined): Device {
  const alias = registration.alias;
  const availability = reported?.availability === 'online' || reported?.availability === 'offline' ? reported.availability : 'unknown';
  const state: LightingState | null = reported && isValidLightingState(reported.state) ? structuredClone(reported.state) : null;
  const lastSeenAt = typeof reported?.lastSeenAt === 'string' && !Number.isNaN(Date.parse(reported.lastSeenAt))
    ? new Date(reported.lastSeenAt).toISOString()
    : undefined;
  return {
    id: registration.publicId,
    name: registration.name,
    model: displayNames[alias],
    availability,
    capabilities: verifiedLampCapabilities[alias],
    state,
    ...(lastSeenAt && { lastSeenAt }),
  };
}

function normalizedDevices(services: ApiServices, snapshot: AppSnapshot): readonly Device[] {
  const reported = services.devices.listDevices(snapshot.registrations);
  const byId = new Map<string, Device>();
  for (const device of reported) {
    if (typeof device.id === 'string' && !byId.has(device.id)) byId.set(device.id, device);
  }
  return snapshot.registrations.map(registration => normalizeDevice(registration, byId.get(registration.publicId)));
}

function resourceId(request: FastifyRequest<{ Params: RouteIdParams }>): string {
  if (!validResourceId(request.params.id)) failValidation();
  return request.params.id;
}

function requireGroup(snapshot: AppSnapshot, id: string): Group {
  const item = snapshot.groups.find(group => group.id === id);
  if (!item) throw new ApiError(404, 'not_found', 'Group not found');
  return item;
}

function requirePreset(snapshot: AppSnapshot, id: string): Preset {
  const item = snapshot.presets.find(preset => preset.id === id);
  if (!item) throw new ApiError(404, 'not_found', 'Preset not found');
  return item;
}

function requireDevice(snapshot: AppSnapshot, id: string): DeviceRegistration {
  const item = snapshot.registrations.find(registration => registration.publicId === id);
  if (!item) throw new ApiError(404, 'not_found', 'Device not found');
  return item;
}

function assertDeviceReferences(snapshot: AppSnapshot, deviceIds: readonly string[]): void {
  const registeredIds = new Set(snapshot.registrations.map(item => item.publicId));
  if (deviceIds.some(id => !registeredIds.has(id))) {
    throw new ApiError(400, 'invalid_request', 'Request validation failed');
  }
}

function registrationIdentity(seed: DeviceRegistrationSeed): DeviceIdentity {
  const identityValue: unknown = seed.identity;
  if (typeof identityValue !== 'object' || identityValue === null || Array.isArray(identityValue)) {
    throw serviceUnavailable('discovery_unavailable', 'Discovery returned invalid device information');
  }
  const identity = identityValue as Record<string, unknown>;
  const allowedFields = ['deviceId', 'cloudProductId', 'lanProductKey', 'observedProductKey', 'host', 'version'];
  if ((seed.alias !== 'bulb-1' && seed.alias !== 'bulb-2') || !isSafeText(identity.deviceId, 128) ||
      Object.keys(identity).some(key => !allowedFields.includes(key)) ||
      ['cloudProductId', 'lanProductKey', 'observedProductKey'].some(key => identity[key] !== undefined && !isSafeText(identity[key], 128)) ||
      (identity.version !== undefined && !protocols.has(identity.version as TuyaProtocolVersion))) {
    throw serviceUnavailable('discovery_unavailable', 'Discovery returned invalid device information');
  }
  return {
    deviceId: identity.deviceId,
    ...(identity.cloudProductId !== undefined && { cloudProductId: identity.cloudProductId as string }),
    ...(identity.lanProductKey !== undefined && { lanProductKey: identity.lanProductKey as string }),
    ...(identity.observedProductKey !== undefined && { observedProductKey: identity.observedProductKey as string }),
    ...(identity.host !== undefined && { host: identity.host as string }),
    ...(identity.version !== undefined && { version: identity.version as TuyaProtocolVersion }),
  };
}

export function registerApi(server: FastifyInstance, services: ApiServices): void {
  server.get('/api/v1/state', async (): Promise<NormalizedStateResponse> => {
    const snapshot = services.store.snapshot;
    let devices: readonly Device[];
    let commands: readonly CommandResult[];
    try {
      devices = normalizedDevices(services, snapshot);
      commands = normalizedCommandResults(services, snapshot);
    } catch {
      throw serviceUnavailable('device_runtime_unavailable', 'Device state is temporarily unavailable');
    }
    return {
      bootId: services.bootId,
      revision: snapshot.revision + (Number.isSafeInteger(services.devices.stateRevision) && Number(services.devices.stateRevision) >= 0
        ? Number(services.devices.stateRevision)
        : 0),
      devices,
      groups: snapshot.groups,
      presets: snapshot.presets,
      favorites: snapshot.preferences.favoriteDeviceIds,
      preferences: snapshot.preferences,
      commands,
    };
  });

  server.post('/api/v1/discover', async request => {
    ensureEmptyBody(request.body);
    try {
      const candidates = await services.devices.discover();
      return { candidates: candidates.map(publicCandidate) };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw serviceUnavailable('discovery_unavailable', 'Local device discovery is unavailable');
    }
  });

  server.post('/api/v1/commands', async (request, reply) => {
    const body = parseLightingCommandRequest(request.body);
    if (!body) failValidation();
    const registration = requireDevice(services.store.snapshot, body.target.deviceId);
    if (!services.devices.submitCommand) {
      throw serviceUnavailable('command_unavailable', 'Local command processing is unavailable');
    }
    const commandId = randomUUID();
    try {
      const rawResult = services.devices.submitCommand(commandId, registration.publicId, body.action);
      if (rawResult === undefined) {
        throw serviceUnavailable('command_capacity', 'Local command processing is at capacity');
      }
      const result = normalizeCommandResult(rawResult, [registration], registration.publicId);
      if (!result || result.commandId !== commandId) {
        throw serviceUnavailable('command_unavailable', 'Local command processing is unavailable');
      }
      const accepted: NormalizedCommandAcceptance = { commandId, result };
      return reply.code(202).send(accepted);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw serviceUnavailable('command_unavailable', 'Local command processing is unavailable');
    }
  });

  server.post('/api/v1/devices', async (request, reply) => {
    const body = parseDeviceCreate(request.body);
    if (!body) failValidation();
    const seed = services.devices.consumeCandidate(body.candidateId);
    if (!seed) throw new ApiError(404, 'candidate_not_found', 'Discovery candidate not found');
    const privateIdentity = registrationIdentity(seed);
    if (privateIdentity.host !== undefined) {
      const network = services.store.snapshot.network;
      if (!network || !isIPv4(privateIdentity.host) || !isPrivateOnSubnet(privateIdentity.host, network.localAddress, network.netmask)) {
        throw serviceUnavailable('discovery_unavailable', 'Discovery returned a destination outside the authorized network');
      }
    }

    const created = await updateSnapshot(services.store, snapshot => {
      if (snapshot.registrations.some(registration => registration.alias === seed.alias || registration.identity.deviceId === privateIdentity.deviceId)) {
        throw new ApiError(409, 'device_already_registered', 'Device is already registered');
      }
      const registration: DeviceRegistration = {
        publicId: randomUUID(),
        alias: seed.alias,
        name: body.name,
        identity: privateIdentity,
      };
      return { ...snapshot, registrations: [...snapshot.registrations, registration] };
    });
    await services.devices.sync(created.registrations);
    const registration = created.registrations.at(-1);
    if (!registration) throw serviceUnavailable('device_runtime_unavailable', 'Registered device is not available yet');
    let reported: Device | undefined;
    try {
      reported = services.devices.listDevices(created.registrations).find(device => device.id === registration.publicId);
    } catch {
      reported = undefined;
    }
    return reply.code(201).send(normalizeDevice(registration, reported));
  });

  server.patch<{ Params: RouteIdParams }>('/api/v1/devices/:id', async request => {
    const id = resourceId(request);
    const body = parseDevicePatch(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => {
      const existing = requireDevice(snapshot, id);
      return {
        ...snapshot,
        registrations: snapshot.registrations.map(item => item.publicId === id ? { ...existing, name: body.name } : item),
      };
    });
    await services.devices.sync(updated.registrations);
    const registration = requireDevice(updated, id);
    let reported: Device | undefined;
    try {
      reported = services.devices.listDevices(updated.registrations).find(device => device.id === id);
    } catch {
      reported = undefined;
    }
    return normalizeDevice(registration, reported);
  });

  server.delete<{ Params: RouteIdParams }>('/api/v1/devices/:id', async (request, reply) => {
    const id = resourceId(request);
    ensureEmptyBody(request.body);
    const updated = await updateSnapshot(services.store, snapshot => {
      requireDevice(snapshot, id);
      const groups = snapshot.groups
        .map(group => ({ ...group, deviceIds: group.deviceIds.filter(deviceId => deviceId !== id) }))
        .filter(group => group.deviceIds.length > 0);
      return {
        ...snapshot,
        registrations: snapshot.registrations.filter(item => item.publicId !== id),
        groups,
        preferences: { favoriteDeviceIds: snapshot.preferences.favoriteDeviceIds.filter(deviceId => deviceId !== id) },
      };
    });
    await services.devices.sync(updated.registrations);
    return reply.code(204).send();
  });

  server.post('/api/v1/groups', async (request, reply) => {
    const body = parseGroupCreate(request.body);
    if (!body) failValidation();
    const group = await updateSnapshot(services.store, snapshot => {
      assertDeviceReferences(snapshot, body.deviceIds);
      return {
        ...snapshot,
        groups: [...snapshot.groups, { id: randomUUID(), name: body.name, deviceIds: [...body.deviceIds] }],
      };
    });
    return reply.code(201).send(group.groups.at(-1));
  });

  server.patch<{ Params: RouteIdParams }>('/api/v1/groups/:id', async request => {
    const id = resourceId(request);
    const body = parseGroupPatch(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => {
      const existing = requireGroup(snapshot, id);
      if (body.deviceIds) assertDeviceReferences(snapshot, body.deviceIds);
      return {
        ...snapshot,
        groups: snapshot.groups.map(group => group.id === id ? { ...existing, ...body } : group),
      };
    });
    return requireGroup(updated, id);
  });

  server.delete<{ Params: RouteIdParams }>('/api/v1/groups/:id', async (request, reply) => {
    const id = resourceId(request);
    ensureEmptyBody(request.body);
    await updateSnapshot(services.store, snapshot => {
      requireGroup(snapshot, id);
      return { ...snapshot, groups: snapshot.groups.filter(group => group.id !== id) };
    });
    return reply.code(204).send();
  });

  server.post('/api/v1/presets', async (request, reply) => {
    const body = parsePresetCreate(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => ({
      ...snapshot,
      presets: [...snapshot.presets, { id: randomUUID(), ...body }],
    }));
    return reply.code(201).send(updated.presets.at(-1));
  });

  server.patch<{ Params: RouteIdParams }>('/api/v1/presets/:id', async request => {
    const id = resourceId(request);
    const body = parsePresetPatch(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => {
      const existing = requirePreset(snapshot, id);
      const next = { ...existing, ...body };
      if (!isValidLightingState(next.state)) failValidation();
      return { ...snapshot, presets: snapshot.presets.map(preset => preset.id === id ? next : preset) };
    });
    return requirePreset(updated, id);
  });

  server.delete<{ Params: RouteIdParams }>('/api/v1/presets/:id', async (request, reply) => {
    const id = resourceId(request);
    ensureEmptyBody(request.body);
    await updateSnapshot(services.store, snapshot => {
      requirePreset(snapshot, id);
      return { ...snapshot, presets: snapshot.presets.filter(preset => preset.id !== id) };
    });
    return reply.code(204).send();
  });

  server.patch('/api/v1/preferences', async request => {
    const body = parsePreferencesPatch(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => {
      assertDeviceReferences(snapshot, body.favoriteDeviceIds);
      return { ...snapshot, preferences: { favoriteDeviceIds: [...body.favoriteDeviceIds] } };
    });
    return updated.preferences;
  });
}
