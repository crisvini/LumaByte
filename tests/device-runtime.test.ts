import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { StateStore } from '../src/server/state-store.js';
import { DeviceRuntime, type RuntimeClient, type RuntimeDataPoints } from '../src/server/device-runtime.js';
import { MixedCommandCoordinator } from '../src/server/mixed-command-coordinator.js';
import type { DeviceRegistration } from '../src/server/state-schema.js';
import type { DeviceAlias } from '../src/shared/capabilities.js';
import type { CommandResult, CommandTarget, DeviceCommand, LightingCommand, LightingState } from '../src/shared/contracts.js';
import { encodeColor } from '../src/server/profiles.js';

const network = { localAddress: '192.168.68.72', netmask: '255.255.252.0' };
const registration: DeviceRegistration = {
  publicId: '00000000-0000-4000-8000-000000000001',
  alias: 'bulb-1',
  name: 'Desk lamp',
  identity: {
    deviceId: 'synthetic-device-id',
    lanProductKey: 'synthetic-lan-product',
    host: '192.168.68.80',
    version: '3.5',
  },
};

class FakeClient implements RuntimeClient {
  connected = true;
  closed = false;
  private listeners = new Set<(points: RuntimeDataPoints) => void>();
  readonly dataPoints: Record<string, unknown> = {};
  readonly writes: Record<string, unknown>[] = [];
  readonly operations: string[] = [];
  readonly writeStartedAt: number[] = [];
  readBehavior?: () => RuntimeDataPoints | Promise<RuntimeDataPoints>;
  writeBehavior?: (points: RuntimeDataPoints) => Promise<void>;

  onDataPoints(listener: (points: RuntimeDataPoints) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(points: RuntimeDataPoints): void {
    Object.assign(this.dataPoints, points);
    for (const listener of this.listeners) listener(points);
  }

  captureListener(): (points: RuntimeDataPoints) => void {
    const listener = this.listeners.values().next().value as ((points: RuntimeDataPoints) => void) | undefined;
    assert.ok(listener);
    return listener;
  }

  async readDataPoints(): Promise<RuntimeDataPoints> {
    this.operations.push('read');
    return this.readBehavior ? await this.readBehavior() : { ...this.dataPoints } as RuntimeDataPoints;
  }

  async writeDataPoints(points: RuntimeDataPoints): Promise<void> {
    this.operations.push('write');
    this.writeStartedAt.push(Date.now());
    this.writes.push({ ...points });
    if (this.writeBehavior) return this.writeBehavior(points);
    this.emit(points);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.connected = false;
  }
}

async function createContext(options: {
  readonly credentialReader?: { read(alias: DeviceAlias): Promise<Buffer> };
  readonly scan?: ConstructorParameters<typeof DeviceRuntime>[0]['scan'];
  readonly initialReadPoints?: RuntimeDataPoints;
  readonly commandIntervalMs?: number;
  readonly commandConfirmationTimeoutMs?: number;
  readonly maximumOutstandingCommands?: number;
  readonly onCommandResult?: ConstructorParameters<typeof DeviceRuntime>[0]['onCommandResult'];
} = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'lumabyte-runtime-'));
  const store = await StateStore.open({
    directory,
    server: { mode: 'production', host: '127.0.0.1', port: 4780 },
  });
  await store.update(snapshot => ({ ...snapshot, network, registrations: [registration] }));
  const clients: FakeClient[] = [];
  const clientHosts: string[] = [];
  const credentialReader = options.credentialReader ?? { async read() { return Buffer.from('1234567890abcdef'); } };
  const runtimeOptions = {
    store,
    credentialReader,
    isAuthorizedNetworkActive: () => true,
    scan: options.scan ?? (async () => ({ accepted: new Map(), mismatches: new Map(), unverified: new Map() })),
    clientFactory: clientOptions => {
      const client = new FakeClient();
      if (options.initialReadPoints) client.readBehavior = async () => ({ ...options.initialReadPoints });
      clients.push(client);
      clientHosts.push(clientOptions.host);
      return clients.at(-1)!;
    },
    monitorIntervalMs: 10,
    scanIntervalMs: 60_000,
    ...(options.commandIntervalMs !== undefined && { commandIntervalMs: options.commandIntervalMs }),
    ...(options.commandConfirmationTimeoutMs !== undefined && { commandConfirmationTimeoutMs: options.commandConfirmationTimeoutMs }),
    ...(options.maximumOutstandingCommands !== undefined && { maximumOutstandingCommands: options.maximumOutstandingCommands }),
    ...(options.onCommandResult !== undefined && { onCommandResult: options.onCommandResult }),
  } as ConstructorParameters<typeof DeviceRuntime>[0];
  const runtime = new DeviceRuntime(runtimeOptions);
  return {
    directory,
    store,
    runtime,
    clients,
    clientHosts,
    async close() {
      await runtime.close();
      await store.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

interface CommandApi {
  submitCommand(commandId: string, deviceId: string, action: LightingCommand): CommandResult | undefined;
  submitCollectiveCommand?(commandId: string, target: CommandTarget, deviceId: string, action: DeviceCommand): CommandResult | undefined;
  commandResults(): readonly CommandResult[];
}

function commandApi(runtime: DeviceRuntime): CommandApi {
  const api = runtime as unknown as Partial<CommandApi>;
  assert.equal(typeof api.submitCommand, 'function');
  assert.equal(typeof api.commandResults, 'function');
  return api as CommandApi;
}

function collectiveCommandApi(runtime: DeviceRuntime): CommandApi & Required<Pick<CommandApi, 'submitCollectiveCommand'>> {
  const api = commandApi(runtime);
  assert.equal(typeof api.submitCollectiveCommand, 'function');
  return api as CommandApi & Required<Pick<CommandApi, 'submitCollectiveCommand'>>;
}

async function addSecondLamp(context: Awaited<ReturnType<typeof createContext>>): Promise<DeviceRegistration> {
  const second: DeviceRegistration = {
    publicId: '00000000-0000-4000-8000-000000000002',
    alias: 'bulb-2',
    name: 'Floor lamp',
    identity: {
      deviceId: 'synthetic-second-device',
      lanProductKey: 'synthetic-second-product',
      host: '192.168.68.81',
      version: '3.3',
    },
  };
  const registrations = [...context.store.snapshot.registrations, second];
  await context.store.update(snapshot => ({ ...snapshot, registrations }));
  await context.runtime.sync(registrations);
  return second;
}

async function waitForCommand(runtime: DeviceRuntime, commandId: string, status: CommandResult['status']): Promise<CommandResult> {
  const api = commandApi(runtime);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = api.commandResults().find(item => item.commandId === commandId);
    if (result?.status === status) return result;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`Command did not reach ${status}`);
}

test('uses one client per registered device and applies reports to normalized state', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    assert.equal(context.clients.length, 1);
    context.clients[0].emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    const device = context.runtime.listDevices([registration])[0];
    assert.equal(device.availability, 'online');
    assert.deepEqual(device.state, { power: true, mode: 'white', brightness: 400, temperature: 650 });
    assert.equal(typeof context.clients[0]?.writeDataPoints, 'function');
    await context.runtime.sync([registration]);
    assert.equal(context.clients.length, 1);
  } finally {
    await context.close();
  }
});

