import { describe, expect, it, vi } from 'vitest';
import { performance } from 'node:perf_hooks';
import { buildGhoulMk2RgbFrame } from '../../src/server/peripherals/ghoul-mk2-protocol.js';
import {
  WindowsHidTransport,
  type HidHelperChannel,
} from '../../src/server/peripherals/windows-hid-transport.js';

class FakeChannel implements HidHelperChannel {
  readonly ready = Promise.resolve({ architecture: 'x64' as const, sessionId: 1 });
  readonly requests: string[] = [];
  readonly responses = new Map<string, string>();
  readonly pendingCommands = new Set<string>();
  terminated = 0;
  forceTerminated = 0;
  delayOpen: Promise<void> | undefined;
  failure: Error | undefined;
  onExchange: ((command: string) => Promise<string> | string) | undefined;
  onTerminate: (() => Promise<void> | void) | undefined;
  onForceTerminate: (() => Promise<void> | void) | undefined;

  async exchange(requestLine: string): Promise<string> {
    this.requests.push(requestLine);
    if (this.failure) throw this.failure;
    const match = /^GHID\/1 (\d+) (.+)$/.exec(requestLine);
    if (!match) return 'invalid';
    const [, id, body] = match;
    const [command, ...arguments_] = body!.split(' ');
    this.pendingCommands.add(command!);
    if (command === 'OPEN' && this.delayOpen) await this.delayOpen;
    const result = this.responses.get(command!) ?? await this.onExchange?.(command!)
      ?? (command === 'REPORT' ? `REPORT ${arguments_[1]}` : defaultResponse(command!));
    return `GHID/1 ${id} ${result}`;
  }

  async terminate(force = false): Promise<void> {
    this.terminated += 1;
    if (force) {
      this.forceTerminated += 1;
      await this.onForceTerminate?.();
      return;
    }
    await this.onTerminate?.();
  }
}

function defaultResponse(command: string): string {
  switch (command) {
    case 'DISCOVER': return 'FOUND';
    case 'OPEN': return 'OPENED';
    case 'POLL': return 'CONNECTED';
    case 'CLOSE': return 'CLOSED';
    case 'QUIT': return 'BYE';
    default: return 'PROTOCOL_ERROR';
  }
}

function createTransport(channel: FakeChannel, options: {
  watchdogMs?: number;
  platform?: NodeJS.Platform;
  now?: () => number;
} = {}) {
  return new WindowsHidTransport({
    helperPath: 'C:\\validation\\ghoul-hid.exe',
    architecture: 'x64',
    platform: options.platform ?? 'win32',
    watchdogMs: options.watchdogMs ?? 100,
    now: options.now,
    channelFactory: () => channel,
  });
}

function deadlineAfter(timeoutMs: number, now = performance.now()): number {
  return now + timeoutMs;
}

