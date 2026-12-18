import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { access } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  HidDiscoveryResult,
  HidPeripheralTransport,
  PeripheralErrorCode,
} from './types.js';

const IPC_VERSION = 1;
const MAX_IPC_LINE_LENGTH = 256;
const MAX_QUEUED_OPERATIONS = 8;
const MAX_REQUEST_ID = 0xffff_ffff;
const DEFAULT_WATCHDOG_MS = 2_000;
const DEFAULT_HELPER_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../native/ghoul-hid/ghoul-hid.exe',
);

export interface HidHelperRuntimeInfo {
  readonly architecture: 'x64';
  readonly sessionId: number;
}

export interface HidHelperChannel {
  readonly ready: Promise<HidHelperRuntimeInfo>;
  exchange(requestLine: string): Promise<string>;
  terminate(force?: boolean): Promise<void>;
}

export type HidHelperChannelFactory = (helperPath: string) => HidHelperChannel;

export interface WindowsHidTransportOptions {
  readonly helperPath?: string;
  readonly watchdogMs?: number;
  readonly now?: () => number;
  readonly platform?: NodeJS.Platform;
  readonly architecture?: string;
  readonly channelFactory?: HidHelperChannelFactory;
}

class HidTransportError extends Error {
  readonly code: PeripheralErrorCode;
  readonly definitelyNotSubmitted: boolean;

  constructor(code: PeripheralErrorCode, definitelyNotSubmitted = false) {
    super(code);
    this.name = 'HidTransportError';
    this.code = code;
    this.definitelyNotSubmitted = definitelyNotSubmitted;
  }
}

class SpawnedHidHelperChannel implements HidHelperChannel {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly watchdogMs: number;
  private readyResolve!: (info: HidHelperRuntimeInfo) => void;
  private readyReject!: (error: Error) => void;
  private pendingResolve: ((line: string) => void) | undefined;
  private pendingReject: ((error: Error) => void) | undefined;
  private buffer = '';
  private exitError: HidTransportError | undefined;
  private terminating: Promise<void> | undefined;
  private forceTermination: (() => void) | undefined;
  private readySettled = false;

  readonly ready: Promise<HidHelperRuntimeInfo>;

