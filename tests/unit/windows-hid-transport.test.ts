import { describe, expect, it, vi } from 'vitest';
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
  delayOpen: Promise<void> | undefined;
  failure: Error | undefined;

  async exchange(requestLine: string): Promise<string> {
    this.requests.push(requestLine);
    if (this.failure) throw this.failure;
    const match = /^GHID\/1 (\d+) (.+)$/.exec(requestLine);
    if (!match) return 'invalid';
    const [, id, body] = match;
    const [command, ...arguments_] = body!.split(' ');
    this.pendingCommands.add(command!);
    if (command === 'OPEN' && this.delayOpen) await this.delayOpen;
    const result = this.responses.get(command!)
      ?? (command === 'REPORT' ? `REPORT ${arguments_[1]}` : defaultResponse(command!));
    return `GHID/1 ${id} ${result}`;
  }

  async terminate(): Promise<void> {
    this.terminated += 1;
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

function createTransport(channel: FakeChannel, options: { watchdogMs?: number; platform?: NodeJS.Platform } = {}) {
  return new WindowsHidTransport({
    helperPath: 'C:\\validation\\ghoul-hid.exe',
    architecture: 'x64',
    platform: options.platform ?? 'win32',
    watchdogMs: options.watchdogMs ?? 100,
    channelFactory: () => channel,
  });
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
      'DISCOVER', 'OPEN', 'POLL', 'CLOSE', 'CLOSE', 'QUIT',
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
