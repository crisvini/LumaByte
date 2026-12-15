import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { StateStore } from '../src/server/state-store.js';
import { DeviceRuntime, type RuntimeClient, type RuntimeDataPoints } from '../src/server/device-runtime.js';
import type { DeviceRegistration } from '../src/server/state-schema.js';
import type { DeviceAlias } from '../src/shared/capabilities.js';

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

  onDataPoints(listener: (points: RuntimeDataPoints) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(points: RuntimeDataPoints): void {
    for (const listener of this.listeners) listener(points);
  }

  captureListener(): (points: RuntimeDataPoints) => void {
    const listener = this.listeners.values().next().value as ((points: RuntimeDataPoints) => void) | undefined;
    assert.ok(listener);
    return listener;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.connected = false;
  }
}

async function createContext(options: {
  readonly credentialReader?: { read(alias: DeviceAlias): Promise<Buffer> };
  readonly scan?: ConstructorParameters<typeof DeviceRuntime>[0]['scan'];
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
  const runtime = new DeviceRuntime({
    store,
    credentialReader,
    isAuthorizedNetworkActive: () => true,
    scan: options.scan ?? (async () => ({ accepted: new Map(), mismatches: new Map(), unverified: new Map() })),
    clientFactory: clientOptions => {
      clients.push(new FakeClient());
      clientHosts.push(clientOptions.host);
      return clients.at(-1)!;
    },
    monitorIntervalMs: 10,
    scanIntervalMs: 60_000,
  });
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

test('uses one read-only client per registered device and applies reports to normalized state', async () => {
  const context = await createContext();
  try {
    await context.runtime.start();
    assert.equal(context.clients.length, 1);
    context.clients[0].emit({ '20': true, '21': 'white', '22': 400, '23': 650 });
    const device = context.runtime.listDevices([registration])[0];
    assert.equal(device.availability, 'online');
    assert.deepEqual(device.state, { power: true, mode: 'white', brightness: 400, temperature: 650 });
    assert.equal('writeDataPoints' in context.clients[0], false);
    await context.runtime.sync([registration]);
    assert.equal(context.clients.length, 1);
  } finally {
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

    firstClient.emit({ '22': 400, '25': 'ignored' });
    assert.equal(revision(), afterKnownState);
    firstClient.emit({ '22': 500 });
    assert.equal(revision(), afterKnownState + 1);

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
