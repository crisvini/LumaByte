import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildServer } from '../src/server/app.js';
import { resolveCommandTarget } from '../src/server/api.js';
import { ghoulMk2Capabilities, peripheralSupportsRgb, verifiedLampCapabilities } from '../src/shared/capabilities.js';
import type { ActiveKeyboardLightingSession, CommandMemberStatus, CommandResult, CommandTarget, DeviceCommand, KeyboardLightingConfiguration, LightingCommand, RgbColor } from '../src/shared/contracts.js';
import { StateStore } from '../src/server/state-store.js';
import type { AppSnapshot, DeviceRegistration } from '../src/server/state-schema.js';
import { MixedCommandCoordinator, type PeripheralExecutionPort, type PrivatePeripheralCandidate } from '../src/server/mixed-command-coordinator.js';
import type { ContinuousRgbOperationResult, KeyboardRgbOperationResult } from '../src/server/peripherals/peripheral-manager.js';

const serverSettings = { mode: 'development' as const, host: '127.0.0.1' as const, port: 4781 };
const mutationHeaders = { host: 'localhost:4781', origin: 'http://localhost:4781', 'content-type': 'application/json' };

async function createApiContext(options: { readonly peripheralEnabled?: boolean; readonly peripheralWritesEnabled?: boolean; readonly keyboardConnected?: boolean; readonly holdKeyboard?: boolean; readonly sustainedRgb?: boolean } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'lumabyte-api-'));
  const store = await StateStore.open({ directory, server: serverSettings });
  const seed = { alias: 'bulb-1' as const, identity: { deviceId: 'synthetic-device-1', version: '3.5' as const } };
  let runtimeRevision = 0;
  let nextCommandStatus: CommandMemberStatus = 'requested';
  let commandCapacityAvailable = true;
  const commandResults = new Map<string, CommandResult>();
  const collectiveCalls: Array<{ commandId: string; target: CommandTarget; deviceId: string; action: DeviceCommand }> = [];
  const keyboardCalls: Array<{ id: string; color: { readonly red: number; readonly green: number; readonly blue: number } }> = [];
  const lightingConfigurationCalls: Array<{ id: string; configuration: KeyboardLightingConfiguration }> = [];
  const activeLightingSessions: ActiveKeyboardLightingSession[] = [];
  let peripheralGeneration = 4;
  let peripheralEnabled = options.peripheralEnabled ?? false;
  const candidate: PrivatePeripheralCandidate = {
    id: '00000000-0000-4000-8000-000000000099',
    generation: 4,
    identityFingerprint: `hmac-sha256:${'d'.repeat(64)}`,
    model: 'Mancer Ghoul MK2',
    supportedColors: ghoulMk2Capabilities.rgb.supportedColors,
    supportedRange: ghoulMk2Capabilities.rgb.supportedRange,
  };
  const deviceService = {
    get stateRevision() { return runtimeRevision; },
    advanceStateRevision() { runtimeRevision += 1; },
    setNextCommandStatus(status: CommandMemberStatus) { nextCommandStatus = status; },
    setCommandCapacityAvailable(available: boolean) { commandCapacityAvailable = available; },
    setCommandStatus(commandId: string, status: CommandMemberStatus) {
      const current = commandResults.get(commandId);
      if (!current) return;
      commandResults.set(commandId, {
        ...current,
        status,
        results: current.results.map(result => ({ ...result, status })),
      });
      runtimeRevision += 1;
      coordinator?.observeLampResult(commandResults.get(commandId)!);
    },
    commandResults() { return [...commandResults.values()]; },
    submitCommand(commandId: string, deviceId: string, action: LightingCommand) {
      void action;
      if (!commandCapacityAvailable) return undefined;
      const result = {
        commandId,
        target: { type: 'device', deviceId },
        status: nextCommandStatus,
        results: [{ deviceId, status: nextCommandStatus, message: 'private driver detail' }],
        privateDeviceId: 'synthetic-device-1',
      } as unknown as CommandResult;
      commandResults.set(commandId, result);
      runtimeRevision += 1;
      return result;
    },
    submitCollectiveCommand(commandId: string, target: CommandTarget, deviceId: string, action: DeviceCommand) {
      if (!commandCapacityAvailable) return undefined;
      collectiveCalls.push({ commandId, target, deviceId, action });
      const current = commandResults.get(commandId);
      const results = [...(current?.results ?? []), { deviceId, status: nextCommandStatus, message: 'private driver detail' }];
      const result = {
        commandId,
        target,
        status: results.every(member => member.status === nextCommandStatus) ? nextCommandStatus : 'partial',
        results,
        privateDeviceId: 'synthetic-device-1',
      } as unknown as CommandResult;
      commandResults.set(commandId, result);
      runtimeRevision += 1;
      return result;
    },
    listDevices(registrations: typeof store.snapshot.registrations) {
      return registrations.map(registration => ({
        id: registration.publicId,
        name: registration.name,
        model: registration.alias === 'bulb-1' ? 'LED BULB W5K' : 'Luminaria A60',
        availability: 'unknown' as const,
        capabilities: verifiedLampCapabilities[registration.alias],
        state: null,
      }));
    },
    async discover() {
      return [{ id: 'candidate-opaque-1', alias: 'bulb-1' as const, name: 'LED BULB W5K', model: 'LED BULB W5K', protocol: '3.5' as const }];
    },
    consumeCandidate(candidateId: string) {
      return candidateId === 'candidate-opaque-1' ? seed : undefined;
    },
    sync() {},
  };
  const peripheralService: PeripheralExecutionPort = {
    get enabled() { return peripheralEnabled; },
    get writesEnabled() { return options.peripheralWritesEnabled ?? true; },
    get sustainedRgb() { return options.sustainedRgb ?? false; },
    currentGeneration: () => peripheralGeneration,
    listCandidates: () => [candidate],
    getConnectionState: () => options.keyboardConnected ? 'connected' : 'disconnected',
    supportsColor: (_id, color: RgbColor) => peripheralSupportsRgb(ghoulMk2Capabilities.rgb, color),
    activeLightingSessions: () => activeLightingSessions,
    applyTemporaryRgb: async (id, color, onProgress, _operationId, signal) => {
      keyboardCalls.push({ id, color });
      const progress: KeyboardRgbOperationResult = {
        id: 'manager-private-id', generation: peripheralGeneration, state: 'transmitting', requestedRgb: { r: color.red, g: color.green, b: color.blue },
        encodedRgb: { r: color.red, g: color.green, b: color.blue }, stage: 'report-transmission', failureStage: null,
        reportsSubmitted: 0, acknowledgedReports: 0, delivery: 'not-sent', acknowledgement: 'none', observedRgb: null, errorCode: null,
      };
      onProgress?.(progress);
      if (options.holdKeyboard) {
        return await new Promise<KeyboardRgbOperationResult>(resolve => {
          signal?.addEventListener('abort', () => resolve({ ...progress, state: 'cancelled', errorCode: 'cancelled' }), { once: true });
        });
      }
      return {
        ...progress,
        state: 'acknowledged',
        stage: 'complete',
        failureStage: null,
        reportsSubmitted: 7,
        acknowledgedReports: 7,
        delivery: 'acknowledged',
        acknowledgement: 'complete',
      };
    },
    applyLightingConfiguration: async (id, configuration, onProgress, operationId, signal) => {
      lightingConfigurationCalls.push({ id, configuration });
      const color = configuration.mode === 'static' ? configuration.color
        : configuration.effect.effect === 'rainbow' ? { red: 254, green: 0, blue: 0 } : configuration.effect.colors[0]!;
      const progress: ContinuousRgbOperationResult = {
        id: 'private-fixture-manager-id', generation: peripheralGeneration, state: 'running',
        requestedRgb: { r: color.red, g: color.green, b: color.blue }, encodedRgb: { r: color.red, g: color.green, b: color.blue },
        framesAttempted: 1, framesAcknowledged: 1, reportsAcknowledged: 7,
        startedAt: '2026-12-18T12:00:00Z', endedAt: null, transmissionEndedAt: null, cleanupCompletedAt: null,
        actualElapsedDurationMs: 100, transmissionElapsedDurationMs: 100, cancellationReason: null,
        disconnectOrShutdownReason: null, stopReason: null, physicalObservation: null, errorCode: null,
      };
      if (operationId) activeLightingSessions.push({ keyboardId: id, operationId, configuration, status: 'active',
        startedAt: progress.startedAt!, currentColor: color, framesAcknowledged: 1, reportsAcknowledged: 7 });
      onProgress?.(progress);
      if (options.holdKeyboard) {
        return await new Promise<ContinuousRgbOperationResult>(resolve => {
          signal?.addEventListener('abort', () => {
            const index = activeLightingSessions.findIndex(session => session.keyboardId === id);
            if (index >= 0) activeLightingSessions.splice(index, 1);
            resolve({ ...progress, state: 'cancelled', errorCode: 'cancelled', stopReason: 'cancelled' });
          }, { once: true });
        });
      }
      activeLightingSessions.splice(0, activeLightingSessions.length,
        ...activeLightingSessions.filter(session => session.keyboardId !== id));
      return { ...progress, state: 'succeeded', endedAt: '2026-12-18T12:00:01Z', transmissionEndedAt: '2026-12-18T12:00:01Z', cleanupCompletedAt: '2026-12-18T12:00:01Z' };
    },
  };
  const coordinator = new MixedCommandCoordinator({ devices: deviceService, peripherals: peripheralService });
  const serverOptions = {
    mode: 'development',
    port: 4781,
    apiServices: { store, devices: deviceService, mixedCommands: coordinator, peripherals: peripheralService, bootId: 'synthetic-boot-id' },
  };
  const server = Reflect.apply(buildServer, undefined, [serverOptions]) as ReturnType<typeof buildServer>;
  return {
    server,
    store,
    devices: deviceService,
    collectiveCalls,
    keyboardCalls,
    lightingConfigurationCalls,
    advancePeripheralGeneration() { peripheralGeneration += 1; },
    setPeripheralEnabled(value: boolean) { peripheralEnabled = value; },
    async close() {
      await server.close();
      await store.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test('returns normalized state and safe discovery candidates without private identity fields', async () => {
  const context = await createApiContext();
  try {
    const health = await context.server.inject({ method: 'GET', url: '/api/v1/health', headers: { host: 'localhost:4781' } });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().service, 'LumaByte');
    assert.equal(health.json().mode, 'development');
    assert.deepEqual(health.json().devices, { online: 0, offline: 0, unknown: 0 });

    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(state.statusCode, 200);
    assert.equal(state.headers['cache-control'], 'no-store');
    assert.deepEqual(state.json(), {
      bootId: 'synthetic-boot-id',
      revision: 0,
      devices: [],
      groups: [],
      presets: [],
      peripherals: [],
      keyboardLighting: [],
      keyboardLightingPresets: [],
      peripheralSubsystem: {
        state: 'disabled', writesEnabled: false, boundedContinuousRgb: false,
        message: 'Keyboard support is disabled. Enable keyboard discovery in the local LumaByte settings to continue.',
      },
      peripheralCandidates: [],
      rgbPresets: [],
      activeKeyboardLightingSessions: [],
      peripheralCommands: [],
      favorites: [],
      preferences: { favoriteDeviceIds: [] },
      commands: [],
    });

    const discovered = await context.server.inject({ method: 'POST', url: '/api/v1/discover', headers: mutationHeaders, payload: {} });
    assert.equal(discovered.statusCode, 200);
    assert.deepEqual(discovered.json(), {
      candidates: [{ id: 'candidate-opaque-1', alias: 'bulb-1', name: 'LED BULB W5K', model: 'LED BULB W5K', protocol: '3.5' }],
    });
    assert.doesNotMatch(discovered.body, /synthetic-device-1|deviceId|host|productKey|localKey/i);
  } finally {
    await context.close();
  }
});

test('read-only peripheral qualification blocks keyboard lighting requests before dispatch', async () => {
  const context = await createApiContext({ peripheralEnabled: true, peripheralWritesEnabled: false, keyboardConnected: true });
  try {
    const candidate = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    const created = await context.server.inject({ method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: candidate.json().peripheralCandidates[0].id, name: 'Studio keyboard' } });
    assert.equal(created.statusCode, 201);

    const response = await context.server.inject({ method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'keyboard', keyboardId: created.json().id }, action: { type: 'color', color: { red: 254, green: 0, blue: 0 } } } });
    assert.equal(response.statusCode, 503);
    assert.equal(response.json().error.code, 'peripheral_read_only');
    assert.equal(context.keyboardCalls.length, 0);
    assert.equal(context.collectiveCalls.length, 0);
  } finally {
    await context.close();
  }
});