  constructor(helperPath: string, watchdogMs: number) {
    this.watchdogMs = watchdogMs;
    this.ready = new Promise<HidHelperRuntimeInfo>((resolveReady, rejectReady) => {
      this.readyResolve = resolveReady;
      this.readyReject = rejectReady;
    });
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(helperPath, [], {
        cwd: dirname(helperPath),
        env: minimalWindowsEnvironment(),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
      });
    } catch {
      throw new HidTransportError('helper-unavailable');
    }
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stderr.resume();
    child.stdout.on('data', (chunk: string) => this.onData(chunk));
    child.on('error', () => this.fail('helper-crashed'));
    child.on('exit', () => this.fail('helper-crashed'));
    const readyTimer = setTimeout(() => {
      if (this.readySettled) return;
      this.readySettled = true;
      this.readyReject(new HidTransportError('helper-timeout'));
      void this.terminate();
    }, watchdogMs);
    this.ready.finally(() => clearTimeout(readyTimer)).catch(() => undefined);
  }

  async exchange(requestLine: string): Promise<string> {
    if (this.exitError) throw this.exitError;
    if (this.pendingResolve) throw new HidTransportError('protocol-error');
    return new Promise<string>((resolveLine, rejectLine) => {
      this.pendingResolve = resolveLine;
      this.pendingReject = rejectLine;
      this.child.stdin.write(`${requestLine}\n`, error => {
        if (error) this.fail('helper-crashed');
      });
    });
  }

  terminate(force = false): Promise<void> {
    if (this.terminating) {
      if (force) this.forceTermination?.();
      return this.terminating;
    }
    this.terminating = new Promise((resolveTermination, rejectTermination) => {
      if (this.child.exitCode !== null || this.child.signalCode !== null) {
        resolveTermination();
        return;
      }
      let gracefulTimer: NodeJS.Timeout | undefined;
      let finalTimer: NodeJS.Timeout | undefined;
      let settled = false;
      let killRequested = false;
      const clearTimers = (): void => {
        if (gracefulTimer) clearTimeout(gracefulTimer);
        if (finalTimer) clearTimeout(finalTimer);
        gracefulTimer = undefined;
        finalTimer = undefined;
      };
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimers();
        this.forceTermination = undefined;
        resolveTermination();
      };
      this.child.once('exit', finish);
      const killAndWait = (): void => {
        if (this.child.exitCode !== null || this.child.signalCode !== null) return finish();
        if (killRequested) return;
        killRequested = true;
        this.child.kill();
        if (settled) return;
        finalTimer = setTimeout(() => {
          if (this.child.exitCode !== null || this.child.signalCode !== null) return finish();
          if (settled) return;
          settled = true;
          clearTimers();
          this.forceTermination = undefined;
          rejectTermination(new HidTransportError('helper-timeout'));
        }, this.watchdogMs);
      };
      const forceNow = (): void => {
        if (gracefulTimer) clearTimeout(gracefulTimer);
        gracefulTimer = undefined;
        killAndWait();
      };
      this.forceTermination = forceNow;
      if (force) forceNow();
      else gracefulTimer = setTimeout(forceNow, Math.min(this.watchdogMs, 250));
      this.child.stdin.end();
    });
    return this.terminating;
  }

  private onData(chunk: string): void {
    if (chunk.length + this.buffer.length > MAX_IPC_LINE_LENGTH) {
      this.fail('protocol-error');
      return;
    }
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newline + 1);
      if (line.length === 0 || line.length > MAX_IPC_LINE_LENGTH) {
        this.fail('protocol-error');
        return;
      }
      if (!this.readySettled) {
        this.readReady(line);
      } else if (this.pendingResolve) {
        const resolveLine = this.pendingResolve;
        this.pendingResolve = undefined;
        this.pendingReject = undefined;
        resolveLine(line);
      } else {
        this.fail('protocol-error');
        return;
      }
      newline = this.buffer.indexOf('\n');
    }
    if (this.buffer.length > MAX_IPC_LINE_LENGTH) this.fail('protocol-error');
  }

  private readReady(line: string): void {
    const match = new RegExp(`^GHID/${IPC_VERSION} READY X64 (0|[1-9]\\d{0,9})$`).exec(line);
    if (!match) {
      this.readySettled = true;
      this.readyReject(new HidTransportError('protocol-error'));
      void this.terminate();
      return;
    }
    const sessionId = Number(match[1]);
    if (!Number.isSafeInteger(sessionId) || sessionId > MAX_REQUEST_ID) {
      this.readySettled = true;
      this.readyReject(new HidTransportError('protocol-error'));
      void this.terminate();
      return;
    }
    this.readySettled = true;
    this.readyResolve({ architecture: 'x64', sessionId });
  }

  private fail(code: PeripheralErrorCode): void {
    if (this.exitError) return;
    this.exitError = new HidTransportError(code);
    if (!this.readySettled) {
      this.readySettled = true;
      this.readyReject(this.exitError);
    }
    this.pendingReject?.(this.exitError);
    this.pendingResolve = undefined;
    this.pendingReject = undefined;
  }
}

export class WindowsHidTransport implements HidPeripheralTransport {
  private readonly helperPath: string;
  private readonly watchdogMs: number;
  private readonly now: () => number;
  private readonly platform: NodeJS.Platform;
  private readonly architecture: string;
  private readonly channelFactory: HidHelperChannelFactory;
  private readonly verifyHelperExists: boolean;
  private channel: HidHelperChannel | undefined;
  private helperTermination: Promise<void> | undefined;
  private helperTerminationFailed = false;
  private runtimeInfo: HidHelperRuntimeInfo | undefined;
  private channelStart: Promise<HidHelperRuntimeInfo> | undefined;
  private operationTail: Promise<void> = Promise.resolve();
  private queuedOperations = 0;
  private nextRequestId = 1;
  private opened = false;
  private opening: Promise<void> | undefined;
  private closing: Promise<void> | undefined;
  private disposed = false;
  private disposePromise: Promise<void> | undefined;
  private identityKey: Buffer | undefined;
  private expectedIdentity: string | undefined;

  constructor(options: WindowsHidTransportOptions = {}) {
    this.helperPath = options.helperPath ?? DEFAULT_HELPER_PATH;
    this.watchdogMs = options.watchdogMs ?? DEFAULT_WATCHDOG_MS;
    this.now = options.now ?? (() => performance.now());
    this.platform = options.platform ?? process.platform;
    this.architecture = options.architecture ?? process.arch;
    this.channelFactory = options.channelFactory
      ?? (path => new SpawnedHidHelperChannel(path, this.watchdogMs));
    this.verifyHelperExists = options.channelFactory === undefined;
  }