test('reads lamp state on startup and reconnection without sending writes', async () => {
  const startupPoints: RuntimeDataPoints = { '20': true, '21': 'white', '22': 400, '23': 650 };
  const reconnectedPoints: RuntimeDataPoints = {
    '20': true,
    '21': 'colour',
    '24': encodeColor({ hue: 0, saturation: 1000, value: 1000 }),
  };
  const context = await createContext({ initialReadPoints: startupPoints });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    for (let attempt = 0; attempt < 100 && context.runtime.listDevices([registration])[0]?.state === null; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.deepEqual(context.runtime.listDevices([registration])[0]?.state, {
      power: true, mode: 'white', brightness: 400, temperature: 650,
    });

    client.connected = false;
    for (let attempt = 0; attempt < 100 && context.runtime.listDevices([registration])[0]?.availability !== 'offline'; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(context.runtime.listDevices([registration])[0]?.availability, 'offline');

    client.readBehavior = async () => ({ ...reconnectedPoints });
    client.connected = true;
    for (let attempt = 0; attempt < 100 && context.runtime.listDevices([registration])[0]?.state?.mode !== 'colour'; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.deepEqual(context.runtime.listDevices([registration])[0]?.state, {
      power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 1000,
    });
    assert.equal(client.operations.filter(operation => operation === 'read').length, 2);
    assert.deepEqual(client.writes, []);
  } finally {
    await context.close();
  }
});

test('runs a collective request in parallel and stores one result with independent member confirmations', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const second = await addSecondLamp(context);
    context.clients[0]!.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    context.clients[1]!.emit({ '20': true, '21': 'white', '22': 500, '23': 300 });
    const api = collectiveCommandApi(context.runtime);
    const target: CommandTarget = { type: 'all' };
    const first = api.submitCollectiveCommand('collective-parallel', target, registration.publicId, { type: 'power', value: false });
    const secondResult = api.submitCollectiveCommand('collective-parallel', target, second.publicId, { type: 'power', value: false });
    assert.ok(first);
    assert.ok(secondResult);

    const result = await waitForCommand(context.runtime, 'collective-parallel', 'confirmed');
    assert.equal(context.clients.length, 2);
    assert.deepEqual(result.target, target);
    assert.deepEqual(result.results, [
      { deviceId: registration.publicId, status: 'confirmed' },
      { deviceId: second.publicId, status: 'confirmed' },
    ]);
    assert.deepEqual(context.clients[0]!.writes, [{ '20': false }]);
    assert.deepEqual(context.clients[1]!.writes, [{ '20': false }]);
    assert.ok(Math.abs(context.clients[0]!.writeStartedAt[0]! - context.clients[1]!.writeStartedAt[0]!) < 100);
  } finally {
    await context.close();
  }
});

test('applies complete white and RGB states through one existing queue command', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 600, '23': 700 });
    const api = collectiveCommandApi(context.runtime);
    const target: CommandTarget = { type: 'device', deviceId: registration.publicId };
    const whiteState: LightingState = { power: false, mode: 'white', brightness: 320, temperature: 120 };
    api.submitCollectiveCommand('white-state-preset', target, registration.publicId, { type: 'apply-state', state: whiteState });
    await waitForCommand(context.runtime, 'white-state-preset', 'confirmed');
    assert.deepEqual(client.writes[0], { '20': false, '21': 'white', '22': 320, '23': 120 });

    const colorState: LightingState = {
      power: true,
      mode: 'colour',
      color: { red: 255, green: 0, blue: 0 },
      brightness: 430,
    };
    api.submitCollectiveCommand('color-state-favorite', target, registration.publicId, { type: 'apply-state', state: colorState });
    await waitForCommand(context.runtime, 'color-state-favorite', 'confirmed');
    assert.deepEqual(client.writes[1], { '20': true, '21': 'colour', '24': encodeColor({ hue: 0, saturation: 1000, value: 430 }) });
    assert.deepEqual(context.runtime.listDevices([registration])[0]?.state, {
      power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 430,
    });

    const unsupportedState: LightingState = { power: true, mode: 'white', brightness: 5, temperature: 120 };
    const unsupported = api.submitCollectiveCommand('unsupported-state', target, registration.publicId, {
      type: 'apply-state', state: unsupportedState,
    });
    assert.equal(unsupported?.status, 'unsupported');
    assert.equal(client.writes.length, 2);
  } finally {
    await context.close();
  }
});