test('cancels an active keyboard operation without affecting its mixed operation record', async () => {
  const context = await createApiContext({ peripheralEnabled: true, keyboardConnected: true, holdKeyboard: true });
  try {
    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    const registered = await context.server.inject({ method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: state.json().peripheralCandidates[0].id, name: 'Studio keyboard' } });
    const accepted = await context.server.inject({ method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'keyboard', keyboardId: registered.json().id }, action: { type: 'color', color: { red: 254, green: 0, blue: 0 } } } });
    assert.equal(accepted.statusCode, 202);

    const cancelled = await context.server.inject({ method: 'POST', url: `/api/v1/keyboard-commands/${accepted.json().commandId}/cancel`, headers: mutationHeaders, payload: {} });
    assert.equal(cancelled.statusCode, 200);
    assert.deepEqual(cancelled.json(), { cancelled: true });
    await new Promise(resolve => setImmediate(resolve));
    const latest = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(latest.json().peripheralCommands[0].members[0].status, 'cancelled');
  } finally {
    await context.close();
  }
});

test('registers, renames, and removes peripherals using fresh opaque candidates', async () => {
  const context = await createApiContext({ peripheralEnabled: true, keyboardConnected: true });
  try {
    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(state.statusCode, 200);
    assert.deepEqual(state.json().peripheralCandidates[0], {
      id: '00000000-0000-4000-8000-000000000099',
      model: 'Mancer Ghoul MK2',
      capabilities: {
        rgb: { supportedColors: [], supportedRange: { minimum: 0, maximum: 255, blackSupported: false }, temporary: true },
        effects: false,
        brightness: false,
        speed: false,
        direction: false,
        lightingPower: false,
      },
    });
    assert.doesNotMatch(state.body, /hmac-sha256|devicePath|serialNumber|rawReport|identityFingerprint/i);

    const created = await context.server.inject({
      method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: '00000000-0000-4000-8000-000000000099', name: 'Studio keyboard' },
    });
    assert.equal(created.statusCode, 201);
    assert.deepEqual(created.json(), {
      id: created.json().id,
      name: 'Studio keyboard',
      model: 'Mancer Ghoul MK2',
      availability: 'online',
      connectionState: 'connected',
      capabilities: {
        rgb: { supportedColors: [], supportedRange: { minimum: 0, maximum: 255, blackSupported: false }, temporary: true },
        effects: false,
        brightness: false,
        speed: false,
        direction: false,
        lightingPower: false,
      },
    });
    assert.doesNotMatch(created.body, /hmac-sha256|devicePath|serialNumber|rawReport|identityFingerprint/i);
    const registeredState = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.deepEqual(registeredState.json().peripheralCandidates, []);

    const duplicate = await context.server.inject({
      method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: '00000000-0000-4000-8000-000000000099', name: 'Duplicate' },
    });
    assert.equal(duplicate.statusCode, 409);
    assert.equal(duplicate.json().error.code, 'peripheral_already_registered');

    const renamed = await context.server.inject({
      method: 'PATCH', url: `/api/v1/peripherals/${created.json().id}`, headers: mutationHeaders,
      payload: { name: 'Renamed keyboard' },
    });
    assert.equal(renamed.statusCode, 200);
    assert.equal(renamed.json().name, 'Renamed keyboard');
    const removed = await context.server.inject({
      method: 'DELETE', url: `/api/v1/peripherals/${created.json().id}`, headers: mutationHeaders, payload: {},
    });
    assert.equal(removed.statusCode, 204);
    const removedState = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(removedState.json().peripheralCandidates.length, 1);
    assert.deepEqual(context.keyboardCalls, []);
  } finally {
    await context.close();
  }
});