  get processInfo(): HidHelperRuntimeInfo | undefined {
    return this.runtimeInfo;
  }

  setIdentityBinding(key: Buffer, expected?: string): void {
    if (key.length !== 32 || (expected !== undefined && !/^hmac-sha256:[0-9a-f]{64}$/.test(expected))) throw new HidTransportError('protocol-error');
    this.identityKey?.fill(0);
    this.identityKey = Buffer.from(key);
    this.expectedIdentity = expected;
  }

  async identityFingerprint(): Promise<string> {
    if (!this.opened || !this.identityKey) throw new HidTransportError('disconnected');
    return this.serialized(() => this.identityFingerprintInternal());
  }

  private async identityFingerprintInternal(deadline?: number, signal?: AbortSignal): Promise<string> {
    if (!this.identityKey) throw new HidTransportError('protocol-error');
    const command = `IDENTITY ${this.identityKey.toString('hex').toUpperCase()}`;
    const response = deadline === undefined ? await this.commandInternal(command) : await this.commandInternalUntil(command, deadline, signal);
    if (!/^IDENTITY [0-9A-F]{64}$/.test(response)) throw new HidTransportError('protocol-error');
    return `hmac-sha256:${response.slice(9).toLowerCase()}`;
  }

  start(): Promise<HidHelperRuntimeInfo> {
    return this.serialized(() => this.ensureChannel());
  }

  async discover(): Promise<HidDiscoveryResult> {
    const code = await this.command('DISCOVER');
    switch (code) {
      case 'FOUND': return { kind: 'supported' };
      case 'NONE': return { kind: 'none' };
      case 'UNSUPPORTED':
      case 'REVISION_MISMATCH':
      case 'WRONG_INTERFACE':
      case 'WRONG_USAGE_PAGE':
      case 'WRONG_USAGE':
      case 'INVALID_DESCRIPTOR':
        return { kind: 'unsupported' };
      case 'AMBIGUOUS': return { kind: 'ambiguous' };
      default: throw this.errorForResponse(code);
    }
  }

  async open(): Promise<void> {
    if (this.opened) return;
    if (this.opening) return this.opening;
    this.opening = this.command('OPEN').then(code => {
      if (code !== 'OPENED') throw this.errorForResponse(code);
      this.opened = true;
    }).finally(() => {
      this.opening = undefined;
    });
    return this.opening;
  }

  async isConnected(deadlineAt?: number, signal?: AbortSignal): Promise<boolean> {
    let timeoutMs = this.watchdogMs;
    if (deadlineAt !== undefined) {
      const remainingMs = Math.floor(deadlineAt - this.now());
      if (remainingMs < 1) throw new HidTransportError('helper-timeout');
      timeoutMs = Math.min(timeoutMs, remainingMs);
    }
    const code = await this.command('POLL', timeoutMs, signal);
    if (deadlineAt !== undefined) this.assertBeforeDeadline(deadlineAt);
    if (code === 'CONNECTED') return true;
    if (code === 'DISCONNECTED') {
      this.opened = false;
      return false;
    }
    throw this.errorForResponse(code);
  }

  async prepareRgbOperation(deadlineAt: number, signal?: AbortSignal): Promise<void> {
    const timeoutMs = this.operationBudget(deadlineAt);
    const operation = this.serialized(async () => {
      this.remainingMs(deadlineAt);
      if (signal?.aborted) throw new HidTransportError('cancelled');
      await this.terminateHelper(deadlineAt, signal);
      const info = await withWatchdog(
        this.ensureChannel(),
        this.remainingMs(deadlineAt),
        () => this.failChannel(),
        signal,
        () => this.failChannel(),
      );
      if (info.architecture !== 'x64') throw new HidTransportError('helper-unavailable');
      this.assertBeforeDeadline(deadlineAt);

      const discovery = await this.commandInternalUntil('DISCOVER', deadlineAt, signal);
      if (discovery !== 'FOUND') {
        throw discovery === 'NONE' ? new HidTransportError('disconnected') : this.errorForResponse(discovery);
      }
      if (this.expectedIdentity && await this.identityFingerprintInternal(deadlineAt, signal) !== this.expectedIdentity) {
        throw new HidTransportError('disconnected');
      }
      const opened = await this.commandInternalUntil('OPEN', deadlineAt, signal);
      if (opened !== 'OPENED') throw this.errorForResponse(opened);
      this.opened = true;
      this.assertBeforeDeadline(deadlineAt);
    });
    return this.awaitBoundedOperation(operation, timeoutMs, signal);
  }