test('keeps available members moving when another collective member is offline or unsupported', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const second = await addSecondLamp(context);
    context.clients[0]!.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    context.clients[1]!.connected = false;
    const api = collectiveCommandApi(context.runtime);
    const target: CommandTarget = { type: 'all' };

    api.submitCollectiveCommand('collective-offline', target, registration.publicId, { type: 'power', value: false });
    api.submitCollectiveCommand('collective-offline', target, second.publicId, { type: 'power', value: false });
    const offline = await waitForCommand(context.runtime, 'collective-offline', 'partial');
    assert.deepEqual(offline.results, [
      { deviceId: registration.publicId, status: 'confirmed' },
      { deviceId: second.publicId, status: 'unavailable' },
    ]);
    assert.deepEqual(context.clients[0]!.writes, [{ '20': false }]);

    context.clients[1]!.connected = true;
    context.runtime.listDevices([registration, second]);
    api.submitCollectiveCommand('collective-unsupported', target, registration.publicId, { type: 'brightness', percent: 55 });
    api.submitCollectiveCommand('collective-unsupported', target, second.publicId, { type: 'brightness', percent: 55 });
    const unsupported = await waitForCommand(context.runtime, 'collective-unsupported', 'partial');
    assert.deepEqual(unsupported.results, [
      { deviceId: registration.publicId, status: 'confirmed' },
      { deviceId: second.publicId, status: 'unsupported' },
    ]);
    assert.deepEqual(context.clients[0]!.writes[1], { '22': 550 });
    assert.deepEqual(context.clients[1]!.writes, []);
  } finally {
    await context.close();
  }
});

test('keeps individual and collective commands ordered on the same lamp while other lamps proceed', async () => {
  const context = await createContext({ commandIntervalMs: 0 });
  let releaseFirstWrite!: () => void;
  const firstWriteBlocked = new Promise<void>(resolve => { releaseFirstWrite = resolve; });
  try {
    await context.runtime.start();
    const second = await addSecondLamp(context);
    const firstClient = context.clients[0]!;
    firstClient.writeBehavior = async points => {
      if (points['20'] === false) await firstWriteBlocked;
      firstClient.emit(points);
    };
    const api = collectiveCommandApi(context.runtime);
    api.submitCommand('individual-first', registration.publicId, { type: 'power', value: false });
    const target: CommandTarget = { type: 'selection', deviceIds: [registration.publicId, second.publicId] };
    api.submitCollectiveCommand('collective-second', target, registration.publicId, { type: 'power', value: true });
    api.submitCollectiveCommand('collective-second', target, second.publicId, { type: 'power', value: true });

    for (let attempt = 0; attempt < 100 && context.clients[1]!.writes.length === 0; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.deepEqual(firstClient.writes, [{ '20': false }]);
    assert.deepEqual(context.clients[1]!.writes, [{ '20': true }]);

    releaseFirstWrite();
    await waitForCommand(context.runtime, 'collective-second', 'confirmed');
    assert.deepEqual(firstClient.writes, [{ '20': false }, { '20': true }]);
  } finally {
    releaseFirstWrite();
    await context.close();
  }
});

test('records a full member queue as failed without losing another member accepted by the same command', async () => {
  const context = await createContext({ commandIntervalMs: 0, maximumOutstandingCommands: 1 });
  let releaseFirstWrite!: () => void;
  const firstWriteBlocked = new Promise<void>(resolve => { releaseFirstWrite = resolve; });
  try {
    await context.runtime.start();
    const second = await addSecondLamp(context);
    const firstClient = context.clients[0]!;
    firstClient.writeBehavior = async points => {
      await firstWriteBlocked;
      firstClient.emit(points);
    };
    const api = collectiveCommandApi(context.runtime);
    api.submitCommand('holds-first-queue', registration.publicId, { type: 'power', value: false });
    api.submitCollectiveCommand('collective-queue-capacity', {
      type: 'selection', deviceIds: [registration.publicId, second.publicId],
    }, registration.publicId, { type: 'power', value: true });
    api.submitCollectiveCommand('collective-queue-capacity', {
      type: 'selection', deviceIds: [registration.publicId, second.publicId],
    }, second.publicId, { type: 'power', value: true });

    const result = await waitForCommand(context.runtime, 'collective-queue-capacity', 'partial');
    assert.deepEqual(result.results, [
      { deviceId: registration.publicId, status: 'failed' },
      { deviceId: second.publicId, status: 'confirmed' },
    ]);
    assert.deepEqual(context.clients[1]!.writes, [{ '20': true }]);
  } finally {
    releaseFirstWrite();
    await context.close();
  }
});

test('retains every in-flight collective result when the bounded history is full', async () => {
  const context = await createContext();
  let releaseWrite!: () => void;
  const writeBlocked = new Promise<void>(resolve => { releaseWrite = resolve; });
  try {
    await context.runtime.start();
    const second = await addSecondLamp(context);
    const firstClient = context.clients[0]!;
    firstClient.writeBehavior = async points => {
      await writeBlocked;
      firstClient.emit(points);
    };
    context.clients[1]!.connected = false;
    const api = collectiveCommandApi(context.runtime);
    const target: CommandTarget = { type: 'all' };

    for (let index = 0; index < 100; index += 1) {
      const commandId = `collective-active-${index}`;
      api.submitCollectiveCommand(commandId, target, registration.publicId, { type: 'power', value: index % 2 === 0 });
      api.submitCollectiveCommand(commandId, target, second.publicId, { type: 'power', value: index % 2 === 0 });
    }

    const retained = api.commandResults();
    assert.equal(retained.length, 100);
    assert.ok(retained.every(result => result.status === 'pending'));
    const rejected = api.submitCollectiveCommand('collective-history-full', target, registration.publicId, { type: 'power', value: false });
    assert.equal(rejected, undefined);
    assert.equal(api.commandResults().length, 100);
    assert.ok(api.commandResults().some(result => result.commandId === 'collective-active-0'));
  } finally {
    releaseWrite();
    await context.close();
  }
});

test('merges partial white reports and ignores malformed changes without losing known state', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    client.emit({ '22': 520 });
    assert.deepEqual(context.runtime.listDevices([registration])[0]?.state, {
      power: true, mode: 'white', brightness: 520, temperature: 650,
    });

    client.emit({ '22': 1001 });
    assert.deepEqual(context.runtime.listDevices([registration])[0]?.state, {
      power: true, mode: 'white', brightness: 520, temperature: 650,
    });
  } finally {
    await context.close();
  }
});