test('rejects native effect actions through a group before either execution path receives a command', async () => {
  const context = await createApiContext({ peripheralEnabled: true, keyboardConnected: true });
  try {
    const response = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: {
        target: { type: 'group', groupId: '00000000-0000-4000-8000-000000000024' },
        action: { type: 'effect', effectId: 'wave' },
      },
    });
    assert.equal(response.statusCode, 400);
    assert.deepEqual(context.collectiveCalls, []);
    assert.deepEqual(context.keyboardCalls, []);
  } finally {
    await context.close();
  }
});

test('rejects expired and disabled peripheral candidates without changing storage', async () => {
  const stale = await createApiContext({ peripheralEnabled: true });
  try {
    stale.advancePeripheralGeneration();
    const response = await stale.server.inject({
      method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: '00000000-0000-4000-8000-000000000099', name: 'Keyboard' },
    });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error.code, 'candidate_stale');
    assert.equal(stale.store.snapshot.peripherals.length, 0);
  } finally {
    await stale.close();
  }

  const disabled = await createApiContext();
  try {
    const response = await disabled.server.inject({
      method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: '00000000-0000-4000-8000-000000000099', name: 'Keyboard' },
    });
    assert.equal(response.statusCode, 503);
    assert.equal(disabled.store.snapshot.peripherals.length, 0);
  } finally {
    await disabled.close();
  }
});

test('disables keyboard dispatch without removing v2 data and re-enables without replay', async () => {
  const context = await createApiContext({ peripheralEnabled: true, keyboardConnected: true });
  try {
    const created = await context.server.inject({
      method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: '00000000-0000-4000-8000-000000000099', name: 'Studio keyboard' },
    });
    const keyboardId = created.json().id as string;
    const registration = context.store.snapshot.peripherals[0];
    context.setPeripheralEnabled(false);
    const requestedWhileDisabled = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'keyboard', keyboardId }, action: { type: 'color', color: { red: 254, green: 0, blue: 0 } } },
    });
    assert.equal(requestedWhileDisabled.statusCode, 202);
    assert.equal(requestedWhileDisabled.json().result.members[0].status, 'unavailable');
    assert.deepEqual(context.keyboardCalls, []);
    context.setPeripheralEnabled(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(context.keyboardCalls, []);
    assert.deepEqual(context.store.snapshot.peripherals[0], registration);
  } finally {
    await context.close();
  }
});

