import { describe, expect, it, vi } from 'vitest';
import { buildGhoulMk2RgbFrame } from '../../src/server/peripherals/ghoul-mk2-protocol.js';
import { PeripheralManager } from '../../src/server/peripherals/peripheral-manager.js';
import type {
  HidDiscoveryResult,
  HidPeripheralTransport,
  PeripheralErrorCode,
} from '../../src/server/peripherals/types.js';

type ReportBehavior = (
  report: Uint8Array,
  index: number,
  timeoutMs: number,
  signal?: AbortSignal,
) => Promise<Uint8Array>;

type LifecycleBehavior = (deadlineAt: number, signal?: AbortSignal) => Promise<void>;

class FakeHidTransport implements HidPeripheralTransport {
  discovery: HidDiscoveryResult = { kind: 'supported' };
  connected = false;
  openError: PeripheralErrorCode | undefined;
  connectionError: PeripheralErrorCode | undefined;
  reportBehavior: ReportBehavior | undefined;
  reportGate: Promise<void> | undefined;
  prepareBehavior: LifecycleBehavior | undefined;
  finishBehavior: LifecycleBehavior | undefined;
  abortBehavior: (() => Promise<void>) | undefined;
  prepareCount = 0;
  finishCount = 0;
  discoverCount = 0;
  openCount = 0;
  closeCount = 0;
  disposeCount = 0;
  abortCount = 0;
  reportsSent = 0;
  reportsAccepted = 0;
  reportNotSubmitted = false;
  activeReports = 0;
  maxConcurrentReports = 0;
  readonly sentOffsets: number[] = [];
  readonly sentReports: Uint8Array[] = [];
  readonly reportTimeouts: number[] = [];
  readonly operationEvents: string[] = [];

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

  async prepareRgbOperation(deadlineAt: number, signal?: AbortSignal): Promise<void> {
    this.prepareCount += 1;
    this.operationEvents.push('prepare');
    this.connected = false;
    await this.prepareBehavior?.(deadlineAt, signal);
    if (signal?.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
    this.operationEvents.push('operation-discover', 'operation-open');
    this.connected = true;
  }

  async transmitOutputReport(report: Uint8Array, timeoutMs: number, signal?: AbortSignal): Promise<Uint8Array> {
    this.reportsSent += 1;
    this.activeReports += 1;
    this.maxConcurrentReports = Math.max(this.maxConcurrentReports, this.activeReports);
    this.sentOffsets.push(report[5]! | (report[6]! << 8));
    this.sentReports.push(report.slice());
    this.reportTimeouts.push(timeoutMs);
    this.operationEvents.push(`report:${report[5]! | (report[6]! << 8)}`);
    try {
      if (!this.connected) throw Object.assign(new Error('private native detail'), { code: 'disconnected' });
      if (signal?.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
      if (this.reportNotSubmitted) {
        throw Object.assign(new Error('private native detail'), {
          code: 'disconnected', definitelyNotSubmitted: true,
        });
      }
      this.reportsAccepted += 1;
      if (this.reportGate) {
        await Promise.race([
          this.reportGate,
          new Promise<never>((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { code: 'cancelled' })), { once: true });
          }),
        ]);
      }
      if (signal?.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
      if (this.reportBehavior) return this.reportBehavior(report, this.reportsSent, timeoutMs, signal);
      return report.slice();
    } finally {
      this.activeReports -= 1;
    }
  }

  async close(): Promise<void> {
    this.closeCount += 1;
    this.connected = false;
  }