test('merges partial color and power reports while keeping color brightness independent', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'colour', '24': '001e03e801f4' });
    client.emit({ '20': false });
    assert.deepEqual(context.runtime.listDevices([registration])[0]?.state, {
      power: false, mode: 'colour', color: { red: 255, green: 128, blue: 0 }, brightness: 500,
    });
  } finally {
    await context.close();
  }
});

test('ignores events from a replaced connection and advances runtime revision only for public state changes', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const revision = () => (context.runtime as unknown as { stateRevision: number }).stateRevision;
    const firstClient = context.clients[0]!;
    const oldConnectionEvent = firstClient.captureListener();
    firstClient.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    const afterKnownState = revision();
    assert.ok(afterKnownState > 0);

    const beforeDuplicateReport = context.runtime.listDevices([registration])[0]!;
    firstClient.emit({ '22': 400, '25': 'ignored' });
    const afterDuplicateReport = context.runtime.listDevices([registration])[0]!;
    assert.deepEqual(afterDuplicateReport.state, beforeDuplicateReport.state);
    assert.equal(revision(), afterKnownState + Number(afterDuplicateReport.lastSeenAt !== beforeDuplicateReport.lastSeenAt));

    const beforeBrightnessChange = context.runtime.listDevices([registration])[0]!;
    const beforeBrightnessRevision = revision();
    firstClient.emit({ '22': 500 });
    const afterBrightnessChange = context.runtime.listDevices([registration])[0]!;
    assert.equal(revision(), beforeBrightnessRevision +
      Number(JSON.stringify(afterBrightnessChange.state) !== JSON.stringify(beforeBrightnessChange.state)) +
      Number(afterBrightnessChange.lastSeenAt !== beforeBrightnessChange.lastSeenAt));

    const moved = { ...registration, identity: { ...registration.identity, host: '192.168.68.81' } };
    await context.runtime.sync([moved]);
    context.clients[1]!.emit({ '20': true, '21': 'white', '22': 300, '23': 250 });
    const currentState = context.runtime.listDevices([moved])[0]?.state;
    const currentRevision = revision();
    oldConnectionEvent({ '20': false, '21': 'white', '22': 900, '23': 900 });
    assert.deepEqual(context.runtime.listDevices([moved])[0]?.state, currentState);
    assert.equal(revision(), currentRevision);
  } finally {
    await context.close();
  }
});

test('executes supported actions only on DPs 20–24 and restores confirmed mode settings on explicit mode changes', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650, '24': encodeColor({ hue: 30, saturation: 1000, value: 370 }) });
    const api = commandApi(context.runtime);
    const issue = async (id: string, action: LightingCommand): Promise<CommandResult> => {
      const initial = api.submitCommand(id, registration.publicId, action);
      assert.ok(initial);
      assert.equal(initial.commandId, id);
      assert.equal(initial.status, 'requested');
      assert.deepEqual(initial.results[0], { deviceId: registration.publicId, status: 'requested' });
      return waitForCommand(context.runtime, id, 'confirmed');
    };

    await issue('power-command', { type: 'power', value: false });
    await issue('color-command', { type: 'color', color: { red: 0, green: 255, blue: 0 } });
    await issue('brightness-command', { type: 'brightness', percent: 37 });
    await issue('temperature-command', { type: 'temperature', value: 1000 });
    await issue('color-mode-command', { type: 'mode', value: 'colour' });
    await issue('white-mode-command', { type: 'mode', value: 'white' });

    assert.deepEqual(client.writes, [
      { '20': false },
      { '21': 'colour', '24': encodeColor({ hue: 120, saturation: 1000, value: 370 }) },
      { '24': encodeColor({ hue: 120, saturation: 1000, value: 370 }) },
      { '21': 'white', '23': 1000 },
      { '21': 'colour', '24': encodeColor({ hue: 120, saturation: 1000, value: 370 }) },
      { '21': 'white', '22': 400, '23': 1000 },
    ]);
    assert.ok(client.writes.every(write => Object.keys(write).every(dp => ['20', '21', '22', '23', '24'].includes(dp))));
    assert.equal(api.commandResults().length, 6);
  } finally {
    await context.close();
  }
});

test('coalesces unsent color and brightness updates and sends at least 150 ms apart', async () => {
  const context = await createContext({ commandIntervalMs: 150 });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'colour', '24': encodeColor({ hue: 0, saturation: 1000, value: 500 }) });
    const api = commandApi(context.runtime);
    api.submitCommand('color-first', registration.publicId, { type: 'color', color: { red: 0, green: 255, blue: 0 } });
    api.submitCommand('color-obsolete', registration.publicId, { type: 'color', color: { red: 0, green: 0, blue: 255 } });
    api.submitCommand('color-final', registration.publicId, { type: 'color', color: { red: 255, green: 128, blue: 0 } });
    api.submitCommand('brightness-obsolete', registration.publicId, { type: 'brightness', percent: 30 });
    api.submitCommand('brightness-final', registration.publicId, { type: 'brightness', percent: 77 });

    assert.equal((await waitForCommand(context.runtime, 'color-obsolete', 'superseded')).status, 'superseded');
    assert.equal((await waitForCommand(context.runtime, 'color-final', 'confirmed')).status, 'confirmed');
    assert.equal((await waitForCommand(context.runtime, 'brightness-obsolete', 'superseded')).status, 'superseded');
    await waitForCommand(context.runtime, 'brightness-final', 'confirmed');

    assert.equal(client.writes.length, 3);
    assert.deepEqual(client.writes[2], { '24': encodeColor({ hue: 30, saturation: 1000, value: 770 }) });
    assert.ok(client.writeStartedAt.slice(1).every((time, index) => time - client.writeStartedAt[index]! >= 148));
  } finally {
    await context.close();
  }
});

