import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isIPv4 } from 'node:net';
import type { ActiveKeyboardLightingSession, CommandMemberStatus, CommandResult, CommandTarget, Device, DeviceCommand, Group, GroupMember, KeyboardLightingPreset, LightingCommand, LightingState, MixedCommandResult, OperationTarget, PeripheralCapabilities, PeripheralDiscoveryCandidate, PeripheralRegistration, Preferences, Preset, RgbColor, RgbPreset } from '../shared/contracts.js';
import { ghoulMk2Capabilities, verifiedLampCapabilities, type DeviceAlias } from '../shared/capabilities.js';
import { keyboardSoftwareEffects } from '../shared/keyboard-lighting.js';
import { ApiError } from './api-errors.js';
import {
  isEmptyObject,
  parseDeviceCreate,
  parseDevicePatch,
  parseGroupCreate,
  parseGroupPatch,
  parseKeyboardLightingConfiguration,
  parseKeyboardLightingPresetCreate,
  parseKeyboardLightingPresetPatch,
  parseLightingCommandRequest,
  parsePeripheralCreate,
  parsePeripheralPatch,
  parsePreferencesPatch,
  parsePresetCreate,
  parsePresetPatch,
  parseRgbPresetCreate,
  parseRgbPresetPatch,
  validResourceId,
  type PublicDiscoveryCandidate,
} from './api-validation.js';
import type { AppSnapshot, DeviceIdentity, DeviceRegistration, TuyaProtocolVersion } from './state-schema.js';
import { isValidLightingState, selectKeyboardLightingConfiguration } from './state-schema.js';
import { StateStore } from './state-store.js';
import { MixedCommandCoordinator, type PeripheralExecutionPort } from './mixed-command-coordinator.js';
import type { StoredPeripheralRegistration } from './state-schema.js';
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
  submitCollectiveCommand?(commandId: string, target: CommandTarget, deviceId: string, action: DeviceCommand): CommandResult | undefined;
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
  readonly mixedCommands?: MixedCommandCoordinator;
  readonly peripherals?: PeripheralExecutionPort;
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
  readonly peripherals: readonly PeripheralRegistration[];
  readonly peripheralSubsystem: import('../shared/contracts.js').PeripheralSubsystemStatus;
  readonly peripheralCandidates: readonly PeripheralDiscoveryCandidate[];
  readonly rgbPresets: readonly RgbPreset[];
  readonly keyboardLighting: AppSnapshot['keyboardLighting'];
  readonly keyboardLightingPresets: readonly KeyboardLightingPreset[];
  readonly activeKeyboardLightingSessions: readonly ActiveKeyboardLightingSession[];
  readonly peripheralCommands: readonly MixedCommandResult[];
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
const publicAggregateStatuses = new Set([...publicCommandStatuses, 'partial']);

function normalizeCommandTarget(value: unknown): CommandTarget | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const target = value as Record<string, unknown>;
  if (target.type === 'device' && Object.keys(target).length === 2 && validResourceId(target.deviceId)) {
    return { type: 'device', deviceId: target.deviceId };
  }
  if (target.type === 'group' && Object.keys(target).length === 2 && validResourceId(target.groupId)) {
    return { type: 'group', groupId: target.groupId };
  }
  if (target.type === 'selection' && Object.keys(target).length === 2 && Array.isArray(target.deviceIds) &&
      target.deviceIds.length > 0 && target.deviceIds.every(validResourceId)) {
    return { type: 'selection', deviceIds: [...new Set(target.deviceIds as string[])] };
  }
  if (target.type === 'all' && Object.keys(target).length === 1) return { type: 'all' };
  return undefined;
}

function sameTarget(left: CommandTarget, right: CommandTarget): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function aggregateMemberStatus(results: readonly { readonly status: CommandMemberStatus }[]): CommandResult['status'] {
  const statuses = results.map(result => result.status);
  if (statuses.every(status => status === statuses[0])) return statuses[0] ?? 'failed';
  if (statuses.some(status => status === 'requested' || status === 'pending')) return 'pending';
  return 'partial';
}