  async finishRgbOperation(deadlineAt: number, signal?: AbortSignal): Promise<void> {
    this.finishCount += 1;
    this.operationEvents.push('close-handle');
    await this.finishBehavior?.(deadlineAt, signal);
    if (signal?.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
    this.operationEvents.push('terminate-helper');
    this.connected = false;
  }

  async abort(): Promise<void> {
    this.abortCount += 1;
    this.operationEvents.push('abort-helper');
    await this.abortBehavior?.();
    this.connected = false;
  }

  async dispose(): Promise<void> {
    this.disposeCount += 1;
    this.connected = false;
  }
}

function managerFor(
  transport: FakeHidTransport,
  options: {
    readonly onStateChange?: (state: string) => void;
    readonly onRgbOperationChange?: (state: string, id: string) => void;
    readonly pollIntervalMs?: number;
    readonly now?: () => number;
    readonly timestampNow?: () => string;
    readonly continuousRgbConfiguration?: {
      readonly maxOperationDurationMs: number;
      readonly maxFrames: number;
      readonly frameSchedulingIntervalMs: number;
      readonly sustained?: boolean;
    };
    readonly waitUntil?: (deadlineAt: number, signal: AbortSignal) => Promise<void>;
  } = {},
) {
  return new PeripheralManager({
    transport,
    pollIntervalMs: options.pollIntervalMs ?? 60_000,
    onStateChange: options.onStateChange
      ? snapshot => options.onStateChange?.(snapshot.state) : undefined,
    onRgbOperationChange: options.onRgbOperationChange
      ? result => options.onRgbOperationChange?.(result.state, result.id) : undefined,
    now: options.now,
    timestampNow: options.timestampNow,
    continuousRgbConfiguration: options.continuousRgbConfiguration,
    waitUntil: options.waitUntil,
  });
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

const red = { r: 254, g: 0, b: 0 } as const;

describe('PeripheralManager', () => {
  it('discovers and opens only a supported collection on startup without report operations', async () => {
    const transport = new FakeHidTransport();
    const states: string[] = [];
    const manager = managerFor(transport, { onStateChange: state => states.push(state) });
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

  it('gives verified helper preparation, frame transmission, and cleanup separate bounded deadlines', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.prepareBehavior = async () => { now += 400; };
    transport.reportBehavior = async report => {
      now += 70;
      return report.slice();
    };
    transport.finishBehavior = async () => { now += 100; };
    const changes: string[] = [];
    const manager = managerFor(transport, {
      onRgbOperationChange: state => changes.push(state),
      now: () => now,
    });
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);

    expect(result).toMatchObject({
      state: 'acknowledged',
      requestedRgb: red,
      encodedRgb: red,
      acknowledgedReports: 7,
      acknowledgement: 'complete',
      observedRgb: null,
      errorCode: null,
    });
    expect(transport.reportsSent).toBe(7);
    expect(transport.sentOffsets).toEqual([0, 56, 112, 168, 224, 280, 336]);
    expect(transport.maxConcurrentReports).toBe(1);
    expect(transport.reportTimeouts).toEqual([200, 200, 200, 200, 200, 200, 200]);
    expect(transport.reportTimeouts.every(timeoutMs => timeoutMs <= 200)).toBe(true);
    expect(transport.prepareCount).toBe(1);
    expect(transport.finishCount).toBe(1);
    expect(transport.discoverCount).toBe(1);
    expect(transport.openCount).toBe(1);
    expect(transport.operationEvents).toEqual([
      'prepare', 'operation-discover', 'operation-open',
      'report:0', 'report:56', 'report:112', 'report:168',
      'report:224', 'report:280', 'report:336', 'close-handle', 'terminate-helper',
    ]);
    expect(now).toBe(990);
    expect(now).toBeLessThanOrEqual(1_000);
    expect(manager.snapshot.state).toBe('disconnected');
    expect(manager.snapshot.generation).toBe(3);
    expect(changes).toContain('requested');
    expect(changes).toContain('pending');
    expect(changes).toContain('transmitting');
    expect(changes).toContain('acknowledged');
    await manager.stop();
  });

  it('keeps report and frame deadlines after slow identity-bound preparation', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.prepareBehavior = async () => { now += 850; };
    transport.reportBehavior = async report => {
      now += 151;
      return report.slice();
    };
    const manager = managerFor(transport, { now: () => now });
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);

    expect(result).toMatchObject({
      state: 'uncertain', errorCode: 'report-timeout', stage: 'report-transmission',
      failureStage: 'report-transmission', reportsSubmitted: 7, acknowledgedReports: 6, delivery: 'uncertain',
    });
    expect(transport.reportsSent).toBe(7);
    expect(transport.abortCount).toBe(1);
    expect(transport.finishCount).toBe(0);
    await manager.stop();
  });

  it('starts the one-second frame deadline after identity-bound preparation completes', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.prepareBehavior = async () => { now += 850; };
    transport.reportBehavior = async report => {
      now += 70;
      return report.slice();
    };
    transport.finishBehavior = async () => { now += 100; };
    const manager = managerFor(transport, { now: () => now });
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);

    expect(result).toMatchObject({
      state: 'acknowledged', stage: 'complete', failureStage: null,
      reportsSubmitted: 7, acknowledgedReports: 7, delivery: 'acknowledged',
    });
    expect(transport.reportsSent).toBe(7);
    expect(now).toBe(1_440);
    await manager.stop();
  });

  it('bounds helper cleanup separately after a fully acknowledged frame', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.prepareBehavior = async () => { now += 200; };
    transport.reportBehavior = async report => {
      now += 100;
      return report.slice();
    };
    transport.finishBehavior = async () => { now += 700; };
    const manager = managerFor(transport, { now: () => now });
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);

    expect(result).toMatchObject({ state: 'acknowledged', reportsSubmitted: 7, acknowledgedReports: 7 });
    expect(now).toBe(1_600);
    await manager.stop();
  });

  it('does not resolve success before helper termination completes', async () => {
    const transport = new FakeHidTransport();
    let releaseTermination!: () => void;
    transport.finishBehavior = async () => new Promise<void>(resolve => {
      releaseTermination = resolve;
    });
    const manager = managerFor(transport);
    await manager.start();
    let settled = false;
    const operation = manager.applyTemporaryRgb(red).finally(() => { settled = true; });
    await flushMicrotasks();

    expect(transport.reportsSent).toBe(7);
    expect(transport.finishCount).toBe(1);
    expect(settled).toBe(false);
    releaseTermination();
    await expect(operation).resolves.toMatchObject({ state: 'acknowledged' });
    expect(settled).toBe(true);
    await manager.stop();
  });

  it('starts a later explicit request on a freshly validated connection after cleanup', async () => {
    const transport = new FakeHidTransport();
    const manager = managerFor(transport);
    await manager.start();

    const first = await manager.applyTemporaryRgb(red);
    const second = await manager.applyTemporaryRgb(red);

    expect(first).toMatchObject({ state: 'acknowledged', generation: 2 });
    expect(second).toMatchObject({ state: 'acknowledged', generation: 4 });
    expect(transport.prepareCount).toBe(2);
    expect(transport.reportsSent).toBe(14);
    expect(transport.maxConcurrentReports).toBe(1);
    expect(transport.operationEvents.filter(event => event === 'operation-discover')).toHaveLength(2);
    expect(transport.operationEvents.filter(event => event === 'operation-open')).toHaveLength(2);
    expect(manager.snapshot).toMatchObject({ state: 'disconnected', generation: 5 });
    await manager.stop();
  });

  it('keeps the queue blocked while timed out helper cleanup is unresolved', async () => {
    let now = 0;
    let releaseTermination!: () => void;
    let markAbortStarted!: () => void;
    const abortStarted = new Promise<void>(resolve => { markAbortStarted = resolve; });
    const transport = new FakeHidTransport();
    transport.finishBehavior = async deadlineAt => {
      now = deadlineAt + 1;
    };
    transport.abortBehavior = () => {
      markAbortStarted();
      return new Promise<void>(resolve => { releaseTermination = resolve; });
    };
    const manager = managerFor(transport, { now: () => now });
    await manager.start();

    const active = manager.applyTemporaryRgb(red);
    await abortStarted;

    expect(transport.finishCount).toBe(1);
    expect(transport.abortCount).toBe(1);
    expect(transport.operationEvents).toContain('abort-helper');
    const blocked = await manager.applyTemporaryRgb(red);
    expect(blocked).toMatchObject({ state: 'failed', errorCode: 'disconnected' });
    expect(transport.reportsSent).toBe(7);

    releaseTermination();
    await expect(active).resolves.toMatchObject({
      state: 'failed', errorCode: 'overall-timeout', stage: 'cleanup', failureStage: 'cleanup',
      reportsSubmitted: 7, acknowledgedReports: 7, delivery: 'acknowledged',
    });
    expect(transport.reportsSent).toBe(7);
    await manager.stop();
  });

  it('rejects unsupported, malformed, offline, and stopped requests without output', async () => {
    const transport = new FakeHidTransport();
    const manager = managerFor(transport);
    await manager.start();

    const unsupported = await manager.applyTemporaryRgb({ r: 0, g: 0, b: 0 });
    expect(unsupported).toMatchObject({
      state: 'failed', errorCode: 'unsupported-rgb', requestedRgb: { r: 0, g: 0, b: 0 }, encodedRgb: null,
    });
    const invalid = await manager.applyTemporaryRgb({ r: 2.5, g: 0, b: 0 });
    expect(invalid).toMatchObject({ state: 'failed', errorCode: 'invalid-rgb', requestedRgb: null });
    expect(transport.reportsSent).toBe(0);
    await manager.stop();
    expect(await manager.applyTemporaryRgb(red)).toMatchObject({ state: 'failed', errorCode: 'shutdown' });
    expect(transport.reportsSent).toBe(0);
  });

  it('accepts a nonblack RGB value only when the verified channel range is configured', async () => {
    const transport = new FakeHidTransport();
    const manager = new PeripheralManager({
      transport,
      pollIntervalMs: 60_000,
      rgbCapabilities: {
        temporary: true,
        supportedColors: [],
        supportedRange: { minimum: 0, maximum: 255, blackSupported: false },
      },
    });
    await manager.start();

    await expect(manager.applyTemporaryRgb({ r: 255, g: 255, b: 255 })).resolves.toMatchObject({
      state: 'acknowledged', requestedRgb: { r: 255, g: 255, b: 255 },
      encodedRgb: { r: 255, g: 255, b: 255 }, reportsSubmitted: 7, acknowledgedReports: 7,
    });
    await expect(manager.applyTemporaryRgb({ r: 0, g: 0, b: 0 })).resolves.toMatchObject({
      state: 'failed', errorCode: 'unsupported-rgb', reportsSubmitted: 0,
    });
    expect(transport.reportsSent).toBe(7);
    expect(transport.maxConcurrentReports).toBe(1);
    await manager.stop();
  });

  it('releases a completed single-frame queue before a read-only reconnect and bounded follow-up', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 3_000,
        maxFrames: 2,
        frameSchedulingIntervalMs: 1_200,
      },
      waitUntil: async (deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        now = deadlineAt;
      },
    });
    await manager.start();

    const temporary = await manager.applyTemporaryRgb(red);
    expect(temporary).toMatchObject({ state: 'acknowledged', reportsSubmitted: 7, acknowledgedReports: 7 });
    await manager.pollNow();
    expect(manager.snapshot.state).toBe('connected');
    const bounded = await manager.applyContinuousRgb(red);

    expect(bounded).toMatchObject({
      state: 'succeeded', stopReason: 'duration-limit', framesAttempted: 2,
      framesAcknowledged: 2, reportsAcknowledged: 14,
    });
    expect(transport.reportsSent).toBe(21);
    expect(transport.maxConcurrentReports).toBe(1);
    await manager.stop();
  });

  it('supersedes eligible pending requests and never overlaps complete frames', async () => {
    const transport = new FakeHidTransport();
    let releaseFirst!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    const manager = managerFor(transport);
    await manager.start();

    const active = manager.applyTemporaryRgb(red);
    await flushMicrotasks();
    expect(transport.reportsSent).toBe(1);
    const superseded = manager.applyTemporaryRgb(red);
    const latest = manager.applyTemporaryRgb(red);
    await expect(superseded).resolves.toMatchObject({ state: 'superseded' });
    releaseFirst();

    await expect(active).resolves.toMatchObject({ state: 'acknowledged' });
    await expect(latest).resolves.toMatchObject({ state: 'acknowledged' });
    expect(transport.reportsSent).toBe(14);
    expect(transport.maxConcurrentReports).toBe(1);
    await manager.stop();
  });

  it('cancels pending work without output and marks an interrupted report uncertain', async () => {
    const transport = new FakeHidTransport();
    let releaseFirst!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    const manager = managerFor(transport);
    await manager.start();

    const active = manager.applyTemporaryRgb(red);
    await flushMicrotasks();
    const pendingController = new AbortController();
    const pending = manager.applyTemporaryRgb(red, { signal: pendingController.signal });
    pendingController.abort();
    await expect(pending).resolves.toMatchObject({ state: 'cancelled', errorCode: 'cancelled' });
    releaseFirst();
    await expect(active).resolves.toMatchObject({ state: 'acknowledged' });
    expect(transport.reportsSent).toBe(7);
    await manager.stop();
  });

  it('cancels an active report, stops the frame, invalidates its generation, and does not retry', async () => {
    const transport = new FakeHidTransport();
    let releaseReport!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseReport = resolve; });
    const manager = managerFor(transport);
    await manager.start();
    const controller = new AbortController();
    const operation = manager.applyTemporaryRgb(red, { signal: controller.signal });
    await flushMicrotasks();
    controller.abort();

    await expect(operation).resolves.toMatchObject({
      state: 'uncertain', errorCode: 'cancelled', acknowledgedReports: 0,
    });
    releaseReport();
    expect(transport.reportsSent).toBe(1);
    expect(transport.abortCount).toBe(1);
    expect(manager.snapshot.generation).toBe(3);
    transport.reportGate = undefined;
    await manager.pollNow();
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('enforces a monotonic per-report deadline without wall-clock sleeps', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 201;
      return report.slice();
    };
    const manager = managerFor(transport, { now: () => now });
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);
    expect(result).toMatchObject({ state: 'uncertain', errorCode: 'report-timeout' });
    expect(now).toBe(201);
    expect(transport.reportsSent).toBe(1);
    expect(transport.abortCount).toBe(1);
    await manager.stop();
  });

  it('bounds a frame by the one-second overall deadline even when each report is individually timely', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async (report, _index, timeoutMs) => {
      now += timeoutMs === 100 ? 100 : 150;
      return report.slice();
    };
    const manager = managerFor(transport, { now: () => now });
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);
    expect(result.state).toBe('uncertain');
    expect(result.errorCode).toBe('report-timeout');
    expect(now).toBeLessThanOrEqual(1_000);
    expect(transport.reportsSent).toBeLessThanOrEqual(7);
    expect(transport.abortCount).toBe(1);
    await manager.stop();
  });

  it.each([
    ['disconnect', 'disconnected'],
    ['helper crash', 'helper-crashed'],
  ] as const)('stops after a %s and records uncertain delivery without replay', async (_name, code) => {
    const transport = new FakeHidTransport();
    transport.reportBehavior = async () => {
      throw Object.assign(new Error('private native details'), { code });
    };
    const manager = managerFor(transport);
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);
    expect(result.state).toBe('uncertain');
    expect(result.errorCode).toBe(code === 'helper-crashed' ? 'helper-crashed' : 'disconnected');
    expect(transport.reportsSent).toBe(1);
    expect(transport.abortCount).toBe(1);
    transport.reportBehavior = undefined;
    await manager.pollNow();
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('fails on nonzero device status and stops before the next report', async () => {
    const transport = new FakeHidTransport();
    transport.reportBehavior = async (report, index) => {
      const reply = report.slice();
      if (index === 3) reply[7] = 1;
      return reply;
    };
    const manager = managerFor(transport);
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);
    expect(result).toMatchObject({
      state: 'failed', errorCode: 'device-rejected', acknowledgedReports: 2, acknowledgement: 'partial',
    });
    expect(transport.reportsSent).toBe(3);
    expect(transport.abortCount).toBe(1);
    await manager.stop();
  });

  it('invalidates a connection generation after helper failure and refuses queued stale work', async () => {
    const transport = new FakeHidTransport();
    let releaseFirst!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    transport.reportBehavior = async () => {
      throw Object.assign(new Error('private native details'), { code: 'helper-crashed' });
    };
    const manager = managerFor(transport);
    await manager.start();

    const active = manager.applyTemporaryRgb(red);
    await flushMicrotasks();
    const stale = manager.applyTemporaryRgb(red);
    releaseFirst();
    await expect(active).resolves.toMatchObject({ state: 'uncertain' });
    await expect(stale).resolves.toMatchObject({ state: 'failed', errorCode: 'stale-generation' });
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('closes and disposes on shutdown while an active report is cancelled', async () => {
    const transport = new FakeHidTransport();
    let releaseReport!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseReport = resolve; });
    const manager = managerFor(transport);
    await manager.start();
    const operation = manager.applyTemporaryRgb(red);
    await flushMicrotasks();
    const stopping = manager.stop();

    await expect(operation).resolves.toMatchObject({ state: 'uncertain', errorCode: 'cancelled' });
    releaseReport();
    await stopping;
    expect(transport.reportsSent).toBe(1);
    expect(transport.disposeCount).toBe(1);
    expect(manager.snapshot).toMatchObject({ state: 'disconnected', device: null });
  });

  it('closes after helper failure and can reconnect on a later poll without replay', async () => {
    const transport = new FakeHidTransport();
    const manager = managerFor(transport);
    await manager.start();
    transport.connectionError = 'helper-crashed';
    await manager.pollNow();
    expect(manager.snapshot).toMatchObject({ state: 'error', error: 'helper-crashed', generation: 2 });
    expect(transport.closeCount).toBe(1);

    transport.connectionError = undefined;
    transport.discovery = { kind: 'supported' };
    await manager.pollNow();
    expect(manager.snapshot).toMatchObject({ state: 'connected', generation: 3 });
    expect(transport.openCount).toBe(2);
    expect(transport.reportsSent).toBe(0);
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
    expect(transport.reportsSent).toBe(0);
    await expect(manager.start()).rejects.toThrow('PeripheralManager has been stopped');
  });

  it('constructs one captured frame rather than replaying or modifying a lamp command', () => {
    expect(buildGhoulMk2RgbFrame(red).reports).toHaveLength(7);
  });

  it('rejects continuous transmission when its explicit safety configuration is absent or invalid', async () => {
    const unconfiguredTransport = new FakeHidTransport();
    const unconfigured = managerFor(unconfiguredTransport);
    await unconfigured.start();

    await expect(unconfigured.applyContinuousRgb(red)).resolves.toMatchObject({
      state: 'failed', errorCode: 'configuration-required', framesAttempted: 0,
    });
    expect(unconfiguredTransport.reportsSent).toBe(0);
    await unconfigured.stop();

    const invalidTransport = new FakeHidTransport();
    const invalid = managerFor(invalidTransport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 0,
        maxFrames: 2,
        frameSchedulingIntervalMs: 30,
      },
    });
    await invalid.start();
    await expect(invalid.applyContinuousRgb(red)).resolves.toMatchObject({
      state: 'failed', errorCode: 'invalid-configuration', framesAttempted: 0,
    });
    expect(invalidTransport.reportsSent).toBe(0);
    await invalid.stop();
  });

  it('transmits multiple fully acknowledged frames through one prepared HID session', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      timestampNow: () => `t${now}`,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 4_000,
        maxFrames: 3,
        frameSchedulingIntervalMs: 1_000,
      },
      waitUntil: async (deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        now = deadlineAt;
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'succeeded',
      requestedRgb: red,
      encodedRgb: red,
      framesAttempted: 3,
      framesAcknowledged: 3,
      reportsAcknowledged: 21,
      startedAt: 't0',
      transmissionEndedAt: 't2007',
      endedAt: 't4000',
      cleanupCompletedAt: 't4000',
      stopReason: 'duration-limit',
      physicalObservation: null,
    });
    expect(transport.prepareCount).toBe(1);
    expect(transport.finishCount).toBe(1);
    expect(transport.reportsSent).toBe(21);
    expect(transport.maxConcurrentReports).toBe(1);
    expect(transport.operationEvents.filter(event => event === 'operation-discover')).toHaveLength(1);
    expect(transport.operationEvents.filter(event => event === 'operation-open')).toHaveLength(1);
    expect(result.actualElapsedDurationMs).toBe(4_000);
    expect(result.transmissionElapsedDurationMs).toBe(2_007);
    await manager.stop();
  });

  it('continues a sustained operation beyond the bounded limits until cancelled', async () => {
    let now = 0;
    const controller = new AbortController();
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 1_000,
        maxFrames: 2,
        frameSchedulingIntervalMs: 100,
        sustained: true,
      },
      waitUntil: async deadlineAt => {
        now = deadlineAt;
        if (now >= 1_500) controller.abort();
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red, { signal: controller.signal });

    expect(result.state).toBe('cancelled');
    expect(result.framesAcknowledged).toBeGreaterThan(2);
    expect(result.actualElapsedDurationMs).toBeGreaterThan(1_000);
    expect(result.reportsAcknowledged).toBe(result.framesAcknowledged * 7);
    expect(transport.maxConcurrentReports).toBe(1);
    await manager.stop();
  });

  it('renders one new software color per qualified serial frame without overlap or catch-up', async () => {
    let now = 0;
    const controller = new AbortController();
    const renderTimes: number[] = [];
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: { maxOperationDurationMs: 3_000, maxFrames: 2, frameSchedulingIntervalMs: 100, sustained: true },
      waitUntil: async deadlineAt => {
        now = deadlineAt;
        if (now >= 200) controller.abort();
      },
    });
    await manager.start();
    const result = await manager.applyContinuousRgb(red, {
      signal: controller.signal,
      renderFrame: elapsed => {
        renderTimes.push(elapsed);
        return elapsed < 100 ? red : { r: 0, g: 254, b: 0 };
      },
    });

    expect(result).toMatchObject({ state: 'cancelled', framesAcknowledged: 2, reportsAcknowledged: 14 });
    expect(renderTimes).toEqual([0, 100]);
    expect(transport.sentReports).toHaveLength(14);
    expect(transport.sentReports[0]?.slice(8, 11)).toEqual(Uint8Array.from([254, 0, 0]));
    expect(transport.sentReports[7]?.slice(8, 11)).toEqual(Uint8Array.from([0, 254, 0]));
    expect(transport.maxConcurrentReports).toBe(1);
    await manager.stop();
  });

  it('finishes the current sustained frame before stopping for replacement', async () => {
    const transport = new FakeHidTransport();
    let releaseReport!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseReport = resolve; });
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 3_000,
        maxFrames: 2,
        frameSchedulingIntervalMs: 100,
        sustained: true,
      },
    });
    await manager.start();
    const operation = manager.applyContinuousRgb(red);
    await vi.waitFor(() => expect(transport.reportsSent).toBe(1));

    expect(manager.stopContinuousAfterFrame()).toBe(true);
    releaseReport();
    const result = await operation;
    await manager.waitForContinuousIdle();

    expect(result).toMatchObject({ state: 'cancelled', framesAcknowledged: 1, reportsAcknowledged: 7 });
    expect(transport.reportsSent).toBe(7);
    await manager.stop();
  });

  it('keeps the bounded operation active through its duration after reaching the frame cap', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      timestampNow: () => `t${now}`,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 3_000,
        maxFrames: 2,
        frameSchedulingIntervalMs: 1_200,
      },
      waitUntil: async (deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        now = deadlineAt;
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'succeeded',
      framesAttempted: 2,
      framesAcknowledged: 2,
      reportsAcknowledged: 14,
      transmissionEndedAt: 't1207',
      endedAt: 't3000',
      stopReason: 'duration-limit',
    });
    expect(transport.reportsSent).toBe(14);
    expect(result.actualElapsedDurationMs).toBe(3_000);
    expect(result.transmissionElapsedDurationMs).toBe(1_207);
    expect(transport.finishCount).toBe(1);
    await manager.stop();
  });

  it('does not downgrade complete frames because the final no-output monitoring poll times out', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      if (transport.reportsSent === 14) transport.connectionError = 'helper-timeout';
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      pollIntervalMs: 1_500,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 3_000,
        maxFrames: 2,
        frameSchedulingIntervalMs: 1_200,
      },
      waitUntil: async (deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        now = deadlineAt;
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'succeeded', stopReason: 'duration-limit', framesAttempted: 2,
      framesAcknowledged: 2, reportsAcknowledged: 14,
    });
    expect(transport.reportsSent).toBe(14);
    expect(transport.finishCount).toBe(1);
    await manager.stop();
  });

  it('does not exceed the duration deadline or start a frame without a full frame budget', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 1_500,
        maxFrames: 20,
        frameSchedulingIntervalMs: 500,
      },
      waitUntil: async (deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        now = deadlineAt;
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result.state).toBe('succeeded');
    expect(result.framesAttempted).toBe(2);
    expect(transport.reportsSent).toBe(14);
    expect(now).toBeLessThanOrEqual(1_500);
    expect(result.actualElapsedDurationMs).toBeLessThanOrEqual(1_500);
    expect(result.transmissionElapsedDurationMs).toBeLessThanOrEqual(1_500);
    await manager.stop();
  });

  it('stops at the maximum duration after a delayed scheduling wake without catch-up', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 4_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
      waitUntil: async (_deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        now = 4_000;
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'succeeded', stopReason: 'duration-limit',
      framesAttempted: 1, framesAcknowledged: 1,
    });
    expect(transport.reportsSent).toBe(7);
    expect(result.actualElapsedDurationMs).toBe(4_000);
    await manager.stop();
  });

  it('snapshots validated limits so later configuration mutation cannot raise the frame cap', async () => {
    let now = 0;
    const configuration = {
      maxOperationDurationMs: 5_000,
      maxFrames: 2,
      frameSchedulingIntervalMs: 1_000,
    };
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: configuration,
      waitUntil: async (deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        configuration.maxFrames = 100;
        now = deadlineAt;
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({ state: 'succeeded', framesAttempted: 2, framesAcknowledged: 2 });
    expect(transport.reportsSent).toBe(14);
    await manager.stop();
  });

  it('schedules from actual frame starts and skips missed intervals without catch-up', async () => {
    let now = 0;
    const frameStarts: number[] = [];
    const transport = new FakeHidTransport();
    transport.reportBehavior = async (report, index) => {
      if ((index - 1) % 7 === 0) frameStarts.push(now);
      now += 120;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 4_000,
        maxFrames: 3,
        frameSchedulingIntervalMs: 500,
      },
      waitUntil: async (deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        now = deadlineAt;
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'succeeded', framesAcknowledged: 3,
      metrics: {
        frameSchedulingIntervalMs: 500, frameStartCount: 3, missedFrameSlots: 2,
        maximumStartLatenessMs: 340, meanFrameIntervalMs: 1_000,
        minimumFrameIntervalMs: 1_000, maximumFrameIntervalMs: 1_000, transportErrorCount: 0,
      },
    });
    expect(frameStarts).toEqual([0, 1_000, 2_000]);
    expect(transport.maxConcurrentReports).toBe(1);
    await manager.stop();
  });

  it('starts on an exactly due scheduling slot without skipping an interval', async () => {
    let now = 0;
    const frameStarts: number[] = [];
    const controller = new AbortController();
    const transport = new FakeHidTransport();
    transport.reportBehavior = async (report, index) => {
      if ((index - 1) % 7 === 0) frameStarts.push(now);
      now += (index - 1) % 7 === 6 ? 16 : 14;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 3_000,
        maxFrames: 2,
        frameSchedulingIntervalMs: 100,
      },
      waitUntil: async deadlineAt => { now = deadlineAt; },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red, {
      signal: controller.signal,
      onProgress: progress => { if (progress.framesAcknowledged === 2) controller.abort(); },
    });

    expect(result.framesAcknowledged).toBe(2);
    expect(frameStarts[0]).toBe(0);
    expect(frameStarts[1]).toBeCloseTo(100, 6);
    expect(result.metrics).toMatchObject({ missedFrameSlots: 0, maximumStartLatenessMs: 0 });
    await manager.stop();
  });

  it('cancels between complete frames during the scheduling wait without another report', async () => {
    let releaseWait!: () => void;
    let markWaitStarted!: () => void;
    const waitStarted = new Promise<void>(resolve => { markWaitStarted = resolve; });
    const transport = new FakeHidTransport();
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
      waitUntil: async (_deadlineAt, signal) => {
        markWaitStarted();
        await Promise.race([
          new Promise<void>(resolve => { releaseWait = resolve; }),
          new Promise<never>((_resolve, reject) => signal.addEventListener(
            'abort', () => reject(Object.assign(new Error('cancelled'), { code: 'cancelled' })),
            { once: true },
          )),
        ]);
      },
    });
    await manager.start();
    const controller = new AbortController();
    const operation = manager.applyContinuousRgb(red, { signal: controller.signal });
    await waitStarted;
    controller.abort();

    await expect(operation).resolves.toMatchObject({
      state: 'cancelled', cancellationReason: 'requested', framesAcknowledged: 1,
      reportsAcknowledged: 7, stopReason: 'cancelled',
    });
    releaseWait();
    expect(transport.reportsSent).toBe(7);
    await manager.stop();
  });

  it('marks cancellation during report transmission uncertain and never sends later reports', async () => {
    const transport = new FakeHidTransport();
    let releaseReport!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseReport = resolve; });
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();
    const controller = new AbortController();
    const operation = manager.applyContinuousRgb(red, { signal: controller.signal });
    await flushMicrotasks();
    controller.abort();

    await expect(operation).resolves.toMatchObject({
      state: 'uncertain', cancellationReason: 'requested', framesAttempted: 1,
      framesAcknowledged: 0, reportsAcknowledged: 0, stopReason: 'cancelled',
    });
    releaseReport();
    expect(transport.reportsSent).toBe(1);
    expect(transport.abortCount).toBe(1);
    await manager.stop();
  });

  it('stops on disconnect during a report and invalidates the generation without replay', async () => {
    const transport = new FakeHidTransport();
    transport.reportBehavior = async () => {
      throw Object.assign(new Error('private native detail'), { code: 'disconnected' });
    };
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'uncertain', disconnectOrShutdownReason: 'disconnect',
      stopReason: 'disconnect', errorCode: 'disconnected',
    });
    expect(manager.snapshot.generation).toBe(3);
    expect(transport.reportsSent).toBe(1);
    expect(transport.abortCount).toBe(1);
    await manager.pollNow();
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('keeps a first report rejected before submission out of the uncertain state', async () => {
    const transport = new FakeHidTransport();
    transport.reportNotSubmitted = true;
    const manager = managerFor(transport);
    await manager.start();

    const result = await manager.applyTemporaryRgb(red);

    expect(result).toMatchObject({
      state: 'failed', errorCode: 'disconnected', stage: 'report-transmission',
      failureStage: 'report-transmission', reportsSubmitted: 0, acknowledgedReports: 0, delivery: 'not-sent',
    });
    expect(transport.reportsSent).toBe(1);
    expect(transport.reportsAccepted).toBe(0);
    expect(transport.abortCount).toBe(1);
    await manager.stop();
  });

  it('fails without uncertainty when removal is detected before a report is accepted', async () => {
    const transport = new FakeHidTransport();
    transport.reportNotSubmitted = true;
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'failed', errorCode: 'disconnected', disconnectOrShutdownReason: 'disconnect',
      framesAttempted: 1, framesAcknowledged: 0, reportsAcknowledged: 0,
      metrics: { transportErrorCount: 1 },
    });
    expect(transport.reportsSent).toBe(1);
    expect(transport.reportsAccepted).toBe(0);
    expect(transport.abortCount).toBe(1);
    expect(manager.snapshot.generation).toBe(3);
    await manager.stop();
  });

  it('detects disconnect during an inter-frame wait before scheduling another frame', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 1;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 10_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 5_000,
      },
      waitUntil: async (deadlineAt, signal) => {
        if (signal.aborted) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        now = deadlineAt;
        transport.connected = false;
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'failed', disconnectOrShutdownReason: 'disconnect',
      framesAttempted: 1, framesAcknowledged: 1,
      metrics: { transportErrorCount: 1 },
    });
    expect(transport.reportsSent).toBe(7);
    expect(transport.reportsAccepted).toBe(7);
    expect(transport.abortCount).toBe(1);
    expect(manager.snapshot.generation).toBe(3);
    await manager.pollNow();
    expect(transport.reportsSent).toBe(7);
    await manager.stop();
  });

  it('does not resume after reconnection while disconnect cleanup is pending', async () => {
    const transport = new FakeHidTransport();
    let markAbortStarted!: () => void;
    let releaseAbort!: () => void;
    const abortStarted = new Promise<void>(resolve => { markAbortStarted = resolve; });
    const abortGate = new Promise<void>(resolve => { releaseAbort = resolve; });
    transport.reportBehavior = async () => {
      throw Object.assign(new Error('private native detail'), { code: 'disconnected' });
    };
    transport.abortBehavior = async () => {
      markAbortStarted();
      await abortGate;
    };
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();

    const active = manager.applyContinuousRgb(red);
    await abortStarted;
    transport.connected = true;
    await expect(manager.applyContinuousRgb(red)).resolves.toMatchObject({
      state: 'failed', errorCode: 'busy', framesAttempted: 0,
    });
    releaseAbort();
    await expect(active).resolves.toMatchObject({ state: 'uncertain', errorCode: 'disconnected' });
    expect(transport.reportsSent).toBe(1);
    await manager.pollNow();
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('cancels and cleans up an active report during application shutdown', async () => {
    const transport = new FakeHidTransport();
    let releaseReport!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseReport = resolve; });
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();
    const operation = manager.applyContinuousRgb(red);
    await flushMicrotasks();
    const stopping = manager.stop();

    await expect(operation).resolves.toMatchObject({
      state: 'uncertain', cancellationReason: 'shutdown',
      disconnectOrShutdownReason: 'shutdown', stopReason: 'shutdown',
    });
    releaseReport();
    await stopping;
    expect(transport.reportsSent).toBe(1);
    expect(transport.abortCount).toBe(1);
    expect(transport.disposeCount).toBe(1);
  });

  it('reports partial acknowledgements and stops after a device rejection', async () => {
    const transport = new FakeHidTransport();
    transport.reportBehavior = async (report, index) => {
      const reply = report.slice();
      if (index === 4) reply[7] = 1;
      return reply;
    };
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'uncertain', framesAttempted: 1, framesAcknowledged: 0,
      reportsAcknowledged: 3, stopReason: 'uncertain-delivery', errorCode: 'device-rejected',
      metrics: { transportErrorCount: 0 },
    });
    expect(transport.reportsSent).toBe(4);
    expect(transport.abortCount).toBe(1);
    await manager.stop();
  });

  it('reports a rejection on the first report as failed with no uncertain delivery', async () => {
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      const reply = report.slice();
      reply[7] = 1;
      return reply;
    };
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'failed', framesAttempted: 1, framesAcknowledged: 0,
      reportsAcknowledged: 0, errorCode: 'device-rejected', metrics: { transportErrorCount: 0 },
    });
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('reports report timeout as uncertain and never retries an incomplete frame', async () => {
    let now = 0;
    const transport = new FakeHidTransport();
    transport.reportBehavior = async report => {
      now += 201;
      return report.slice();
    };
    const manager = managerFor(transport, {
      now: () => now,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'uncertain', errorCode: 'report-timeout', framesAttempted: 1,
      framesAcknowledged: 0, reportsAcknowledged: 0,
      metrics: { transportErrorCount: 1 },
    });
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('counts protocol failures as transport errors without retrying the report', async () => {
    const transport = new FakeHidTransport();
    transport.reportBehavior = async () => {
      throw Object.assign(new Error('malformed response'), { code: 'protocol-error' });
    };
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({
      state: 'uncertain', errorCode: 'protocol-error', framesAttempted: 1,
      framesAcknowledged: 0, reportsAcknowledged: 0,
      metrics: { transportErrorCount: 1 },
    });
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('marks helper crashes uncertain and performs no automatic retry', async () => {
    const transport = new FakeHidTransport();
    transport.reportBehavior = async () => {
      throw Object.assign(new Error('private native detail'), { code: 'helper-crashed' });
    };
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();

    const result = await manager.applyContinuousRgb(red);

    expect(result).toMatchObject({ state: 'uncertain', errorCode: 'helper-crashed' });
    expect(transport.reportsSent).toBe(1);
    transport.reportBehavior = undefined;
    await manager.pollNow();
    expect(transport.reportsSent).toBe(1);
    await manager.stop();
  });

  it('blocks new operations while helper cleanup is unresolved and after cleanup failure', async () => {
    const transport = new FakeHidTransport();
    let failAbort!: (error: Error) => void;
    let markAbortStarted!: () => void;
    const abortStarted = new Promise<void>(resolve => { markAbortStarted = resolve; });
    transport.reportBehavior = async () => {
      throw Object.assign(new Error('private native detail'), { code: 'helper-timeout' });
    };
    transport.abortBehavior = () => {
      markAbortStarted();
      return new Promise<void>((_resolve, reject) => { failAbort = reject; });
    };
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 5,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();
    const active = manager.applyContinuousRgb(red);
    await abortStarted;

    await expect(manager.applyContinuousRgb(red)).resolves.toMatchObject({
      state: 'failed', errorCode: 'busy', framesAttempted: 0,
    });
    await expect(manager.applyTemporaryRgb(red)).resolves.toMatchObject({
      state: 'failed', errorCode: 'busy',
    });
    failAbort(Object.assign(new Error('private cleanup failure'), { code: 'helper-timeout' }));
    await expect(active).resolves.toMatchObject({ state: 'uncertain' });
    expect(transport.reportsSent).toBe(1);
    await expect(manager.applyContinuousRgb(red)).resolves.toMatchObject({
      state: 'failed', errorCode: 'busy', framesAttempted: 0,
    });
    await manager.stop();
  });

  it('keeps continuous work internal, separate from single-frame execution, and blocks overlaps', async () => {
    const transport = new FakeHidTransport();
    let releaseReport!: () => void;
    transport.reportGate = new Promise<void>(resolve => { releaseReport = resolve; });
    const manager = managerFor(transport, {
      continuousRgbConfiguration: {
        maxOperationDurationMs: 5_000,
        maxFrames: 2,
        frameSchedulingIntervalMs: 1_000,
      },
    });
    await manager.start();
    const continuous = manager.applyContinuousRgb(red);
    await flushMicrotasks();

    await expect(manager.applyContinuousRgb(red)).resolves.toMatchObject({ state: 'failed', errorCode: 'busy' });
    await expect(manager.applyTemporaryRgb(red)).resolves.toMatchObject({ state: 'failed', errorCode: 'busy' });
    const stopping = manager.stop();
    releaseReport();
    await expect(continuous).resolves.toMatchObject({ state: 'uncertain', cancellationReason: 'shutdown' });
    await stopping;
  });
});