test('keeps mixed and lamp-only color coalescing in the existing ordered runtime queue', async () => {
  let coordinator: MixedCommandCoordinator | undefined;
  const context = await createContext({
    commandIntervalMs: 1,
    onCommandResult: result => coordinator?.observeLampResult(result),
  });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'colour', '24': encodeColor({ hue: 0, saturation: 1000, value: 500 }) });
    coordinator = new MixedCommandCoordinator({ devices: context.runtime });
    const api = commandApi(context.runtime);
    let releaseFirst!: () => void;
    const firstWrite = new Promise<void>(resolve => { releaseFirst = resolve; });
    client.writeBehavior = async points => { await firstWrite; client.emit(points); };

    api.submitCommand('legacy-first', registration.publicId, { type: 'color', color: { red: 0, green: 255, blue: 0 } });
    assert.equal(client.writes.length, 1);
    api.submitCommand('legacy-pending', registration.publicId, { type: 'color', color: { red: 0, green: 0, blue: 255 } });
    const mixed = coordinator.submit('mixed-second', { type: 'group', groupId: '00000000-0000-4000-8000-000000000002' }, {
      type: 'color', color: { red: 254, green: 0, blue: 0 },
    }, [{ type: 'lamp', id: registration.publicId }, { type: 'keyboard', id: '00000000-0000-4000-8000-000000000003' }]);
    assert.equal(api.commandResults().find(item => item.commandId === 'legacy-pending')?.status, 'superseded');
    assert.equal(mixed?.members[0]?.status, 'requested');
    releaseFirst();
    await waitForCommand(context.runtime, 'mixed-second', 'confirmed');
    assert.equal(context.clients[0]?.writes.length, 2);
    assert.equal(coordinator.operationResults()[0]?.members[0]?.status, 'confirmed');
    assert.equal(coordinator.operationResults()[0]?.members[1]?.status, 'unavailable');
  } finally {
    await context.close();
  }

  coordinator = undefined;
  const secondContext = await createContext({
    commandIntervalMs: 1,
    onCommandResult: result => coordinator?.observeLampResult(result),
  });
  try {
    await secondContext.runtime.start();
    const client = secondContext.clients[0]!;
    client.emit({ '20': true, '21': 'colour', '24': encodeColor({ hue: 0, saturation: 1000, value: 500 }) });
    coordinator = new MixedCommandCoordinator({ devices: secondContext.runtime });
    const api = commandApi(secondContext.runtime);
    let releaseFirst!: () => void;
    const firstWrite = new Promise<void>(resolve => { releaseFirst = resolve; });
    client.writeBehavior = async points => { await firstWrite; client.emit(points); };
    api.submitCommand('legacy-active-two', registration.publicId, { type: 'color', color: { red: 0, green: 255, blue: 0 } });
    assert.equal(client.writes.length, 1);
    coordinator.submit('mixed-first', { type: 'group', groupId: '00000000-0000-4000-8000-000000000002' }, {
      type: 'color', color: { red: 254, green: 0, blue: 0 },
    }, [{ type: 'lamp', id: registration.publicId }, { type: 'keyboard', id: '00000000-0000-4000-8000-000000000003' }]);
    api.submitCommand('legacy-second-two', registration.publicId, { type: 'color', color: { red: 0, green: 0, blue: 255 } });
    assert.equal(coordinator.operationResults()[0]?.members[0]?.status, 'superseded');
    releaseFirst();
    await waitForCommand(secondContext.runtime, 'legacy-second-two', 'confirmed');
    assert.equal(client.writes.length, 2);
    assert.equal(coordinator.operationResults()[0]?.members[0]?.status, 'superseded');
  } finally {
    await secondContext.close();
  }
});

test('isolates observer mutation and exceptions while publishing detached results', async () => {
  const observed: Readonly<CommandResult>[] = [];
  const context = await createContext({
    onCommandResult: result => {
      observed.push(result);
      if (result.status === 'confirmed') {
        try {
          (result.results[0] as { status: string }).status = 'failed';
        } catch {
          // The detached notification is frozen as an extra guard.
        }
        throw new Error('observer exception');
      }
    },
  });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    const api = commandApi(context.runtime);
    api.submitCommand('observer-isolated', registration.publicId, { type: 'power', value: false });
    const confirmed = await waitForCommand(context.runtime, 'observer-isolated', 'confirmed');
    assert.equal(confirmed.results[0]?.status, 'confirmed');
    const notifications = observed.filter(result => result.commandId === 'observer-isolated');
    assert.ok(notifications.length >= 2);
    assert.notEqual(notifications.at(-1), confirmed);
    assert.equal(Object.isFrozen(notifications.at(-1)), true);
    assert.equal(Object.isFrozen(notifications.at(-1)?.results), true);
  } finally {
    await context.close();
  }
});