  async transmitOutputReport(report: Uint8Array, timeoutMs: number, signal?: AbortSignal): Promise<Uint8Array> {
    if (!(report instanceof Uint8Array) || report.byteLength !== 64 || report[0] !== 0x04
        || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 200) {
      throw new HidTransportError('protocol-error');
    }
    if (!this.opened) throw new HidTransportError('disconnected');
    if (signal?.aborted) throw new HidTransportError('cancelled');
    const deadline = this.now() + timeoutMs;

    const operation = this.serialized(async () => {
      this.remainingMs(deadline);
      if (signal?.aborted) throw new HidTransportError('cancelled');
      const remainingBeforeLaunch = this.remainingMs(deadline);
      const info = await withWatchdog(
        this.ensureChannel(),
        remainingBeforeLaunch,
        () => this.failChannel(),
        signal,
        () => this.failChannel(),
      );
      this.assertBeforeDeadline(deadline);
      if (info.architecture !== 'x64') throw new HidTransportError('helper-unavailable');
      if (!this.opened) throw new HidTransportError('disconnected');
      const hexReport = Buffer.from(report).toString('hex').toUpperCase();
      const remainingMs = this.remainingMs(deadline);
      const response = await this.commandInternal(`REPORT ${remainingMs} ${hexReport}`, false, remainingMs, signal);
      if (this.now() >= deadline) {
        this.failChannel();
        throw new HidTransportError('helper-timeout');
      }
      if (!response.startsWith('REPORT ')) {
        const error = this.errorForResponse(response);
        this.failChannel(true);
        throw error;
      }
      const encodedReply = response.slice('REPORT '.length);
      if (!/^[0-9A-F]{128}$/.test(encodedReply)) {
        this.failChannel(true);
        throw new HidTransportError('protocol-error');
      }
      return Uint8Array.from(Buffer.from(encodedReply, 'hex'));
    });
    return this.awaitBoundedOperation(operation, timeoutMs, signal);
  }

  async finishRgbOperation(deadlineAt: number, signal?: AbortSignal): Promise<void> {
    const timeoutMs = this.operationBudget(deadlineAt);
    const operation = this.serialized(() => {
      this.remainingMs(deadlineAt);
      if (signal?.aborted) throw new HidTransportError('cancelled');
      return this.terminateHelper(deadlineAt, signal);
    });
    return this.awaitBoundedOperation(operation, timeoutMs, signal, true);
  }

  async close(): Promise<void> {
    if (this.closing) return this.closing;
    if (!this.channel) {
      this.opened = false;
      return;
    }
    this.closing = this.command('CLOSE').then(code => {
      if (code !== 'CLOSED' && code !== 'DISCONNECTED') throw this.errorForResponse(code);
      this.opened = false;
    }).catch(error => {
      this.failChannel();
      throw error;
    }).finally(() => {
      this.closing = undefined;
    });
    return this.closing;
  }

  async abort(): Promise<void> {
    this.failChannel();
    try {
      await this.helperTermination;
    } catch {
      throw new HidTransportError('helper-timeout');
    }
    this.opened = false;
  }