test('preserves the latest v2 lamps, groups, favorites, RGB presets, and post-disable lamp edits', async () => {
  const context = await createApiContext({ peripheralEnabled: true, keyboardConnected: true });
  try {
    const lampResponse = await context.server.inject({ method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' } });
    const lampId = lampResponse.json().id as string;
    const keyboardCandidate = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    const keyboardResponse = await context.server.inject({ method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: keyboardCandidate.json().peripheralCandidates[0].id, name: 'Studio keyboard' } });
    const keyboardId = keyboardResponse.json().id as string;
    const groupResponse = await context.server.inject({ method: 'POST', url: '/api/v1/groups', headers: mutationHeaders,
      payload: { name: 'Desk setup', members: [{ type: 'lamp', id: lampId }, { type: 'keyboard', id: keyboardId }] } });
    const groupId = groupResponse.json().id as string;
    await context.server.inject({ method: 'PATCH', url: '/api/v1/preferences', headers: mutationHeaders,
      payload: { favoriteDeviceIds: [lampId] } });
    await context.server.inject({ method: 'POST', url: '/api/v1/rgb-presets', headers: mutationHeaders,
      payload: { name: 'Saved blue', color: { red: 1, green: 2, blue: 3 } } });

    context.setPeripheralEnabled(false);
    const lampEdit = await context.server.inject({ method: 'PATCH', url: `/api/v1/devices/${lampId}`, headers: mutationHeaders,
      payload: { name: 'Desk lamp updated' } });
    assert.equal(lampEdit.statusCode, 200);
    context.setPeripheralEnabled(true);

    const latest = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(context.store.snapshot.schemaVersion, 3);
    assert.equal(latest.json().devices[0].name, 'Desk lamp updated');
    assert.deepEqual(latest.json().preferences.favoriteDeviceIds, [lampId]);
    assert.deepEqual(latest.json().groups.find((group: { id: string }) => group.id === groupId).members, [
      { type: 'lamp', id: lampId }, { type: 'keyboard', id: keyboardId },
    ]);
    assert.equal(latest.json().rgbPresets.length, 1);
    assert.equal(latest.json().peripherals.length, 1);
  } finally {
    await context.close();
  }
});

test('supports typed mixed groups, RGB preset CRUD, independent command outcomes, and keyboard capability rejection', async () => {
  const context = await createApiContext({ peripheralEnabled: true, keyboardConnected: true });
  try {
    const lampResponse = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    const lampId = lampResponse.json().id as string;
    const keyboardResponse = await context.server.inject({
      method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: '00000000-0000-4000-8000-000000000099', name: 'Studio keyboard' },
    });
    const keyboardId = keyboardResponse.json().id as string;
    const groupResponse = await context.server.inject({
      method: 'POST', url: '/api/v1/groups', headers: mutationHeaders,
      payload: { name: 'Studio', members: [{ type: 'lamp', id: lampId }, { type: 'keyboard', id: keyboardId }] },
    });
    assert.equal(groupResponse.statusCode, 201);
    const groupId = groupResponse.json().id as string;
    assert.deepEqual(groupResponse.json().members, [{ type: 'lamp', id: lampId }, { type: 'keyboard', id: keyboardId }]);
    assert.deepEqual(groupResponse.json().deviceIds, [lampId]);

    const renamedGroup = await context.server.inject({
      method: 'PATCH', url: `/api/v1/groups/${groupId}`, headers: mutationHeaders, payload: { name: 'Studio setup' },
    });
    assert.equal(renamedGroup.statusCode, 200);
    assert.deepEqual(renamedGroup.json().members, groupResponse.json().members);
    const reorderedGroup = await context.server.inject({
      method: 'PATCH', url: `/api/v1/groups/${groupId}`, headers: mutationHeaders,
      payload: { members: [{ type: 'keyboard', id: keyboardId }, { type: 'lamp', id: lampId }] },
    });
    assert.equal(reorderedGroup.statusCode, 200);
    assert.deepEqual(reorderedGroup.json().members, [{ type: 'keyboard', id: keyboardId }, { type: 'lamp', id: lampId }]);
    assert.deepEqual(reorderedGroup.json().deviceIds, [lampId]);
    const unsafeLegacyEdit = await context.server.inject({
      method: 'PATCH', url: `/api/v1/groups/${groupId}`, headers: mutationHeaders, payload: { deviceIds: [lampId] },
    });
    assert.equal(unsafeLegacyEdit.statusCode, 400);

    const preset = await context.server.inject({
      method: 'POST', url: '/api/v1/rgb-presets', headers: mutationHeaders,
      payload: { name: 'Qualified red', color: { red: 254, green: 0, blue: 0 } },
    });
    assert.equal(preset.statusCode, 201);
    assert.deepEqual(preset.json(), { id: preset.json().id, name: 'Qualified red', color: { red: 254, green: 0, blue: 0 } });
    assert.equal('state' in preset.json(), false);
    const patchedPreset = await context.server.inject({
      method: 'PATCH', url: `/api/v1/rgb-presets/${preset.json().id}`, headers: mutationHeaders,
      payload: { name: 'Temporary red' },
    });
    assert.equal(patchedPreset.statusCode, 200);
    assert.equal(patchedPreset.json().name, 'Temporary red');

    const accepted = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'group', groupId }, action: { type: 'rgb-preset', presetId: preset.json().id } },
    });
    assert.equal(accepted.statusCode, 202);
    const operationId = accepted.json().commandId as string;
    assert.equal(accepted.json().result.operationId, operationId);
    assert.equal(accepted.json().result.members.length, 2);
    assert.deepEqual(accepted.json().result.members.map((item: { member: { type: string; id: string } }) => item.member), [
      { type: 'keyboard', id: keyboardId }, { type: 'lamp', id: lampId },
    ]);
    assert.equal(context.collectiveCalls.length, 1);
    assert.deepEqual(context.collectiveCalls[0]?.action, { type: 'color', color: { red: 254, green: 0, blue: 0 } });
    assert.equal(context.collectiveCalls[0]?.commandId, operationId);
    assert.deepEqual(context.keyboardCalls, [{ id: keyboardId, color: { red: 254, green: 0, blue: 0 } }]);
    assert.equal(accepted.json().result.members.find((item: { member: { type: string } }) => item.member.type === 'keyboard').status, 'pending');
    assert.equal(accepted.json().result.members.find((item: { member: { type: string } }) => item.member.type === 'keyboard').observation.status, 'unknown');
    assert.deepEqual(accepted.json().result.members.map((item: { requestedColor: unknown }) => item.requestedColor), [
      { red: 254, green: 0, blue: 0 }, { red: 254, green: 0, blue: 0 },
    ]);

    context.devices.setCommandStatus(operationId, 'confirmed');
    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(state.statusCode, 200);
    assert.equal(state.json().peripheralCommands.find((item: { operationId: string }) => item.operationId === operationId).status, 'acknowledged');
    assert.equal(state.json().peripheralCommands.find((item: { operationId: string }) => item.operationId === operationId)
      .members.find((item: { member: { type: string } }) => item.member.type === 'keyboard').keyboardAcknowledgedReports, 7);
    assert.equal(state.json().commands.some((item: { commandId: string }) => item.commandId === operationId), false);
    assert.equal(state.json().peripherals[0].id, keyboardId);
    assert.doesNotMatch(state.body, /hmac-sha256|devicePath|serialNumber|rawReport|identityFingerprint|native driver/i);

    const individualWhite = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'keyboard', keyboardId }, action: { type: 'color', color: { red: 255, green: 255, blue: 255 } } },
    });
    assert.equal(individualWhite.statusCode, 202);
    assert.equal(individualWhite.json().result.members[0].status, 'pending');
    assert.deepEqual(context.keyboardCalls.at(-1), { id: keyboardId, color: { red: 255, green: 255, blue: 255 } });

    const lampWritesBeforeUnsupportedColor = context.collectiveCalls.length;
    const keyboardFramesBeforeUnsupportedColor = context.keyboardCalls.length;
    const unsupported = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'group', groupId }, action: { type: 'color', color: { red: 0, green: 0, blue: 0 } } },
    });
    assert.equal(unsupported.statusCode, 202);
    assert.equal(unsupported.json().result.status, 'pending');
    assert.equal(unsupported.json().result.members.find((item: { member: { type: string } }) => item.member.type === 'keyboard').status, 'unsupported');
    assert.match(unsupported.json().result.members.find((item: { member: { type: string } }) => item.member.type === 'keyboard').message, /does not support/i);
    assert.equal(context.collectiveCalls.length, lampWritesBeforeUnsupportedColor + 1);
    assert.deepEqual(context.collectiveCalls.at(-1)?.action, { type: 'color', color: { red: 0, green: 0, blue: 0 } });
    assert.equal(context.keyboardCalls.length, keyboardFramesBeforeUnsupportedColor);
    const unsupportedOperationId = unsupported.json().commandId as string;
    context.devices.setCommandStatus(unsupportedOperationId, 'confirmed');
    const unsupportedTerminalState = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(unsupportedTerminalState.json().peripheralCommands.find((item: { operationId: string }) => item.operationId === unsupportedOperationId).status, 'partial');
    const unsupportedPower = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'keyboard', keyboardId }, action: { type: 'power', value: true } },
    });
    assert.equal(unsupportedPower.statusCode, 202);
    assert.equal(unsupportedPower.json().result.members[0].status, 'unsupported');

    const fullStatePreset = await context.server.inject({
      method: 'POST', url: '/api/v1/presets', headers: mutationHeaders,
      payload: { name: 'White mode', category: 'preset', state: { power: true, mode: 'white', brightness: 450, temperature: 250 } },
    });
    const fullStateApply = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'group', groupId }, action: { type: 'preset', presetId: fullStatePreset.json().id } },
    });
    assert.equal(fullStateApply.statusCode, 202);
    assert.equal(context.collectiveCalls.at(-1)?.action.type, 'apply-state');
    assert.equal(fullStateApply.json().result.members.find((item: { member: { type: string } }) => item.member.type === 'keyboard').status, 'unsupported');
    const unsupportedCct = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'keyboard', keyboardId }, action: { type: 'temperature', value: 500 } },
    });
    assert.equal(unsupportedCct.statusCode, 202);
    assert.equal(unsupportedCct.json().result.members[0].status, 'unsupported');

    const deletedPreset = await context.server.inject({
      method: 'DELETE', url: `/api/v1/rgb-presets/${preset.json().id}`, headers: mutationHeaders, payload: {},
    });
    assert.equal(deletedPreset.statusCode, 204);
    const keyboardWritesBeforeRemoval = context.keyboardCalls.length;
    const removedKeyboard = await context.server.inject({
      method: 'DELETE', url: `/api/v1/peripherals/${keyboardId}`, headers: mutationHeaders, payload: {},
    });
    assert.equal(removedKeyboard.statusCode, 204);
    assert.equal(context.keyboardCalls.length, keyboardWritesBeforeRemoval);
    const remainingGroup = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.deepEqual(remainingGroup.json().groups[0].members, [{ type: 'lamp', id: lampId }]);
  } finally {
    await context.close();
  }
});