test('publishes terminal results before the bounded runtime history evicts them', async () => {
  let coordinator: MixedCommandCoordinator | undefined;
  const terminalNotifications: Readonly<CommandResult>[] = [];
  const context = await createContext({
    commandIntervalMs: 0,
    onCommandResult: result => {
      if (result.status === 'confirmed' || result.status === 'partial') terminalNotifications.push(result);
      coordinator?.observeLampResult(result);
    },
  });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'colour', '24': encodeColor({ hue: 0, saturation: 1000, value: 500 }) });
    coordinator = new MixedCommandCoordinator({ devices: context.runtime });
    coordinator.submit('evicted-mixed-operation', { type: 'group', groupId: '00000000-0000-4000-8000-000000000002' }, {
      type: 'color', color: { red: 254, green: 0, blue: 0 },
    }, [{ type: 'lamp', id: registration.publicId }, { type: 'keyboard', id: '00000000-0000-4000-8000-000000000003' }]);
    await waitForCommand(context.runtime, 'evicted-mixed-operation', 'confirmed');
    for (let index = 0; index < 100; index += 1) {
      const commandId = `evicting-command-${index}`;
      commandApi(context.runtime).submitCommand(commandId, registration.publicId, { type: 'power', value: index % 2 === 0 });
      await waitForCommand(context.runtime, commandId, 'confirmed');
    }
    assert.equal(commandApi(context.runtime).commandResults().some(item => item.commandId === 'evicted-mixed-operation'), false);
    assert.ok(terminalNotifications.some(item => item.commandId === 'evicted-mixed-operation'));
    assert.equal(coordinator.operationResults()[0]?.members[0]?.status, 'confirmed');
  } finally {
    await context.close();
  }
});

test('serializes each lamp independently while allowing separate clients to write concurrently', async () => {
  const context = await createContext({ commandIntervalMs: 150 });
  try {
    await context.runtime.start();
    const secondRegistration: DeviceRegistration = {
      ...registration,
      publicId: '00000000-0000-4000-8000-000000000002',
      alias: 'bulb-2',
      name: 'Hall lamp',
      identity: { ...registration.identity, deviceId: 'synthetic-device-id-2', host: '192.168.68.81', version: '3.3' },
    };
    const registrations = [registration, secondRegistration];
    const snapshot = await context.store.update(current => ({ ...current, registrations }));
    await context.runtime.sync(snapshot.registrations);
    assert.equal(context.clients.length, 2);

    context.clients[0]!.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    context.clients[1]!.emit({ '20': true, '21': 'colour', '24': encodeColor({ hue: 240, saturation: 1000, value: 600 }) });
    const api = commandApi(context.runtime);
    api.submitCommand('first-lamp-command', registration.publicId, { type: 'power', value: false });
    api.submitCommand('second-lamp-command', secondRegistration.publicId, { type: 'brightness', percent: 75 });
    await waitForCommand(context.runtime, 'first-lamp-command', 'confirmed');
    await waitForCommand(context.runtime, 'second-lamp-command', 'confirmed');

    assert.deepEqual(context.clients[0]!.writes, [{ '20': false }]);
    assert.deepEqual(context.clients[1]!.writes, [{ '24': encodeColor({ hue: 240, saturation: 1000, value: 750 }) }]);
    assert.ok(Math.abs(context.clients[0]!.writeStartedAt[0]! - context.clients[1]!.writeStartedAt[0]!) < 100);
  } finally {
    await context.close();
  }
});

test('reads after a timed-out write before retrying and confirms an already applied value without a duplicate', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    let attempts = 0;
    client.writeBehavior = async points => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error('timeout'), { code: 'REQUEST_TIMED_OUT' });
      client.emit(points);
    };
    const initial = commandApi(context.runtime).submitCommand('timeout-command', registration.publicId, { type: 'power', value: false });
    assert.ok(initial);
    assert.equal(initial.status, 'requested');
    await waitForCommand(context.runtime, 'timeout-command', 'confirmed');
    assert.deepEqual(client.operations.slice(-4), ['write', 'read', 'write', 'read']);
    assert.equal(client.writes.length, 2);
  } finally {
    await context.close();
  }

  const alreadyApplied = await createContext();
  try {
    await alreadyApplied.runtime.start();
    const client = alreadyApplied.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    client.writeBehavior = async points => {
      client.emit(points);
      throw Object.assign(new Error('timeout'), { code: 'REQUEST_TIMED_OUT' });
    };
    commandApi(alreadyApplied.runtime).submitCommand('already-applied-timeout', registration.publicId, { type: 'power', value: false });
    await waitForCommand(alreadyApplied.runtime, 'already-applied-timeout', 'confirmed');
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(client.writes.length, 1);
    assert.deepEqual(client.operations.slice(-2), ['write', 'read']);
  } finally {
    await alreadyApplied.close();
  }
});

test('does not treat ACK as confirmation and recognizes a matching external device report', async () => {
  const context = await createContext({ commandConfirmationTimeoutMs: 500 });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    client.writeBehavior = async () => undefined;
    const initial = commandApi(context.runtime).submitCommand('pending-command', registration.publicId, { type: 'power', value: false });
    assert.ok(initial);
    assert.equal(initial.status, 'requested');
    await waitForCommand(context.runtime, 'pending-command', 'pending');
    assert.equal(context.runtime.listDevices([registration])[0]?.state?.power, true);

    client.emit({ '20': false });
    assert.equal((await waitForCommand(context.runtime, 'pending-command', 'confirmed')).status, 'confirmed');
    assert.equal(context.runtime.listDevices([registration])[0]?.state?.power, false);
  } finally {
    await context.close();
  }
});

test('does not confirm from a cached Data Point omitted by a partial event', async () => {
  const context = await createContext({ commandConfirmationTimeoutMs: 1_000, commandIntervalMs: 0 });
  let releaseWrite: (() => void) | undefined;
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 500, '23': 650 });
    client.writeBehavior = () => new Promise<void>(resolve => { releaseWrite = resolve; });

    commandApi(context.runtime).submitCommand('same-value-brightness', registration.publicId, { type: 'brightness', percent: 50 });
    await waitForCommand(context.runtime, 'same-value-brightness', 'pending');
    client.emit({ '20': false });
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(commandApi(context.runtime).commandResults().find(item => item.commandId === 'same-value-brightness')?.status, 'pending');

    client.emit({ '22': 500 });
    assert.equal((await waitForCommand(context.runtime, 'same-value-brightness', 'confirmed')).status, 'confirmed');
    releaseWrite?.();
  } finally {
    releaseWrite?.();
    await context.close();
  }
});