  async dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposePromise = this.serialized(async () => {
      try {
        await this.terminateHelper(this.now() + (this.watchdogMs * 2));
      } catch {
        // Terminating the helper deterministically releases any HID handle and mutex.
      } finally {
        this.disposed = true;
        this.identityKey?.fill(0);
        this.identityKey = undefined;
        this.expectedIdentity = undefined;
      }
    });
    return this.disposePromise;
  }

  private command(command: string, timeoutMs = this.watchdogMs, signal?: AbortSignal): Promise<string> {
    return this.serialized(() => this.commandInternal(command, false, timeoutMs, signal));
  }

  private async commandInternal(
    command: string,
    allowDisposed = false,
    timeoutMs = this.watchdogMs,
    signal?: AbortSignal,
  ): Promise<string> {
    const deadline = this.now() + timeoutMs;
    try {
      const info = await withWatchdog(
        this.ensureChannel(allowDisposed),
        this.remainingMs(deadline),
        () => this.failChannel(),
        signal,
        () => this.failChannel(),
      );
      this.assertBeforeDeadline(deadline);
      if (info.architecture !== 'x64') throw new HidTransportError('helper-unavailable');
      if (signal?.aborted) throw new HidTransportError('cancelled');
      const requestId = this.nextRequestId;
      this.nextRequestId = requestId >= MAX_REQUEST_ID ? 1 : requestId + 1;
      const request = `GHID/${IPC_VERSION} ${requestId} ${command}`;
      const channel = this.channel;
      if (!channel) throw new HidTransportError('helper-crashed');
      const responseLine = await withWatchdog(
        channel.exchange(request),
        this.remainingMs(deadline),
        () => this.failChannel(),
        signal,
        () => this.failChannel(),
      );
      this.assertBeforeDeadline(deadline);
      const match = new RegExp(`^GHID/${IPC_VERSION} ${requestId} ([A-Z_]+(?: [0-9A-F]+)?)$`).exec(responseLine);
      if (!match) {
        this.failChannel();
        throw new HidTransportError('protocol-error');
      }
      return match[1]!;
    } catch (error) {
      const code = error instanceof HidTransportError ? error.code : 'helper-crashed';
      if (code !== 'helper-timeout') this.failChannel();
      throw new HidTransportError(code);
    }
  }

  private async commandInternalUntil(
    command: string,
    deadline: number,
    signal?: AbortSignal,
  ): Promise<string> {
    const response = await this.commandInternal(command, false, this.remainingMs(deadline), signal);
    this.assertBeforeDeadline(deadline);
    return response;
  }

  private async terminateHelper(deadline: number, signal?: AbortSignal): Promise<void> {
    const channel = this.channel;
    if (!channel) {
      const termination = this.helperTermination;
      if (termination) {
        try {
          await withWatchdog(
            termination,
            this.remainingMs(deadline),
            () => this.failChannel(true),
            signal,
            () => this.failChannel(true),
          );
        } catch (error) {
          await termination.catch(() => undefined);
          throw error;
        }
      }
      this.opened = false;
      this.assertBeforeDeadline(deadline);
      return;
    }

    try {
      if (this.opened) {
        const closeCode = await this.commandInternalUntil('CLOSE', deadline, signal);
        if (closeCode !== 'CLOSED' && closeCode !== 'DISCONNECTED') {
          throw this.errorForResponse(closeCode);
        }
        this.opened = false;
      }

      const quitCode = await this.commandInternalUntil('QUIT', deadline, signal);
      if (quitCode !== 'BYE') throw this.errorForResponse(quitCode);

      await withWatchdog(
        channel.terminate(),
        this.remainingMs(deadline),
        () => this.failChannel(true),
        signal,
        () => this.failChannel(true),
      );
      this.assertBeforeDeadline(deadline);
      this.clearTerminatedChannel(channel);
    } catch (error) {
      this.failChannel(true);
      await this.helperTermination?.catch(() => undefined);
      throw error instanceof HidTransportError ? error : new HidTransportError('helper-crashed');
    }
  }

  private clearTerminatedChannel(channel: HidHelperChannel): void {
    if (this.channel === channel) this.channel = undefined;
    this.runtimeInfo = undefined;
    this.channelStart = undefined;
    this.opened = false;
  }

  private remainingMs(deadline: number): number {
    const remainingMs = Math.floor(deadline - this.now());
    if (remainingMs < 1) {
      this.failChannel();
      throw new HidTransportError('helper-timeout');
    }
    return remainingMs;
  }

  private operationBudget(deadlineAt: number): number {
    if (!Number.isFinite(deadlineAt)) throw new HidTransportError('protocol-error');
    const remainingMs = deadlineAt - this.now();
    if (remainingMs > 1_000) throw new HidTransportError('protocol-error');
    if (remainingMs < 1) {
      this.failChannel();
      throw new HidTransportError('helper-timeout');
    }
    return Math.floor(remainingMs);
  }

  private assertBeforeDeadline(deadline: number): void {
    if (this.now() >= deadline) {
      this.failChannel();
      throw new HidTransportError('helper-timeout');
    }
  }

  private async awaitBoundedOperation<T>(
    operation: Promise<T>,
    timeoutMs: number,
    signal?: AbortSignal,
    forceOnFailure = false,
  ): Promise<T> {
    try {
      return await withWatchdog(
        operation,
        timeoutMs,
        () => this.failChannel(forceOnFailure),
        signal,
        () => this.failChannel(forceOnFailure),
      );
    } catch (error) {
      await this.helperTermination?.catch(() => undefined);
      await operation.catch(() => undefined);
      throw error;
    }
  }

  private async ensureChannel(allowDisposed = false): Promise<HidHelperRuntimeInfo> {
    if (this.disposed && !allowDisposed) throw new HidTransportError('helper-unavailable');
    if (this.platform !== 'win32' || this.architecture !== 'x64' || !isAbsolute(this.helperPath)) {
      throw new HidTransportError('helper-unavailable');
    }
    await this.helperTermination;
    if (this.helperTerminationFailed) throw new HidTransportError('helper-crashed');
    if (this.channelStart) return this.channelStart;
    this.channelStart = (async () => {
      if (!this.channel) {
        if (this.verifyHelperExists) {
          try {
            await access(this.helperPath);
          } catch {
            throw new HidTransportError('helper-unavailable');
          }
        }
        this.channel = this.channelFactory(this.helperPath);
      }
      const channel = this.channel;
      if (!channel) throw new HidTransportError('helper-unavailable');
      const info = await withWatchdog(
        channel.ready,
        this.watchdogMs,
        () => this.failChannel(),
      );
      this.runtimeInfo = info;
      return info;
    })().catch(error => {
      this.channelStart = undefined;
      const code = error instanceof HidTransportError ? error.code : 'helper-crashed';
      this.failChannel();
      throw new HidTransportError(code);
    });
    return this.channelStart;
  }

  private failChannel(force = true): void {
    const channel = this.channel;
    this.channel = undefined;
    this.runtimeInfo = undefined;
    this.channelStart = undefined;
    this.opened = false;
    if (channel) {
      const termination = channel.terminate(force).catch(() => {
        this.helperTerminationFailed = true;
        throw new HidTransportError('helper-timeout');
      });
      const tracked = termination.finally(() => {
        if (this.helperTermination === tracked) this.helperTermination = undefined;
      });
      this.helperTermination = tracked;
      void tracked.catch(() => undefined);
    }
  }

  private errorForResponse(code: string): HidTransportError {
    switch (code) {
      case 'BUSY': return new HidTransportError('busy');
      case 'ACCESS_DENIED': return new HidTransportError('access-denied');
      case 'DISCONNECTED': return new HidTransportError('disconnected');
      case 'REPORT_NOT_SUBMITTED': return new HidTransportError('disconnected', true);
      case 'AMBIGUOUS': return new HidTransportError('ambiguous-device');
      case 'UNSUPPORTED': return new HidTransportError('io-error');
      case 'IO_ERROR': return new HidTransportError('io-error');
      case 'PROTOCOL_ERROR': return new HidTransportError('protocol-error');
      case 'REPORT_TIMEOUT': return new HidTransportError('helper-timeout');
      case 'REPORT_ERROR': return new HidTransportError('io-error');
      default: return new HidTransportError('protocol-error');
    }
  }

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    if (this.queuedOperations >= MAX_QUEUED_OPERATIONS) {
      return Promise.reject(new HidTransportError('busy'));
    }
    this.queuedOperations += 1;
    const result = this.operationTail.then(operation, operation);
    this.operationTail = result.then(() => {
      this.queuedOperations -= 1;
    }, () => {
      this.queuedOperations -= 1;
    });
    return result;
  }
}

function minimalWindowsEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const key of ['SystemRoot', 'WINDIR']) {
    const value = process.env[key];
    if (value) environment[key] = value;
  }
  return environment;
}

async function withWatchdog<T>(
  operation: Promise<T>,
  timeoutMs: number,
  onTimeout: () => void,
  signal?: AbortSignal,
  onAbort?: () => void,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let abortHandler: (() => void) | undefined;
  try {
    const bounded = new Promise<T>((resolveOperation, rejectOperation) => {
      if (signal?.aborted) {
        onAbort?.();
        rejectOperation(new HidTransportError('cancelled'));
        return;
      }
      if (signal) {
        abortHandler = () => {
          onAbort?.();
          rejectOperation(new HidTransportError('cancelled'));
        };
        signal.addEventListener('abort', abortHandler, { once: true });
      }
      timer = setTimeout(() => {
        onTimeout();
        rejectOperation(new HidTransportError('helper-timeout'));
      }, timeoutMs);
      operation.then(resolveOperation, rejectOperation);
    });
    return await bounded;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && abortHandler) signal.removeEventListener('abort', abortHandler);
  }
}