test('persists software effect configurations, favorites, and active sessions independently of hardware readback', async () => {
  const context = await createApiContext({ peripheralEnabled: true, keyboardConnected: true, sustainedRgb: true, holdKeyboard: true });
  try {
    const candidateResponse = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.deepEqual(candidateResponse.json().peripheralCandidates[0].capabilities.softwareEffects, [
      'rainbow', 'corrugated', 'cloud', 'serpentine', 'spectrum', 'breath', 'normal', 'stars', 'flowers', 'roll', 'wave', 'cartoon', 'rain',
      'breathing', 'pulse', 'color-cycle', 'sequence', 'shimmer', 'fire', 'sparkle',
    ]);
    assert.equal(candidateResponse.json().peripheralCandidates[0].capabilities.rgb.sustained, true);
    const keyboardResponse = await context.server.inject({ method: 'POST', url: '/api/v1/peripherals', headers: mutationHeaders,
      payload: { candidateId: candidateResponse.json().peripheralCandidates[0].id, name: 'Studio keyboard' } });
    const keyboardId = keyboardResponse.json().id as string;
    const configuration: KeyboardLightingConfiguration = {
      mode: 'effect',
      effect: { effect: 'color-cycle', colors: [{ red: 254, green: 0, blue: 0 }, { red: 0, green: 0, blue: 254 }], brightnessPercent: 80, speed: 4 },
    };
    const favorite = await context.server.inject({ method: 'POST', url: '/api/v1/keyboard-lighting-presets', headers: mutationHeaders,
      payload: { name: 'Slow cycle', category: 'favorite', configuration } });
    assert.equal(favorite.statusCode, 201);
    assert.deepEqual(favorite.json().configuration, configuration);
    const renamed = await context.server.inject({ method: 'PATCH', url: `/api/v1/keyboard-lighting-presets/${favorite.json().id}`, headers: mutationHeaders,
      payload: { name: 'Blue and red' } });
    assert.equal(renamed.json().name, 'Blue and red');

    const accepted = await context.server.inject({ method: 'POST', url: `/api/v1/peripherals/${keyboardId}/lighting`, headers: mutationHeaders,
      payload: { configuration } });
    assert.equal(accepted.statusCode, 202);
    const operationId = accepted.json().commandId as string;
    assert.equal(accepted.json().result.operationId, operationId);
    await new Promise(resolve => setImmediate(resolve));

    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.deepEqual(state.json().keyboardLighting[0], { keyboardId, configuration });
    assert.equal(state.json().keyboardLightingPresets[0].id, favorite.json().id);
    assert.deepEqual(state.json().activeKeyboardLightingSessions[0], {
      keyboardId, operationId, configuration, status: 'active', startedAt: '2026-12-18T12:00:00Z',
      currentColor: { red: 254, green: 0, blue: 0 }, framesAcknowledged: 1, reportsAcknowledged: 7,
    });
    assert.equal(state.json().peripheralCommands.find((item: { operationId: string }) => item.operationId === operationId).members[0].observation.status, 'unknown');
    assert.deepEqual(context.lightingConfigurationCalls, [{ id: keyboardId, configuration }]);
    assert.doesNotMatch(state.body, /identityFingerprint|rawReport|serialNumber|devicePath/i);

    const cancelled = await context.server.inject({ method: 'POST', url: `/api/v1/keyboard-commands/${operationId}/cancel`, headers: mutationHeaders, payload: {} });
    assert.equal(cancelled.statusCode, 200);
    await new Promise(resolve => setImmediate(resolve));
    const afterCancel = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.deepEqual(afterCancel.json().activeKeyboardLightingSessions, []);
    assert.equal(afterCancel.json().keyboardLighting[0].configuration.effect.effect, 'color-cycle');

    const deleted = await context.server.inject({ method: 'DELETE', url: `/api/v1/keyboard-lighting-presets/${favorite.json().id}`, headers: mutationHeaders, payload: {} });
    assert.equal(deleted.statusCode, 204);
  } finally {
    await context.close();
  }
});