function normalizeCommandResult(
  value: unknown,
  expectedTarget?: CommandTarget,
  expectedDeviceIds?: readonly string[],
): CommandResult | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  const target = normalizeCommandTarget(candidate.target);
  if (!validResourceId(candidate.commandId) || !target ||
      (expectedTarget !== undefined && !sameTarget(target, expectedTarget)) ||
      typeof candidate.status !== 'string' || !publicAggregateStatuses.has(candidate.status as CommandResult['status']) ||
      !Array.isArray(candidate.results) || candidate.results.length === 0) return undefined;

  const results: Array<{ deviceId: string; status: CommandMemberStatus }> = [];
  for (const item of candidate.results) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return undefined;
    const member = item as Record<string, unknown>;
    if (!validResourceId(member.deviceId) || typeof member.status !== 'string' ||
        !publicCommandStatuses.has(member.status as CommandMemberStatus) || results.some(result => result.deviceId === member.deviceId)) {
      return undefined;
    }
    results.push({ deviceId: member.deviceId, status: member.status as CommandMemberStatus });
  }

  if (expectedDeviceIds && (results.length !== expectedDeviceIds.length ||
      results.some((result, index) => result.deviceId !== expectedDeviceIds[index]))) return undefined;
  const status = aggregateMemberStatus(results);
  if (candidate.status !== status) return undefined;
  return {
    commandId: candidate.commandId,
    target,
    status,
    results,
  };
}

function normalizedCommandResults(services: ApiServices): readonly CommandResult[] {
  if (!services.devices.commandResults) return [];
  const results = services.devices.commandResults();
  if (!Array.isArray(results)) throw new Error('Command results are invalid');
  return results.slice(-100).flatMap(result => {
    const normalized = normalizeCommandResult(result);
    return normalized ? [normalized] : [];
  });
}