describe('WindowsHidTransport', () => {
  it('discovers, opens, checks, closes, and shuts down through the bounded helper protocol', async () => {
    const channel = new FakeChannel();
    const transport = createTransport(channel);

    await expect(transport.discover()).resolves.toEqual({ kind: 'supported' });
    await transport.open();
    await expect(transport.isConnected()).resolves.toBe(true);
    await transport.close();
    await transport.dispose();

    expect(channel.requests.map(line => line.split(' ').at(-1))).toEqual([
      'DISCOVER', 'OPEN', 'POLL', 'CLOSE', 'QUIT',
    ]);
    expect(channel.requests.every(line => line.length <= 256)).toBe(true);
    expect(channel.terminated).toBe(1);
  });

  it.each([
    ['NONE', { kind: 'none' }],
    ['UNSUPPORTED', { kind: 'unsupported' }],
    ['AMBIGUOUS', { kind: 'ambiguous' }],
    ['REVISION_MISMATCH', { kind: 'unsupported' }],
    ['WRONG_INTERFACE', { kind: 'unsupported' }],
    ['WRONG_USAGE_PAGE', { kind: 'unsupported' }],
    ['WRONG_USAGE', { kind: 'unsupported' }],
    ['INVALID_DESCRIPTOR', { kind: 'unsupported' }],
  ] as const)('maps a sanitized %s discovery result', async (code, expected) => {
    const channel = new FakeChannel();
    channel.responses.set('DISCOVER', code);
    const transport = createTransport(channel);
    await expect(transport.discover()).resolves.toEqual(expected);
    await transport.dispose();
  });

  it('deduplicates concurrent opens', async () => {
    let releaseOpen!: () => void;
    const channel = new FakeChannel();
    channel.delayOpen = new Promise<void>(resolve => { releaseOpen = resolve; });
    const transport = createTransport(channel);
    const first = transport.open();
    const second = transport.open();
    releaseOpen();
    await Promise.all([first, second]);
    expect(channel.requests.filter(line => line.endsWith(' OPEN'))).toHaveLength(1);
    await transport.dispose();
  });

  it('reports a failed native close and terminates the helper', async () => {
    const channel = new FakeChannel();
    const transport = createTransport(channel);
    await transport.open();
    channel.responses.set('CLOSE', 'IO_ERROR');
    await expect(transport.close()).rejects.toMatchObject({ code: 'io-error' });
    expect(channel.terminated).toBe(1);
    await transport.dispose();
  });

  it('terminates a helper that exceeds the watchdog without returning driver details', async () => {
    const channel = new FakeChannel();
    channel.responses.set('POLL', 'CONNECTED');
    channel.exchange = async requestLine => {
      channel.requests.push(requestLine);
      if (requestLine.endsWith(' POLL')) return new Promise<string>(() => undefined);
      const match = /^GHID\/1 (\d+) ([A-Z_]+)$/.exec(requestLine)!;
      return `GHID/1 ${match[1]} ${defaultResponse(match[2]!)}`;
    };
    const transport = createTransport(channel, { watchdogMs: 10 });
    await expect(transport.isConnected()).rejects.toMatchObject({ code: 'helper-timeout' });
    expect(channel.terminated).toBeGreaterThan(0);
  });

  it('normalizes helper crashes and rejects malformed or stale responses', async () => {
    const crashed = new FakeChannel();
    crashed.failure = new Error('private native failure detail');
    const crashTransport = createTransport(crashed);
    await expect(crashTransport.discover()).rejects.toMatchObject({ code: 'helper-crashed' });
    expect(crashTransport.processInfo).toBeUndefined();

    const malformed = new FakeChannel();
    malformed.exchange = async () => 'GHID/1 999 FOUND';
    const malformedTransport = createTransport(malformed);
    await expect(malformedTransport.discover()).rejects.toMatchObject({ code: 'protocol-error' });
    expect(malformed.terminated).toBeGreaterThan(0);
  });

  it('restarts a crashed helper on the next bounded request', async () => {
    const crashed = new FakeChannel();
    crashed.failure = new Error('private native failure detail');
    const recovered = new FakeChannel();
    const channels = [crashed, recovered];
    let launches = 0;
    const transport = new WindowsHidTransport({
      helperPath: 'C:\\validation\\ghoul-hid.exe',
      architecture: 'x64',
      platform: 'win32',
      channelFactory: () => channels[launches++]!,
    });
    await expect(transport.discover()).rejects.toMatchObject({ code: 'helper-crashed' });
    await expect(transport.discover()).resolves.toEqual({ kind: 'supported' });
    expect(launches).toBe(2);
    await transport.dispose();
  });

  it('sends one private report request and parses its 64-byte correlated reply', async () => {
    const channel = new FakeChannel();
    const transport = createTransport(channel);
    const request = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!;
    await transport.open();

    const reply = await transport.transmitOutputReport(request, 200);

    expect(reply).toEqual(request);
    expect(channel.requests).toHaveLength(2);
    expect(channel.requests[1]).toMatch(/^GHID\/1 2 REPORT \d{1,3} [0-9A-F]{128}$/);
    expect(Number(channel.requests[1]!.split(' ')[3])).toBeLessThanOrEqual(200);
    expect(channel.requests[1]!.length).toBeLessThanOrEqual(256);
    await transport.dispose();
  });

  it('propagates a disconnected poll and refuses reports on the invalidated connection', async () => {
    const channel = new FakeChannel();
    const transport = createTransport(channel);
    await transport.open();
    channel.responses.set('POLL', 'DISCONNECTED');

    await expect(transport.isConnected()).resolves.toBe(false);
    const request = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!;
    await expect(transport.transmitOutputReport(request, 200)).rejects.toMatchObject({ code: 'disconnected' });

    expect(channel.requests.filter(line => line.includes(' REPORT '))).toHaveLength(0);
    await transport.dispose();
  });

  it('keeps an in-flight disconnect as an error and terminates the helper without replay', async () => {
    const channel = new FakeChannel();
    const transport = createTransport(channel);
    await transport.open();
    channel.responses.set('REPORT', 'DISCONNECTED');
    const request = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!;

    await expect(transport.transmitOutputReport(request, 200)).rejects.toMatchObject({ code: 'disconnected' });
    await expect(transport.transmitOutputReport(request, 200)).rejects.toMatchObject({ code: 'disconnected' });

    expect(channel.requests.filter(line => line.includes(' REPORT '))).toHaveLength(1);
    expect(channel.terminated).toBe(1);
    await transport.dispose();
  });

  it('propagates pre-submission disconnect certainty and never reuses or replays on the invalidated helper', async () => {
    const oldChannel = new FakeChannel();
    const newChannel = new FakeChannel();
    oldChannel.responses.set('REPORT', 'REPORT_NOT_SUBMITTED');
    let launches = 0;
    const transport = new WindowsHidTransport({
      helperPath: 'C:\\validation\\ghoul-hid.exe',
      architecture: 'x64',
      platform: 'win32',
      watchdogMs: 100,
      channelFactory: () => [oldChannel, newChannel][launches++]!,
    });
    await transport.prepareRgbOperation(deadlineAfter(900));
    const request = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!;

    await expect(transport.transmitOutputReport(request, 200)).rejects.toMatchObject({
      code: 'disconnected', definitelyNotSubmitted: true,
    });
    await expect(transport.transmitOutputReport(request, 200)).rejects.toMatchObject({ code: 'disconnected' });
    expect(oldChannel.requests.filter(line => line.includes(' REPORT '))).toHaveLength(1);
    expect(oldChannel.terminated).toBe(1);

    await transport.prepareRgbOperation(deadlineAfter(900));
    expect(launches).toBe(2);
    expect(newChannel.requests.map(line => line.split(' ').at(-1))).toEqual(['DISCOVER', 'OPEN']);
    expect(newChannel.requests.some(line => line.includes(' REPORT '))).toBe(false);
    await transport.dispose();
  });

  it('restarts the helper and revalidates the collection within the operation budget', async () => {
    let now = 0;
    let launchCount = 0;
    const initialChannel = new FakeChannel();
    const operationChannel = new FakeChannel();
    const transport = new WindowsHidTransport({
      helperPath: 'C:\\validation\\ghoul-hid.exe',
      architecture: 'x64',
      platform: 'win32',
      watchdogMs: 100,
      now: () => now,
      channelFactory: () => {
        launchCount += 1;
        if (launchCount === 1) return initialChannel;
        now += 300;
        return operationChannel;
      },
    });

    await transport.discover();
    await transport.open();
    await transport.prepareRgbOperation(deadlineAfter(500, now));

    expect(now).toBe(300);
    expect(initialChannel.requests.map(line => line.split(' ').at(-1))).toEqual(['DISCOVER', 'OPEN', 'CLOSE', 'QUIT']);
    expect(initialChannel.terminated).toBe(1);
    expect(operationChannel.requests.map(line => line.split(' ').at(-1))).toEqual(['DISCOVER', 'OPEN']);
    expect(transport.processInfo).toMatchObject({ architecture: 'x64', sessionId: 1 });
    await transport.abort();
    expect(operationChannel.terminated).toBe(1);
  });

  it('keeps one prepared helper session across two complete sequential frames', async () => {
    const channel = new FakeChannel();
    const transport = createTransport(channel);
    const frame = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 });
    await transport.prepareRgbOperation(deadlineAfter(1_000));

    for (let frameIndex = 0; frameIndex < 2; frameIndex += 1) {
      for (const report of frame.reports) {
        await transport.transmitOutputReport(report, 200);
      }
    }
    await transport.finishRgbOperation(deadlineAfter(1_000));

    expect(channel.requests.map(line => line.split(' ')[2])).toEqual([
      'DISCOVER', 'OPEN',
      ...Array(14).fill('REPORT'),
      'CLOSE', 'QUIT',
    ]);
    expect(channel.requests.filter(line => line.includes(' REPORT ')).map(line => {
      const encoded = line.split(' ')[4]!;
      return Number.parseInt(encoded.slice(10, 12), 16)
        | (Number.parseInt(encoded.slice(12, 14), 16) << 8);
    })).toEqual([0, 56, 112, 168, 224, 280, 336, 0, 56, 112, 168, 224, 280, 336]);
    expect(channel.terminated).toBe(1);
  });

  it('closes the HID handle and normally terminates without rediscovery inside the remaining deadline', async () => {
    let now = 0;
    const channel = new FakeChannel();
    channel.onExchange = command => {
      if (command === 'CLOSE') now += 40;
      if (command === 'QUIT') now += 30;
      return defaultResponse(command);
    };
    channel.onTerminate = () => { now += 50; };
    const transport = createTransport(channel, { watchdogMs: 100, now: () => now });
    await transport.prepareRgbOperation(deadlineAfter(300, now));

    await transport.finishRgbOperation(deadlineAfter(180, now));

    expect(now).toBe(120);
    expect(channel.requests.map(line => line.split(' ').at(-1))).toEqual(['DISCOVER', 'OPEN', 'CLOSE', 'QUIT']);
    expect(channel.terminated).toBe(1);
    expect(transport.processInfo).toBeUndefined();
  });

  it('terminates the helper and refuses to continue when startup consumes the operation budget', async () => {
    let now = 0;
    const channel = new FakeChannel();
    const transport = new WindowsHidTransport({
      helperPath: 'C:\\validation\\ghoul-hid.exe',
      architecture: 'x64',
      platform: 'win32',
      watchdogMs: 100,
      now: () => now,
      channelFactory: () => {
        now += 201;
        return channel;
      },
    });

    await expect(transport.prepareRgbOperation(deadlineAfter(200, now))).rejects.toMatchObject({ code: 'helper-timeout' });
    await transport.abort();

    expect(channel.requests).toHaveLength(0);
    expect(channel.terminated).toBe(1);
  });

  it('force terminates a helper when normal cleanup misses its deadline', async () => {
    let now = 0;
    const channel = new FakeChannel();
    channel.onTerminate = () => { now += 201; };
    const transport = createTransport(channel, { watchdogMs: 100, now: () => now });
    await transport.prepareRgbOperation(deadlineAfter(500, now));

    await expect(transport.finishRgbOperation(deadlineAfter(200, now))).rejects.toMatchObject({ code: 'helper-timeout' });
    await transport.abort();

    expect(channel.requests.map(line => line.split(' ').at(-1))).toEqual(['DISCOVER', 'OPEN', 'CLOSE', 'QUIT']);
    expect(channel.terminated).toBeGreaterThanOrEqual(1);
  });

  it('escalates a pending graceful process exit to force termination at the deadline', async () => {
    vi.useFakeTimers();
    try {
      let releaseGracefulExit!: () => void;
      const now = 0;
      const channel = new FakeChannel();
      channel.onTerminate = () => new Promise<void>(resolve => { releaseGracefulExit = resolve; });
      channel.onForceTerminate = () => releaseGracefulExit();
      const transport = createTransport(channel, { watchdogMs: 100, now: () => now });
      await transport.prepareRgbOperation(deadlineAfter(500, now));

      const finishing = transport.finishRgbOperation(deadlineAfter(25, now));
      const assertion = expect(finishing).rejects.toMatchObject({ code: 'helper-timeout' });
      await vi.advanceTimersByTimeAsync(25);
      await assertion;

      expect(channel.forceTerminated).toBe(1);
      expect(channel.terminated).toBe(2);
      await transport.abort();
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts time waiting for the serialized HID queue and does not discover after expiry', async () => {
    vi.useFakeTimers();
    try {
      let now = 0;
      let markPollStarted!: () => void;
      let releasePoll!: () => void;
      const pollStarted = new Promise<void>(resolve => { markPollStarted = resolve; });
      const channel = new FakeChannel();
      channel.onExchange = command => {
        if (command !== 'POLL') return defaultResponse(command);
        markPollStarted();
        return new Promise<string>(resolve => { releasePoll = () => resolve(defaultResponse(command)); });
      };
      const transport = createTransport(channel, { now: () => now });
      await transport.open();

      const polling = transport.isConnected();
      await pollStarted;
      const preparing = transport.prepareRgbOperation(deadlineAfter(25, now));
      const timedOut = expect(preparing).rejects.toMatchObject({ code: 'helper-timeout' });
      now = 25;
      await vi.advanceTimersByTimeAsync(25);
      releasePoll();
      await expect(polling).resolves.toBe(true);
      await timedOut;
      expect(channel.terminated).toBe(1);
      expect(channel.requests.map(line => line.split(' ').at(-1))).toEqual(['OPEN', 'POLL']);
      await transport.abort();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not release a timed out operation while prior helper termination is unresolved', async () => {
    vi.useFakeTimers();
    try {
      let releaseTermination!: () => void;
      let now = 0;
      const firstChannel = new FakeChannel();
      firstChannel.onForceTerminate = () => new Promise<void>(resolve => {
        releaseTermination = resolve;
      });
      const secondChannel = new FakeChannel();
      let launches = 0;
      const transport = new WindowsHidTransport({
        helperPath: 'C:\\validation\\ghoul-hid.exe',
        architecture: 'x64',
        platform: 'win32',
        watchdogMs: 100,
        now: () => now,
        channelFactory: () => [firstChannel, secondChannel][launches++]!,
      });
      await transport.open();

      const aborting = transport.abort();
      let settled = false;
      const preparing = transport.prepareRgbOperation(deadlineAfter(50, now)).finally(() => { settled = true; });
      const preparationTimeout = expect(preparing).rejects.toMatchObject({ code: 'helper-timeout' });
      now = 50;
      await vi.advanceTimersByTimeAsync(50);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();

      expect(settled).toBe(false);
      expect(launches).toBe(1);
      releaseTermination();
      await aborting;
      await preparationTimeout;
      expect(launches).toBe(1);
      expect(firstChannel.forceTerminated).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects malformed Output reports before IPC', async () => {
    const channel = new FakeChannel();
    const transport = createTransport(channel);
    await transport.open();
    const invalid = new Uint8Array(64);
    await expect(transport.transmitOutputReport(invalid, 200)).rejects.toMatchObject({ code: 'protocol-error' });
    expect(channel.requests).toHaveLength(1);
    await transport.dispose();
  });

  it('closes the helper after a native report timeout or a malformed reply payload', async () => {
    const timeoutChannel = new FakeChannel();
    timeoutChannel.responses.set('REPORT', 'REPORT_TIMEOUT');
    const timeoutTransport = createTransport(timeoutChannel);
    await timeoutTransport.open();
    const request = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!;
    await expect(timeoutTransport.transmitOutputReport(request, 200)).rejects.toMatchObject({
      code: 'helper-timeout',
    });
    expect(timeoutChannel.terminated).toBe(1);

    const malformedChannel = new FakeChannel();
    malformedChannel.responses.set('REPORT', 'REPORT BAD');
    const malformedTransport = createTransport(malformedChannel);
    await malformedTransport.open();
    await expect(malformedTransport.transmitOutputReport(request, 200)).rejects.toMatchObject({
      code: 'protocol-error',
    });
    expect(malformedChannel.terminated).toBe(1);
  });

  it('enforces its own report watchdog and terminates the blocked helper', async () => {
    vi.useFakeTimers();
    const channel = new FakeChannel();
    channel.exchange = async requestLine => {
      channel.requests.push(requestLine);
      if (requestLine.includes(' REPORT ')) return new Promise<string>(() => undefined);
      const match = /^GHID\/1 (\d+) (.+)$/.exec(requestLine)!;
      const [command, ...args] = match[2]!.split(' ');
      const response = command === 'REPORT' ? `REPORT ${args[1]}` : defaultResponse(command!);
      return `GHID/1 ${match[1]} ${response}`;
    };
    const transport = createTransport(channel, { watchdogMs: 500 });
    await transport.open();
    const request = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!;
    const operation = transport.transmitOutputReport(request, 25);
    const assertion = expect(operation).rejects.toMatchObject({ code: 'helper-timeout' });
    await vi.advanceTimersByTimeAsync(25);
    await assertion;
    expect(channel.terminated).toBeGreaterThan(0);
    vi.useRealTimers();
  });

  it('cancels a blocked native report operation by terminating its helper', async () => {
    const channel = new FakeChannel();
    channel.exchange = async requestLine => {
      channel.requests.push(requestLine);
      if (requestLine.includes(' REPORT ')) return new Promise<string>(() => undefined);
      const match = /^GHID\/1 (\d+) (.+)$/.exec(requestLine)!;
      const [command, ...args] = match[2]!.split(' ');
      const response = command === 'REPORT' ? `REPORT ${args[1]}` : defaultResponse(command!);
      return `GHID/1 ${match[1]} ${response}`;
    };
    const transport = createTransport(channel);
    await transport.open();
    const controller = new AbortController();
    const request = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!;
    const operation = transport.transmitOutputReport(request, 200, controller.signal);
    controller.abort();
    await expect(operation).rejects.toMatchObject({ code: 'cancelled' });
    expect(channel.terminated).toBeGreaterThan(0);
  });

  it('cancels a bounded connection check through the existing helper session', async () => {
    const channel = new FakeChannel();
    let markPollStarted!: () => void;
    const pollStarted = new Promise<void>(resolve => { markPollStarted = resolve; });
    channel.onExchange = command => {
      if (command !== 'POLL') return defaultResponse(command);
      markPollStarted();
      return new Promise<string>(() => undefined);
    };
    const transport = createTransport(channel);
    await transport.open();
    const controller = new AbortController();
    const operation = transport.isConnected(deadlineAfter(500), controller.signal);
    await pollStarted;
    controller.abort();

    await expect(operation).rejects.toMatchObject({ code: 'cancelled' });
    expect(channel.requests.map(line => line.split(' ').at(-1))).toEqual(['OPEN', 'POLL']);
    expect(channel.terminated).toBeGreaterThan(0);
  });

  it('reports when forced helper termination did not release the session', async () => {
    const channel = new FakeChannel();
    channel.onForceTerminate = () => { throw new Error('private termination detail'); };
    const transport = createTransport(channel);
    await transport.open();

    await expect(transport.abort()).rejects.toMatchObject({ code: 'helper-timeout' });
  });

  it('refuses non-Windows or non-x64 runtimes before launching a helper', async () => {
    let launches = 0;
    const channel = new FakeChannel();
    const transport = new WindowsHidTransport({
      helperPath: 'C:\\validation\\ghoul-hid.exe',
      platform: 'linux',
      architecture: 'arm64',
      channelFactory: () => { launches += 1; return channel; },
    });
    await expect(transport.discover()).rejects.toMatchObject({ code: 'helper-unavailable' });
    expect(launches).toBe(0);
  });
});

describe('identity-bound reopen', () => {
  it('fails before opening or sending a report when the rediscovered identity differs', async () => {
    const channel = new FakeChannel();
    channel.responses.set('IDENTITY', `IDENTITY ${'B'.repeat(64)}`);
    const transport = createTransport(channel, { watchdogMs: 500 });
    transport.setIdentityBinding(Buffer.alloc(32, 1), `hmac-sha256:${'a'.repeat(64)}`);
    await expect(transport.prepareRgbOperation(deadlineAfter(1000))).rejects.toMatchObject({ code: 'disconnected' });
    expect(channel.requests.some(line => line.endsWith(' OPEN'))).toBe(false);
    expect(channel.requests.some(line => line.includes(' REPORT '))).toBe(false);
    await transport.dispose();
  });
});