test('applies saved presets and lighting favorites explicitly while keeping device favorites separate', async () => {
  const context = await createApiContext();
  try {
    const created = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    const firstId = created.json().id as string;
    const secondRegistration: DeviceRegistration = {
      publicId: '00000000-0000-4000-8000-000000000002',
      alias: 'bulb-2',
      name: 'Floor lamp',
      identity: { deviceId: 'synthetic-device-2', version: '3.3' },
    };
    await context.store.update(snapshot => ({
      ...snapshot,
      registrations: [...snapshot.registrations, secondRegistration],
      preferences: { favoriteDeviceIds: [firstId] },
    }));

    const whiteState = { power: false, mode: 'white', brightness: 320, temperature: 120 } as const;
    const whitePresetResponse = await context.server.inject({
      method: 'POST', url: '/api/v1/presets', headers: mutationHeaders,
      payload: { name: 'Night white', category: 'preset', state: whiteState },
    });
    assert.equal(whitePresetResponse.statusCode, 201);
    const whitePresetId = whitePresetResponse.json().id as string;

    const whiteApplied = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'device', deviceId: firstId }, action: { type: 'preset', presetId: whitePresetId } },
    });
    assert.equal(whiteApplied.statusCode, 202);
    assert.deepEqual(context.collectiveCalls[0]?.action, { type: 'apply-state', state: whiteState });

    const colorState = {
      power: true,
      mode: 'colour',
      color: { red: 255, green: 0, blue: 0 },
      brightness: 430,
    } as const;
    const favoriteResponse = await context.server.inject({
      method: 'POST', url: '/api/v1/presets', headers: mutationHeaders,
      payload: { name: 'Favorite red', category: 'favorite', state: colorState },
    });
    assert.equal(favoriteResponse.statusCode, 201);
    const favoriteId = favoriteResponse.json().id as string;

    const favoriteApplied = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'all' }, action: { type: 'preset', presetId: favoriteId } },
    });
    assert.equal(favoriteApplied.statusCode, 202);
    const collectiveCalls = context.collectiveCalls.slice(1);
    assert.deepEqual(collectiveCalls.map(call => call.action), [
      { type: 'apply-state', state: colorState },
      { type: 'apply-state', state: colorState },
    ]);
    assert.equal(new Set(collectiveCalls.map(call => call.commandId)).size, 1);
    assert.deepEqual(favoriteApplied.json().result.results.map((member: { deviceId: string }) => member.deviceId), [
      firstId, secondRegistration.publicId,
    ]);

    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.deepEqual(state.json().favorites, [firstId]);
    assert.deepEqual(state.json().presets.map((preset: { category: string }) => preset.category), ['preset', 'favorite']);
  } finally {
    await context.close();
  }
});

test('resolves groups, temporary selections, and all devices once without changing groups on selection', async () => {
  const context = await createApiContext();
  try {
    const created = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    const firstId = created.json().id as string;
    const secondRegistration: DeviceRegistration = {
      publicId: '00000000-0000-4000-8000-000000000002',
      alias: 'bulb-2',
      name: 'Floor lamp',
      identity: { deviceId: 'synthetic-device-2', version: '3.3' },
    };
    await context.store.update(snapshot => ({
      ...snapshot,
      registrations: [...snapshot.registrations, secondRegistration],
    }));
    const secondId = secondRegistration.publicId;

    const firstGroup = await context.server.inject({
      method: 'POST', url: '/api/v1/groups', headers: mutationHeaders,
      payload: { name: 'Room', deviceIds: [firstId, secondId] },
    });
    const firstGroupId = firstGroup.json().id as string;
    const overlappingGroup = await context.server.inject({
      method: 'POST', url: '/api/v1/groups', headers: mutationHeaders,
      payload: { name: 'Desk', deviceIds: [secondId] },
    });
    const overlappingGroupId = overlappingGroup.json().id as string;
    const renamed = await context.server.inject({
      method: 'PATCH', url: `/api/v1/groups/${overlappingGroupId}`, headers: mutationHeaders,
      payload: { name: 'Workspace' },
    });
    assert.equal(renamed.statusCode, 200);
    assert.equal(context.collectiveCalls.length, 0);

    const grouped = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'group', groupId: firstGroupId }, action: { type: 'power', value: true } },
    });
    assert.equal(grouped.statusCode, 202);
    assert.deepEqual(grouped.json().result.results.map((member: { deviceId: string }) => member.deviceId), [firstId, secondId]);
    assert.equal(new Set(context.collectiveCalls.map(call => call.commandId)).size, 1);
    assert.deepEqual(context.collectiveCalls.map(call => call.deviceId), [firstId, secondId]);

    const selected = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'selection', deviceIds: [secondId, firstId, secondId] }, action: { type: 'mode', value: 'white' } },
    });
    assert.equal(selected.statusCode, 202);
    assert.deepEqual(selected.json().result.target, { type: 'selection', deviceIds: [secondId, firstId] });
    assert.deepEqual(selected.json().result.results.map((member: { deviceId: string }) => member.deviceId), [secondId, firstId]);

    const all = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'all' }, action: { type: 'brightness', percent: 40 } },
    });
    assert.equal(all.statusCode, 202);
    assert.deepEqual(all.json().result.results.map((member: { deviceId: string }) => member.deviceId), [firstId, secondId]);
    assert.equal(context.collectiveCalls.length, 6);

    const temporaryState = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(temporaryState.json().groups.length, 2);
    const groupedHistory = temporaryState.json().commands.find((command: { commandId: string }) => command.commandId === grouped.json().commandId);
    assert.deepEqual(groupedHistory.target, { type: 'group', groupId: firstGroupId });
    assert.deepEqual(groupedHistory.results, [
      { deviceId: firstId, status: 'requested' },
      { deviceId: secondId, status: 'requested' },
    ]);
    assert.doesNotMatch(temporaryState.body, /private driver detail|synthetic-device-1/);
    const deleted = await context.server.inject({
      method: 'DELETE', url: `/api/v1/groups/${overlappingGroupId}`, headers: mutationHeaders, payload: {},
    });
    assert.equal(deleted.statusCode, 204);
    assert.equal(context.collectiveCalls.length, 6);
  } finally {
    await context.close();
  }
});