function normalizedLegacyCommandResults(services: ApiServices, coordinator: MixedCommandCoordinator): readonly CommandResult[] {
  const suppressed = coordinator.suppressedCommandIds;
  return normalizedCommandResults(services).filter(result => !suppressed.has(result.commandId));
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

function publicPeripheralCapabilities(softwareEffectsAvailable: boolean): PeripheralCapabilities {
  return {
    ...ghoulMk2Capabilities,
    ...(softwareEffectsAvailable && {
      rgb: { ...ghoulMk2Capabilities.rgb, sustained: true },
      softwareEffects: keyboardSoftwareEffects,
      softwareBrightness: true,
      softwareSpeed: true,
    }),
  };
}

function normalizedPeripherals(
  snapshot: AppSnapshot,
  coordinator: MixedCommandCoordinator,
): readonly PeripheralRegistration[] {
  const softwareEffectsAvailable = coordinator.peripheralSubsystemStatus.sustainedRgb === true;
  return snapshot.peripherals.map(peripheral => {
    const connectionState = coordinator.peripheralConnectionState(peripheral.id);
    return {
      id: peripheral.id,
      name: peripheral.name,
      model: peripheral.model,
      availability: connectionState === 'connected' ? 'online' : connectionState === 'discovering' ? 'unknown' : 'offline',
      connectionState,
      capabilities: publicPeripheralCapabilities(softwareEffectsAvailable),
    };
  });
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

export function resolveCommandTarget(snapshot: AppSnapshot, target: CommandTarget): readonly DeviceRegistration[] {
  if (target.type === 'device') return [requireDevice(snapshot, target.deviceId)];
  if (target.type === 'group') {
    const group = requireGroup(snapshot, target.groupId);
    if (group.deviceIds.length === 0) failValidation();
    assertDeviceReferences(snapshot, group.deviceIds);
    return [...new Set(group.deviceIds)].map(id => requireDevice(snapshot, id));
  }
  if (target.type === 'selection') {
    const deviceIds = [...new Set(target.deviceIds)];
    if (deviceIds.length === 0) failValidation();
    assertDeviceReferences(snapshot, deviceIds);
    return deviceIds.map(id => requireDevice(snapshot, id));
  }
  if (snapshot.registrations.length === 0) failValidation();
  return snapshot.registrations;
}

function resolveTypedMembers(snapshot: AppSnapshot, target: OperationTarget): readonly GroupMember[] {
  if (target.type === 'keyboard') {
    if (!snapshot.peripherals.some(peripheral => peripheral.id === target.keyboardId)) throw new ApiError(404, 'not_found', 'Keyboard not found');
    return [{ type: 'keyboard', id: target.keyboardId }];
  }
  if (target.type === 'device') {
    requireDevice(snapshot, target.deviceId);
    return [{ type: 'lamp', id: target.deviceId }];
  }
  if (target.type === 'group') {
    const group = requireGroup(snapshot, target.groupId);
    if (group.members.length === 0) failValidation();
    assertTypedMemberReferences(snapshot, group.members);
    return group.members;
  }
  if (target.type === 'selection') {
    const ids = [...new Set(target.deviceIds)];
    if (ids.length === 0) failValidation();
    assertDeviceReferences(snapshot, ids);
    return ids.map(id => ({ type: 'lamp' as const, id }));
  }
  if (snapshot.registrations.length === 0) failValidation();
  return snapshot.registrations.map(registration => ({ type: 'lamp', id: registration.publicId }));
}

function assertDeviceReferences(snapshot: AppSnapshot, deviceIds: readonly string[]): void {
  const registeredIds = new Set(snapshot.registrations.map(item => item.publicId));
  if (deviceIds.some(id => !registeredIds.has(id))) {
    throw new ApiError(400, 'invalid_request', 'Request validation failed');
  }
}

function assertTypedMemberReferences(snapshot: AppSnapshot, members: readonly GroupMember[]): void {
  const lamps = new Set(snapshot.registrations.map(item => item.publicId));
  const keyboards = new Set(snapshot.peripherals.map(item => item.id));
  if (members.some(member => member.type === 'lamp' ? !lamps.has(member.id) : !keyboards.has(member.id))) failValidation();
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
  const mixedCommands = services.mixedCommands ?? new MixedCommandCoordinator({
    devices: services.devices,
    peripherals: services.peripherals,
  });
  server.get('/api/v1/state', async (): Promise<NormalizedStateResponse> => {
    const snapshot = services.store.snapshot;
    let devices: readonly Device[];
    let commands: readonly CommandResult[];
    try {
      devices = normalizedDevices(services, snapshot);
      commands = normalizedLegacyCommandResults(services, mixedCommands);
    } catch {
      throw serviceUnavailable('device_runtime_unavailable', 'Device state is temporarily unavailable');
    }
    return {
      bootId: services.bootId,
      revision: snapshot.revision + (Number.isSafeInteger(services.devices.stateRevision) && Number(services.devices.stateRevision) >= 0
        ? Number(services.devices.stateRevision)
        : 0) + mixedCommands.stateRevision,
      devices,
      groups: snapshot.groups,
      presets: snapshot.presets,
      peripherals: normalizedPeripherals(snapshot, mixedCommands),
      peripheralSubsystem: mixedCommands.peripheralSubsystemStatus,
      peripheralCandidates: mixedCommands.listPublicCandidates(snapshot.peripherals),
      rgbPresets: snapshot.rgbPresets,
      keyboardLighting: snapshot.keyboardLighting,
      keyboardLightingPresets: snapshot.keyboardLightingPresets,
      activeKeyboardLightingSessions: mixedCommands.activeLightingSessions(),
      peripheralCommands: mixedCommands.operationResults(),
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
    const snapshot = services.store.snapshot;
    const members = resolveTypedMembers(snapshot, body.target);
    let lampAction: DeviceCommand | undefined;
    let rgbPresetColor: RgbColor | undefined;
    if (body.action.type === 'preset') {
      const presetId = body.action.presetId;
      const preset = snapshot.presets.find(item => item.id === presetId);
      if (!preset) throw new ApiError(404, 'not_found', 'Lighting preset not found');
      lampAction = { type: 'apply-state', state: preset.state };
    } else if (body.action.type === 'rgb-preset') {
      const presetId = body.action.presetId;
      const preset = snapshot.rgbPresets.find(item => item.id === presetId);
      if (!preset) throw new ApiError(404, 'not_found', 'RGB preset not found');
      rgbPresetColor = preset.color;
    } else {
      lampAction = body.action;
    }

    const hasKeyboard = members.some(member => member.type === 'keyboard');
    if (hasKeyboard && mixedCommands.peripheralSubsystemStatus.state !== 'disabled' && !mixedCommands.peripheralWritesEnabled) {
      throw serviceUnavailable('peripheral_read_only', 'Keyboard lighting writes are disabled during read-only qualification');
    }
    if (hasKeyboard || body.target.type === 'keyboard' || body.action.type === 'rgb-preset') {
      const operationId = mixedCommands.createOperationId();
      const operation = mixedCommands.submit(
        operationId,
        body.target,
        body.action,
        members,
        rgbPresetColor,
        body.action.type === 'preset' ? lampAction : undefined,
      );
      if (!operation) throw serviceUnavailable('command_capacity', 'Local command processing is at capacity');
      return reply.code(202).send({ commandId: operationId, result: operation });
    }

    const registrations = resolveCommandTarget(snapshot, body.target);
    const commandId = randomUUID();
    try {
      let rawResult: CommandResult | undefined;
      if (body.target.type === 'device' && body.action.type !== 'preset') {
        if (!services.devices.submitCommand) {
          throw serviceUnavailable('command_unavailable', 'Local command processing is unavailable');
        }
        rawResult = services.devices.submitCommand(commandId, registrations[0]!.publicId, body.action);
        if (rawResult === undefined) {
          throw serviceUnavailable('command_capacity', 'Local command processing is at capacity');
        }
      } else {
        if (!services.devices.submitCollectiveCommand) {
          throw serviceUnavailable('command_unavailable', 'Local command processing is unavailable');
        }
        for (const registration of registrations) {
          if (!lampAction) throw serviceUnavailable('command_unavailable', 'Local command processing is unavailable');
          rawResult = services.devices.submitCollectiveCommand(commandId, body.target, registration.publicId, lampAction);
          if (rawResult === undefined) {
            if (!services.devices.commandResults?.().some(result => result.commandId === commandId)) {
              throw serviceUnavailable('command_capacity', 'Local command processing is at capacity');
            }
            throw serviceUnavailable('command_unavailable', 'Local command processing is unavailable');
          }
        }
      }
      const result = normalizeCommandResult(rawResult, body.target, registrations.map(registration => registration.publicId));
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

  server.post<{ Params: RouteIdParams }>('/api/v1/keyboard-commands/:id/cancel', async request => {
    const operationId = resourceId(request);
    ensureEmptyBody(request.body);
    if (!mixedCommands.cancelKeyboardOperation(operationId)) {
      throw new ApiError(409, 'command_not_active', 'The keyboard lighting operation is no longer active');
    }
    return { cancelled: true };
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
        .map(group => {
          const members = group.members.filter(member => !(member.type === 'lamp' && member.id === id));
          return { ...group, members, deviceIds: members.filter(member => member.type === 'lamp').map(member => member.id) };
        })
        .filter(group => group.members.length > 0);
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

  server.post('/api/v1/peripherals', async (request, reply) => {
    const body = parsePeripheralCreate(request.body);
    if (!body) failValidation();
    const id = randomUUID();
    const created = await updateSnapshot(services.store, snapshot => {
      const candidate = mixedCommands.validateRegistrationCandidate(body.candidateId, snapshot.peripherals);
      if (candidate.status === 'disabled') throw serviceUnavailable('peripheral_unavailable', 'Peripheral discovery is unavailable');
      if (candidate.status === 'not-found') throw new ApiError(404, 'candidate_not_found', 'Peripheral candidate not found');
      if (candidate.status === 'stale') throw new ApiError(409, 'candidate_stale', 'Peripheral candidate is stale');
      if (candidate.status === 'duplicate') throw new ApiError(409, 'peripheral_already_registered', 'Peripheral is already registered');
      const registration: StoredPeripheralRegistration = {
        id,
        name: body.name,
        model: candidate.model,
        identityFingerprint: candidate.identityFingerprint,
      };
      return { ...snapshot, peripherals: [...snapshot.peripherals, registration] };
    });
    return reply.code(201).send(normalizedPeripherals(created, mixedCommands).find(item => item.id === id));
  });

  server.patch<{ Params: RouteIdParams }>('/api/v1/peripherals/:id', async request => {
    const id = resourceId(request);
    const body = parsePeripheralPatch(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => {
      if (!snapshot.peripherals.some(peripheral => peripheral.id === id)) throw new ApiError(404, 'not_found', 'Peripheral not found');
      return { ...snapshot, peripherals: snapshot.peripherals.map(peripheral => peripheral.id === id ? { ...peripheral, name: body.name } : peripheral) };
    });
    return normalizedPeripherals(updated, mixedCommands).find(item => item.id === id);
  });

  server.delete<{ Params: RouteIdParams }>('/api/v1/peripherals/:id', async (request, reply) => {
    const id = resourceId(request);
    ensureEmptyBody(request.body);
    await updateSnapshot(services.store, snapshot => {
      if (!snapshot.peripherals.some(peripheral => peripheral.id === id)) throw new ApiError(404, 'not_found', 'Peripheral not found');
      const groups = snapshot.groups
        .map(group => {
          const members = group.members.filter(member => !(member.type === 'keyboard' && member.id === id));
          return { ...group, members, deviceIds: members.filter(member => member.type === 'lamp').map(member => member.id) };
        })
        .filter(group => group.members.length > 0);
      return { ...snapshot, peripherals: snapshot.peripherals.filter(item => item.id !== id), groups,
        keyboardLighting: snapshot.keyboardLighting.filter(item => item.keyboardId !== id) };
    });
    return reply.code(204).send();
  });

  server.post<{ Params: RouteIdParams }>('/api/v1/peripherals/:id/lighting', async (request, reply) => {
    const keyboardId = resourceId(request);
    const configuration = parseKeyboardLightingConfiguration(request.body);
    if (!configuration) failValidation();
    if (!services.store.snapshot.peripherals.some(item => item.id === keyboardId)) {
      throw new ApiError(404, 'not_found', 'Keyboard not found');
    }
    if (configuration.mode === 'effect' && mixedCommands.peripheralSubsystemStatus.sustainedRgb !== true) {
      throw new ApiError(409, 'lighting_unavailable', 'Software lighting effects are unavailable in this runtime');
    }
    await updateSnapshot(services.store, snapshot => ({
      ...snapshot,
      keyboardLighting: selectKeyboardLightingConfiguration(snapshot.keyboardLighting, keyboardId, configuration),
    }));

    const updated = mixedCommands.updateLightingParameters(keyboardId, configuration);
    if (updated) return reply.code(202).send({ commandId: updated.operationId, result: updated });
    const commandId = mixedCommands.createOperationId();
    const result = mixedCommands.submit(commandId, { type: 'keyboard', keyboardId },
      { type: 'keyboard-lighting', configuration }, [{ type: 'keyboard', id: keyboardId }]);
    if (!result) throw serviceUnavailable('command_unavailable', 'Keyboard lighting command could not be accepted');
    return reply.code(202).send({ commandId, result });
  });

  server.post('/api/v1/groups', async (request, reply) => {
    const body = parseGroupCreate(request.body);
    if (!body) failValidation();
    const group = await updateSnapshot(services.store, snapshot => {
      assertTypedMemberReferences(snapshot, body.members);
      const members = body.members;
      return {
        ...snapshot,
        groups: [...snapshot.groups, {
          id: randomUUID(),
          name: body.name,
          members: [...members],
          deviceIds: members.filter(member => member.type === 'lamp').map(member => member.id),
        }],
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
      if (body.legacyDeviceIds && existing.members.some(member => member.type === 'keyboard')) {
        throw new ApiError(400, 'invalid_request', 'Typed membership is required for groups containing keyboards');
      }
      const members = body.members ?? (body.legacyDeviceIds ? body.legacyDeviceIds.map(deviceId => ({ type: 'lamp' as const, id: deviceId })) : existing.members);
      assertTypedMemberReferences(snapshot, members);
      return {
        ...snapshot,
        groups: snapshot.groups.map(group => group.id === id ? {
          ...existing,
          ...(body.name !== undefined && { name: body.name }),
          members: [...members],
          deviceIds: members.filter(member => member.type === 'lamp').map(member => member.id),
        } : group),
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

  server.post('/api/v1/rgb-presets', async (request, reply) => {
    const body = parseRgbPresetCreate(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => ({
      ...snapshot,
      rgbPresets: [...snapshot.rgbPresets, { id: randomUUID(), ...body }],
    }));
    return reply.code(201).send(updated.rgbPresets.at(-1));
  });

  server.patch<{ Params: RouteIdParams }>('/api/v1/rgb-presets/:id', async request => {
    const id = resourceId(request);
    const body = parseRgbPresetPatch(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => {
      const existing = snapshot.rgbPresets.find(preset => preset.id === id);
      if (!existing) throw new ApiError(404, 'not_found', 'RGB preset not found');
      return { ...snapshot, rgbPresets: snapshot.rgbPresets.map(preset => preset.id === id ? { ...preset, ...body } : preset) };
    });
    return updated.rgbPresets.find(preset => preset.id === id);
  });

  server.delete<{ Params: RouteIdParams }>('/api/v1/rgb-presets/:id', async (request, reply) => {
    const id = resourceId(request);
    ensureEmptyBody(request.body);
    await updateSnapshot(services.store, snapshot => {
      if (!snapshot.rgbPresets.some(preset => preset.id === id)) throw new ApiError(404, 'not_found', 'RGB preset not found');
      return { ...snapshot, rgbPresets: snapshot.rgbPresets.filter(preset => preset.id !== id) };
    });
    return reply.code(204).send();
  });

  server.post('/api/v1/keyboard-lighting-presets', async (request, reply) => {
    const body = parseKeyboardLightingPresetCreate(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => ({
      ...snapshot,
      keyboardLightingPresets: [...snapshot.keyboardLightingPresets, { id: randomUUID(), ...body }],
    }));
    return reply.code(201).send(updated.keyboardLightingPresets.at(-1));
  });

  server.patch<{ Params: RouteIdParams }>('/api/v1/keyboard-lighting-presets/:id', async request => {
    const id = resourceId(request);
    const body = parseKeyboardLightingPresetPatch(request.body);
    if (!body) failValidation();
    const updated = await updateSnapshot(services.store, snapshot => {
      if (!snapshot.keyboardLightingPresets.some(preset => preset.id === id)) {
        throw new ApiError(404, 'not_found', 'Keyboard lighting preset not found');
      }
      return { ...snapshot, keyboardLightingPresets: snapshot.keyboardLightingPresets.map(preset =>
        preset.id === id ? { ...preset, ...body } : preset) };
    });
    return updated.keyboardLightingPresets.find(preset => preset.id === id);
  });

  server.delete<{ Params: RouteIdParams }>('/api/v1/keyboard-lighting-presets/:id', async (request, reply) => {
    const id = resourceId(request);
    ensureEmptyBody(request.body);
    await updateSnapshot(services.store, snapshot => {
      if (!snapshot.keyboardLightingPresets.some(preset => preset.id === id)) {
        throw new ApiError(404, 'not_found', 'Keyboard lighting preset not found');
      }
      return { ...snapshot, keyboardLightingPresets: snapshot.keyboardLightingPresets.filter(preset => preset.id !== id) };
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
