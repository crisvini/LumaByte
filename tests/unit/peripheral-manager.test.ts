import { describe, expect, it, vi } from 'vitest';
import { PeripheralManager } from '../../src/server/peripherals/peripheral-manager.js';
import type {
  HidDiscoveryResult,
  HidPeripheralTransport,
  PeripheralErrorCode,
} from '../../src/server/peripherals/types.js';

class FakeHidTransport implements HidPeripheralTransport {
  discovery: HidDiscoveryResult = { kind: 'supported' };
  connected = false;
  openError: PeripheralErrorCode | undefined;
  connectionError: PeripheralErrorCode | undefined;
  discoverCount = 0;
  openCount = 0;
  closeCount = 0;
  disposeCount = 0;
  reportsSent = 0;

  async discover(): Promise<HidDiscoveryResult> {
    this.discoverCount += 1;
    return this.discovery;
  }

  async open(): Promise<void> {
    this.openCount += 1;
    if (this.openError) throw Object.assign(new Error('private native detail'), { code: this.openError });
    this.connected = true;
  }

  async isConnected(): Promise<boolean> {
    if (this.connectionError) {
      throw Object.assign(new Error('private native detail'), { code: this.connectionError });
    }
    return this.connected;
  }

  async close(): Promise<void> {
    this.closeCount += 1;
    this.connected = false;
  }

  async dispose(): Promise<void> {
    this.disposeCount += 1;
    this.connected = false;
  }
}

function managerFor(transport: FakeHidTransport, onStateChange?: (state: string) => void) {
  return new PeripheralManager({
    transport,
    pollIntervalMs: 60_000,
    onStateChange: onStateChange ? snapshot => onStateChange(snapshot.state) : undefined,
  });
}

describe('PeripheralManager', () => {
  it('discovers and opens only a supported collection on startup without report operations', async () => {
    const transport = new FakeHidTransport();
    const states: string[] = [];
    const manager = managerFor(transport, state => states.push(state));
    await manager.start();

    expect(manager.snapshot).toMatchObject({
      state: 'connected',
      generation: 1,
      device: { model: 'Mancer Ghoul MK2', revision: '0103', interface: 'MI_01' },
      error: null,
    });
    expect(states).toEqual(['discovering', 'available', 'connecting', 'connected']);
    expect(transport.openCount).toBe(1);
    expect(transport.reportsSent).toBe(0);
    await manager.stop();
  });

  it.each([
    [{ kind: 'none' }, 'disconnected'],
    [{ kind: 'unsupported' }, 'unsupported'],
    [{ kind: 'ambiguous' }, 'error'],
  ] as const)('handles discovery result %o without opening', async (discovery, state) => {
    const transport = new FakeHidTransport();
    transport.discovery = discovery;
    const manager = managerFor(transport);
    await manager.start();
    expect(manager.snapshot.state).toBe(state);
    expect(transport.openCount).toBe(0);
    await manager.stop();
  });

  it.each([
    ['busy', 'busy'],
    ['access-denied', 'access-denied'],
  ] as const)('normalizes %s open failures', async (failure, expected) => {
    const transport = new FakeHidTransport();
    transport.openError = failure;
    const manager = managerFor(transport);
    await manager.start();
    expect(manager.snapshot).toMatchObject({ state: 'error', error: expected, device: null });
    expect(transport.reportsSent).toBe(0);
    await manager.stop();
  });

  it('closes a removed device and reconnects with a fresh generation', async () => {
    const transport = new FakeHidTransport();
    const manager = managerFor(transport);
    await manager.start();
    expect(manager.snapshot.generation).toBe(1);

    transport.connected = false;
    transport.discovery = { kind: 'none' };
    await manager.pollNow();
    expect(manager.snapshot).toMatchObject({ state: 'reconnecting', generation: 2, device: null });
    expect(transport.closeCount).toBe(1);

    transport.discovery = { kind: 'supported' };
    await manager.pollNow();
    expect(manager.snapshot).toMatchObject({ state: 'connected', generation: 3 });
    expect(transport.openCount).toBe(2);
    expect(transport.reportsSent).toBe(0);
    await manager.stop();
  });

  it('prevents overlapping discovery cycles and isolates observer failures', async () => {
    const transport = new FakeHidTransport();
    const observer = vi.fn(() => { throw new Error('observer failure'); });
    const manager = new PeripheralManager({ transport, onStateChange: observer, pollIntervalMs: 60_000 });
    await manager.start();
    await Promise.all([manager.pollNow(), manager.pollNow()]);
    expect(transport.openCount).toBe(1);
    expect(transport.discoverCount).toBe(1);
    expect(manager.snapshot.state).toBe('connected');
    await manager.stop();
  });

  it('closes after helper failure and can reconnect on a later poll', async () => {
    const transport = new FakeHidTransport();
    const manager = managerFor(transport);
    await manager.start();
    transport.connectionError = 'helper-crashed';
    await manager.pollNow();
    expect(manager.snapshot).toMatchObject({ state: 'error', error: 'helper-crashed', generation: 2 });
    expect(transport.closeCount).toBe(1);
    expect(transport.disposeCount).toBe(0);

    transport.connectionError = undefined;
    transport.discovery = { kind: 'supported' };
    await manager.pollNow();
    expect(manager.snapshot).toMatchObject({ state: 'connected', generation: 3 });
    expect(transport.openCount).toBe(2);
    await manager.stop();
  });

  it('shuts down deterministically and prevents restarting after stop', async () => {
    const transport = new FakeHidTransport();
    const manager = managerFor(transport);
    await manager.start();
    await manager.stop();
    expect(manager.snapshot).toMatchObject({ state: 'disconnected', generation: 2, device: null });
    expect(transport.closeCount).toBe(1);
    expect(transport.disposeCount).toBe(1);
    await expect(manager.start()).rejects.toThrow('PeripheralManager has been stopped');
  });
});