test('rejects invalid collective references and missing lighting presets', async () => {
  const context = await createApiContext();
  try {
    const unknownGroup = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: {
        target: { type: 'group', groupId: '00000000-0000-4000-8000-000000000099' },
        action: { type: 'power', value: true },
      },
    });
    assert.equal(unknownGroup.statusCode, 404);

    const emptySelection = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'selection', deviceIds: [] }, action: { type: 'power', value: true } },
    });
    assert.equal(emptySelection.statusCode, 400);

    const unknownSelectionMember = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: {
        target: { type: 'selection', deviceIds: ['00000000-0000-4000-8000-000000000099'] },
        action: { type: 'power', value: true },
      },
    });
    assert.equal(unknownSelectionMember.statusCode, 400);

    const emptyAllTarget = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: {
        target: { type: 'all' },
        action: { type: 'preset', presetId: '00000000-0000-4000-8000-000000000099' },
      },
    });
    assert.equal(emptyAllTarget.statusCode, 400);

    const created = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    assert.equal(created.statusCode, 201);
    const missingPresetWithTarget = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: {
        target: { type: 'all' },
        action: { type: 'preset', presetId: '00000000-0000-4000-8000-000000000099' },
      },
    });
    assert.equal(missingPresetWithTarget.statusCode, 404);
    assert.equal(context.collectiveCalls.length, 0);
  } finally {
    await context.close();
  }
});

test('accepts only individual device commands and exposes normalized results from state', async () => {
  const context = await createApiContext();
  try {
    const device = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    const deviceId = device.json().id as string;
    const actions: LightingCommand[] = [
      { type: 'power', value: true },
      { type: 'color', color: { red: 255, green: 0, blue: 0 } },
      { type: 'brightness', percent: 75 },
      { type: 'mode', value: 'white' },
      { type: 'temperature', value: 0 },
    ];
    const accepted = [] as Array<{ commandId: string; status: string }>;
    for (const action of actions) {
      const response = await context.server.inject({
        method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
        payload: { target: { type: 'device', deviceId }, action },
      });
      assert.equal(response.statusCode, 202);
      const responseBody = response.json() as { commandId: string; result: { commandId: string; target: { type: string; deviceId: string }; status: string; results: Array<{ deviceId: string; status: string }> } };
      assert.match(responseBody.commandId, /^[0-9a-f-]{36}$/i);
      assert.equal(responseBody.result.commandId, responseBody.commandId);
      assert.equal(responseBody.result.target.type, 'device');
      assert.equal(responseBody.result.target.deviceId, deviceId);
      assert.equal(responseBody.result.status, 'requested');
      assert.deepEqual(responseBody.result.results, [{ deviceId, status: 'requested' }]);
      accepted.push({ commandId: responseBody.commandId, status: responseBody.result.status });
      assert.doesNotMatch(response.body, /private driver detail|synthetic-device-1|localKey|host|rawPayload/i);
    }

    context.devices.setCommandStatus(accepted[0]!.commandId, 'confirmed');
    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(state.statusCode, 200);
    assert.equal(state.json().commands.length, 5);
    assert.equal(state.json().commands[0].status, 'confirmed');
    assert.equal(state.json().revision, context.store.snapshot.revision + 6);
    assert.doesNotMatch(state.body, /private driver detail|synthetic-device-1|localKey|host|rawPayload/i);
  } finally {
    await context.close();
  }
});

test('returns valid unavailable outcomes with HTTP 202 for registered devices', async () => {
  const context = await createApiContext();
  try {
    const device = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    const deviceId = device.json().id as string;
    context.devices.setNextCommandStatus('unavailable');
    const response = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'device', deviceId }, action: { type: 'power', value: false } },
    });
    assert.equal(response.statusCode, 202);
    assert.equal(response.json().result.status, 'unavailable');
    assert.deepEqual(response.json().result.results, [{ deviceId, status: 'unavailable' }]);
  } finally {
    await context.close();
  }
});

test('returns a stable capacity error without accepting a command when runtime is full', async () => {
  const context = await createApiContext();
  try {
    const device = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    const deviceId = device.json().id as string;
    context.devices.setCommandCapacityAvailable(false);
    const response = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'device', deviceId }, action: { type: 'power', value: false } },
    });
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { error: { code: 'command_capacity', message: 'Local command processing is at capacity' } });
    assert.equal(context.devices.commandResults().length, 0);
  } finally {
    await context.close();
  }
});

test('returns not-found errors for unknown group and device targets', async () => {
  const context = await createApiContext();
  try {
    const groupTarget = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'group', groupId: '00000000-0000-4000-8000-000000000001' }, action: { type: 'power', value: true } },
    });
    assert.equal(groupTarget.statusCode, 404);
    assert.deepEqual(groupTarget.json(), { error: { code: 'not_found', message: 'Group not found' } });

    const unknownDevice = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders,
      payload: { target: { type: 'device', deviceId: '00000000-0000-4000-8000-000000000001' }, action: { type: 'power', value: true } },
    });
    assert.equal(unknownDevice.statusCode, 404);
    assert.deepEqual(unknownDevice.json(), { error: { code: 'not_found', message: 'Device not found' } });
  } finally {
    await context.close();
  }
});

test('rejects empty or dangling group membership during target resolution', () => {
  const snapshot = {
    schemaVersion: 2,
    revision: 0,
    registrations: [],
    peripherals: [],
    groups: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Empty', members: [], deviceIds: [] }],
    presets: [],
    rgbPresets: [],
    preferences: { favoriteDeviceIds: [] },
    network: null,
    server: { mode: 'development', host: '127.0.0.1', port: 4781 },
  } as unknown as AppSnapshot;
  assert.throws(() => resolveCommandTarget(snapshot, {
    type: 'group', groupId: '00000000-0000-4000-8000-000000000001',
  }));
  const danglingSnapshot = {
    ...snapshot,
    groups: [{
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Dangling',
      members: [{ type: 'lamp', id: '00000000-0000-4000-8000-000000000002' }],
      deviceIds: ['00000000-0000-4000-8000-000000000002'],
    }],
  } as unknown as AppSnapshot;
  assert.throws(() => resolveCommandTarget(danglingSnapshot, {
    type: 'group', groupId: '00000000-0000-4000-8000-000000000001',
  }));
});