test('keeps event confirmation when the write promise later rejects', async () => {
  const context = await createContext({ commandIntervalMs: 0 });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    client.writeBehavior = async points => {
      client.emit(points);
      throw new Error('late transport error');
    };

    commandApi(context.runtime).submitCommand('event-before-write-error', registration.publicId, { type: 'power', value: false });
    assert.equal((await waitForCommand(context.runtime, 'event-before-write-error', 'confirmed')).status, 'confirmed');
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(commandApi(context.runtime).commandResults().find(item => item.commandId === 'event-before-write-error')?.status, 'confirmed');
  } finally {
    await context.close();
  }
});

test('waits for a pending mode change before dispatching dependent brightness', async () => {
  const context = await createContext({ commandIntervalMs: 0, commandConfirmationTimeoutMs: 1_000 });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    const originalColor = encodeColor({ hue: 120, saturation: 1000, value: 370 });
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650, '24': originalColor });
    let firstWrite = true;
    client.writeBehavior = async points => {
      if (firstWrite) { firstWrite = false; return; }
      client.emit(points);
    };
    const api = commandApi(context.runtime);
    api.submitCommand('delayed-mode', registration.publicId, { type: 'mode', value: 'colour' });
    api.submitCommand('dependent-brightness', registration.publicId, { type: 'brightness', percent: 75 });

    await waitForCommand(context.runtime, 'delayed-mode', 'pending');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(client.writes.length, 1);
    client.emit({ '21': 'colour', '24': originalColor });
    await waitForCommand(context.runtime, 'delayed-mode', 'confirmed');
    await waitForCommand(context.runtime, 'dependent-brightness', 'confirmed');
    assert.deepEqual(client.writes, [
      { '21': 'colour', '24': originalColor },
      { '24': encodeColor({ hue: 120, saturation: 1000, value: 750 }) },
    ]);
  } finally {
    await context.close();
  }
});

test('returns unavailable immediately and does not replay a command after reconnect', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.connected = false;
    await new Promise(resolve => setTimeout(resolve, 25));
    const result = commandApi(context.runtime).submitCommand('offline-command', registration.publicId, { type: 'power', value: false });
    assert.ok(result);
    assert.equal(result.status, 'unavailable');
    assert.equal(result.results[0]?.status, 'unavailable');

    client.connected = true;
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(client.writes.length, 0);
    assert.equal(commandApi(context.runtime).commandResults().find(item => item.commandId === 'offline-command')?.status, 'unavailable');
  } finally {
    await context.close();
  }
});

test('advances the public state revision when a command result is added without changing lamp state', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    const before = context.runtime.stateRevision;
    client.connected = false;
    const result = commandApi(context.runtime).submitCommand('unavailable-revision', registration.publicId, { type: 'power', value: false });
    assert.ok(result);
    assert.equal(result.status, 'unavailable');
    assert.equal(context.runtime.stateRevision, before + 1);
  } finally {
    await context.close();
  }
});

test('keeps the public command result history bounded', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.connected = false;
    await new Promise(resolve => setTimeout(resolve, 25));
    const api = commandApi(context.runtime);
    for (let index = 0; index < 105; index += 1) {
      const result = api.submitCommand(`offline-${index}`, registration.publicId, { type: 'power', value: false });
      assert.equal(result?.status, 'unavailable');
    }
    const results = api.commandResults();
    assert.equal(results.length, 100);
    assert.equal(results[0]?.commandId, 'offline-5');
    assert.equal(results.at(-1)?.commandId, 'offline-104');
  } finally {
    await context.close();
  }
});

test('rejects new commands when all bounded result slots are occupied by outstanding work', async () => {
  const context = await createContext({ commandIntervalMs: 0 });
  let releaseWrite: (() => void) | undefined;
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    client.writeBehavior = async () => await new Promise<void>(resolve => { releaseWrite = resolve; });
    const api = commandApi(context.runtime);
    for (let index = 0; index < 100; index += 1) {
      assert.ok(api.submitCommand(`outstanding-${index}`, registration.publicId, { type: 'power', value: false }));
    }
    assert.equal(api.commandResults().length, 100);
    assert.equal(api.submitCommand('over-capacity', registration.publicId, { type: 'power', value: true }), undefined);
    assert.equal(api.commandResults().length, 100);
  } finally {
    await context.close();
    releaseWrite?.();
  }
});

test('advances the public state revision when only last-seen changes', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '21': 'white', '22': 400 });
    const before = context.runtime.stateRevision;
    await new Promise(resolve => setTimeout(resolve, 2));
    client.emit({ '22': 400 });
    assert.equal(context.runtime.stateRevision, before + 1);
  } finally {
    await context.close();
  }
});

test('reports unsupported and failed operations without exposing driver details', async () => {
  const context = await createContext({ commandIntervalMs: 0 });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'scene', '22': 400, '23': 650 });
    const api = commandApi(context.runtime);
    const unsupported = api.submitCommand('unsupported-command', registration.publicId, { type: 'brightness', percent: 50 });
    assert.ok(unsupported);
    assert.equal(unsupported.status, 'requested');
    assert.equal((await waitForCommand(context.runtime, 'unsupported-command', 'unsupported')).status, 'unsupported');
    assert.equal(client.writes.length, 0);

    client.emit({ '21': 'white', '22': 400, '23': 650 });
    client.writeBehavior = async () => { throw new Error('private driver detail'); };
    api.submitCommand('failed-command', registration.publicId, { type: 'power', value: false });
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(api.commandResults().find(item => item.commandId === 'failed-command')?.status, 'failed');
    assert.doesNotMatch(JSON.stringify(api.commandResults()), /private driver detail/i);
  } finally {
    await context.close();
  }

  const expired = await createContext({ commandConfirmationTimeoutMs: 40 });
  try {
    await expired.runtime.start();
    const client = expired.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    client.writeBehavior = async () => undefined;
    commandApi(expired.runtime).submitCommand('unconfirmed-command', registration.publicId, { type: 'power', value: false });
    assert.equal((await waitForCommand(expired.runtime, 'unconfirmed-command', 'failed')).status, 'failed');
    assert.equal(expired.runtime.listDevices([registration])[0]?.state?.power, true);
  } finally {
    await expired.close();
  }
});