test('advances state revision for volatile runtime changes and stored metadata changes', async () => {
  const context = await createApiContext();
  try {
    const initial = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(initial.json().revision, 0);

    context.devices.advanceStateRevision();
    const runtimeChanged = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(runtimeChanged.json().revision, 1);

    await context.store.update(snapshot => ({ ...snapshot, preferences: { favoriteDeviceIds: [] } }));
    const metadataChanged = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(metadataChanged.json().revision, 2);
  } finally {
    await context.close();
  }
});

test('registers a discovered device with a stable public ID and rejects duplicate registration', async () => {
  const context = await createApiContext();
  try {
    const create = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    assert.equal(create.statusCode, 201);
    const device = create.json() as { id: string; name: string; model: string; availability: string; state: null };
    assert.match(device.id, /^[0-9a-f-]{36}$/i);
    assert.equal(device.name, 'Desk lamp');
    assert.equal(device.model, 'LED BULB W5K');
    assert.equal(device.availability, 'unknown');
    assert.equal(device.state, null);
    assert.doesNotMatch(create.body, /synthetic-device-1|deviceId|host|productKey|localKey/i);

    const duplicate = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Second name' },
    });
    assert.equal(duplicate.statusCode, 409);
    assert.equal(context.store.snapshot.registrations.length, 1);

    const renamed = await context.server.inject({
      method: 'PATCH', url: `/api/v1/devices/${device.id}`, headers: mutationHeaders,
      payload: { name: 'Reading lamp' },
    });
    assert.equal(renamed.statusCode, 200);
    assert.equal(renamed.json().name, 'Reading lamp');

    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(state.statusCode, 200);
    assert.equal(state.headers['cache-control'], 'no-store');
    assert.equal(state.json().devices[0].name, 'Reading lamp');
    assert.equal(state.json().devices[0].availability, 'unknown');
    assert.equal(state.json().devices[0].state, null);
    assert.doesNotMatch(state.body, /synthetic-device-1|"deviceId"|"host"|"productKey"|"localKey"/i);

    const commandRoute = await context.server.inject({
      method: 'POST', url: '/api/v1/commands', headers: mutationHeaders, payload: {},
    });
    assert.equal(commandRoute.statusCode, 400);
  } finally {
    await context.close();
  }
});

test('creates, updates, and removes groups, presets, and favorite preferences', async () => {
  const context = await createApiContext();
  try {
    const createdDevice = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'candidate-opaque-1', name: 'Desk lamp' },
    });
    const deviceId = (createdDevice.json() as { id: string }).id;

    const groupCreate = await context.server.inject({
      method: 'POST', url: '/api/v1/groups', headers: mutationHeaders,
      payload: { name: 'Desk', deviceIds: [deviceId] },
    });
    assert.equal(groupCreate.statusCode, 201);
    const groupId = (groupCreate.json() as { id: string }).id;
    const groupPatch = await context.server.inject({
      method: 'PATCH', url: `/api/v1/groups/${groupId}`, headers: mutationHeaders,
      payload: { name: 'Office' },
    });
    assert.equal(groupPatch.statusCode, 200);
    assert.equal(groupPatch.json().name, 'Office');

    const presetCreate = await context.server.inject({
      method: 'POST', url: '/api/v1/presets', headers: mutationHeaders,
      payload: { name: 'Night', category: 'preset', state: { power: true, mode: 'white', brightness: 400, temperature: 20 } },
    });
    assert.equal(presetCreate.statusCode, 201);
    const presetId = (presetCreate.json() as { id: string }).id;
    const presetPatch = await context.server.inject({
      method: 'PATCH', url: `/api/v1/presets/${presetId}`, headers: mutationHeaders,
      payload: { name: 'Red', category: 'favorite', state: { power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 1000 } },
    });
    assert.equal(presetPatch.statusCode, 200);
    assert.equal(presetPatch.json().category, 'favorite');

    const preferences = await context.server.inject({
      method: 'PATCH', url: '/api/v1/preferences', headers: mutationHeaders,
      payload: { favoriteDeviceIds: [deviceId] },
    });
    assert.equal(preferences.statusCode, 200);
    assert.deepEqual(preferences.json(), { favoriteDeviceIds: [deviceId] });

    const state = await context.server.inject({ method: 'GET', url: '/api/v1/state', headers: { host: 'localhost:4781' } });
    assert.equal(state.statusCode, 200);
    assert.deepEqual(state.json().favorites, [deviceId]);
    assert.equal(state.json().groups[0].name, 'Office');
    assert.equal(state.json().presets[0].name, 'Red');

    const groupDelete = await context.server.inject({
      method: 'DELETE', url: `/api/v1/groups/${groupId}`, headers: mutationHeaders, payload: {},
    });
    assert.equal(groupDelete.statusCode, 204);
    const presetDelete = await context.server.inject({
      method: 'DELETE', url: `/api/v1/presets/${presetId}`, headers: mutationHeaders, payload: {},
    });
    assert.equal(presetDelete.statusCode, 204);

    const remainingGroup = await context.server.inject({
      method: 'POST', url: '/api/v1/groups', headers: mutationHeaders,
      payload: { name: 'Temporary', deviceIds: [deviceId] },
    });
    assert.equal(remainingGroup.statusCode, 201);
    const deviceDelete = await context.server.inject({
      method: 'DELETE', url: `/api/v1/devices/${deviceId}`, headers: mutationHeaders, payload: {},
    });
    assert.equal(deviceDelete.statusCode, 204);
    assert.equal(context.store.snapshot.groups.length, 0);
    assert.deepEqual(context.store.snapshot.preferences.favoriteDeviceIds, []);
    assert.equal(context.store.snapshot.presets.length, 0);
  } finally {
    await context.close();
  }
});

test('returns typed not-found responses for absent resources and candidates', async () => {
  const context = await createApiContext();
  try {
    const unknownCandidate = await context.server.inject({
      method: 'POST', url: '/api/v1/devices', headers: mutationHeaders,
      payload: { candidateId: 'unknown-candidate', name: 'Lamp' },
    });
    assert.equal(unknownCandidate.statusCode, 404);
    assert.deepEqual(unknownCandidate.json(), { error: { code: 'candidate_not_found', message: 'Discovery candidate not found' } });

    const unknownGroup = await context.server.inject({
      method: 'PATCH', url: '/api/v1/groups/00000000-0000-4000-8000-000000000001', headers: mutationHeaders,
      payload: { name: 'Missing' },
    });
    assert.equal(unknownGroup.statusCode, 404);
    assert.equal(unknownGroup.json().error.code, 'not_found');
  } finally {
    await context.close();
  }
});