test('starts the physical-confirmation timeout after the write and first read complete', async () => {
  const context = await createContext({ commandIntervalMs: 0, commandConfirmationTimeoutMs: 30 });
  try {
    await context.runtime.start();
    const client = context.clients[0]!;
    client.emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    let releaseWrite!: () => void;
    let markWriteStarted!: () => void;
    const writeStarted = new Promise<void>(resolve => { markWriteStarted = resolve; });
    const writeGate = new Promise<void>(resolve => { releaseWrite = resolve; });
    client.writeBehavior = async points => {
      markWriteStarted();
      await writeGate;
      client.emit(points);
    };
    commandApi(context.runtime).submitCommand('slow-ack-command', registration.publicId, { type: 'power', value: false });
    await writeStarted;
    await new Promise(resolve => setTimeout(resolve, 80));
    const pending = commandApi(context.runtime).commandResults().find(item => item.commandId === 'slow-ack-command')?.status;
    releaseWrite();
    assert.equal(pending, 'pending');
    await waitForCommand(context.runtime, 'slow-ack-command', 'confirmed');
  } finally {
    await context.close();
  }
});

test('tracks disconnects and reports credential failures without logging device identity', async () => {
  const disconnected = await createContext();
  try {
    await disconnected.runtime.start();
    disconnected.clients[0].connected = false;
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(disconnected.runtime.listDevices([registration])[0].availability, 'offline');
    disconnected.clients[0].connected = true;
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(disconnected.runtime.listDevices([registration])[0].availability, 'online');
  } finally {
    await disconnected.close();
  }

  const unavailable = await createContext({ credentialReader: { async read() { throw new Error('Credential unavailable'); } } });
  try {
    await unavailable.runtime.start();
    assert.equal(unavailable.runtime.listDevices([registration])[0].availability, 'offline');
    assert.deepEqual(unavailable.runtime.diagnostics(), [{ alias: 'bulb-1', status: 'credentials_unavailable' }]);
  } finally {
    await unavailable.close();
  }
});

test('updates a changed host after authorized discovery while retaining the public device ID', async () => {
  const moved = {
    deviceId: 'synthetic-device-id',
    host: '192.168.69.21',
    productKey: 'synthetic-lan-product',
    version: '3.5' as const,
  };
  const context = await createContext({
    scan: async () => ({ accepted: new Map([['bulb-1', moved]]), mismatches: new Map(), unverified: new Map() }),
  });
  try {
    await context.runtime.start();
    const candidates = await context.runtime.discover();
    assert.equal(candidates.length, 1);
    assert.doesNotMatch(JSON.stringify(candidates), /synthetic-device-id|192\.168|productKey/i);
    const updated = context.store.snapshot.registrations[0];
    assert.equal(updated.publicId, registration.publicId);
    assert.equal(updated.identity.host, '192.168.69.21');
    assert.deepEqual(context.clientHosts, ['192.168.68.80', '192.168.69.21']);
    assert.equal(context.clients[0].closed, true);
  } finally {
    await context.close();
  }
});

test('coalesces concurrent discovery requests into one bounded scan', async () => {
  let scanCount = 0;
  type ScanResult = Awaited<ReturnType<NonNullable<ConstructorParameters<typeof DeviceRuntime>[0]['scan']>>>;
  let releaseScan!: (result: ScanResult) => void;
  const scanResult = new Promise<ScanResult>(resolve => {
    releaseScan = resolve;
  });
  const context = await createContext({
    scan: () => {
      scanCount += 1;
      return scanResult;
    },
  });
  try {
    await context.runtime.start();
    const first = context.runtime.discover();
    const second = context.runtime.discover();
    releaseScan({ accepted: new Map(), mismatches: new Map(), unverified: new Map() });
    await Promise.all([first, second]);
    assert.equal(scanCount, 1);
  } finally {
    await context.close();
  }
});

test('rebinds and rediscovers after a DHCP address change without replaying commands', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lumabyte-dhcp-'));
  const store = await StateStore.open({ directory, server: { mode: 'development', host: '127.0.0.1', port: 4781 } });
  await store.update(snapshot => ({ ...snapshot, network, registrations: [registration] }));
  let address = '192.168.68.72';
  const clients: FakeClient[] = [];
  const boundAddresses: (string | undefined)[] = [];
  const scans: string[] = [];
  const runtime = new DeviceRuntime({
    store,
    credentialReader: { async read() { return Buffer.from('1234567890abcdef'); } },
    ethernetAddresses: async () => [{ interfaceIndex: 5, address, prefixLength: 22 }],
    clientFactory: options => { boundAddresses.push(options.localAddress); const client = new FakeClient(); clients.push(client); return client; },
    scan: async local => { scans.push(local); return { accepted: new Map(), mismatches: new Map(), unverified: new Map() }; },
    monitorIntervalMs: 20,
    scanIntervalMs: 60_000,
  });
  try {
    await runtime.start();
    address = '192.168.69.20';
    const deadline = Date.now() + 2_000;
    while ((clients.length < 2 || !scans.includes(address)) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(boundAddresses, ['192.168.68.72', '192.168.69.20']);
    assert.equal(clients[0]!.closed, true);
    assert.ok(scans.includes(address));
    assert.ok(clients.every(client => client.writes.length === 0));
    assert.equal(store.snapshot.network?.localAddress, '192.168.68.72');
  } finally {
    await runtime.close();
    await store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
