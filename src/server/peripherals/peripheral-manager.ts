import { performance } from 'node:perf_hooks';
import {
  buildGhoulMk2RgbFrame,
  GhoulMk2ProtocolError,
  GhoulMk2FrameReplyValidator,
  normalizeGhoulMk2Rgb,
  validateGhoulMk2Rgb,
  type GhoulMk2Rgb,
} from './ghoul-mk2-protocol.js';
import {
  GHOUL_MK2_METADATA,
  toPeripheralErrorCode,
  type HidPeripheralTransport,
  type PeripheralErrorCode,
  type PeripheralSnapshot,
  type PeripheralState,
} from './types.js';

export type KeyboardRgbOperationState =
  | 'requested'
  | 'pending'
  | 'transmitting'
  | 'acknowledged'
  | 'failed'
  | 'superseded'
  | 'cancelled'
  | 'uncertain';

export type KeyboardRgbOperationError =
  | 'invalid-rgb'
  | 'unsupported-rgb'
  | 'disconnected'
  | 'cancelled'
  | 'shutdown'
  | 'stale-generation'
  | 'overall-timeout'
  | 'report-timeout'
  | 'protocol-error'
  | 'device-rejected'
  | 'helper-crashed'
  | 'helper-timeout'
  | 'busy'
  | 'io-error';

export interface KeyboardRgbOperationResult {
  readonly id: string;
  readonly generation: number;
  readonly state: KeyboardRgbOperationState;
  readonly requestedRgb: GhoulMk2Rgb | null;
  readonly encodedRgb: GhoulMk2Rgb | null;
  readonly acknowledgedReports: number;
  readonly acknowledgement: 'none' | 'partial' | 'complete';
  readonly observedRgb: null;
  readonly errorCode: KeyboardRgbOperationError | null;
}

export interface PeripheralManagerOptions {
  readonly transport: HidPeripheralTransport;
  readonly pollIntervalMs?: number;
  readonly onStateChange?: (snapshot: PeripheralSnapshot) => void;
  readonly onRgbOperationChange?: (result: KeyboardRgbOperationResult) => void;
  readonly now?: () => number;
  readonly idFactory?: () => string;
}

export interface ApplyTemporaryRgbOptions {
  readonly signal?: AbortSignal;
}

export const GHOUL_MK2_RGB_OPERATION_DEADLINE_MS = 1_000;
export const GHOUL_MK2_RGB_REPORT_DEADLINE_MS = 200;

const DEFAULT_POLL_INTERVAL_MS = 1_500;

interface PendingRgbOperation {
  readonly id: string;
  readonly generation: number;
  readonly requestedRgb: GhoulMk2Rgb | null;
  readonly frame: ReturnType<typeof buildGhoulMk2RgbFrame>;
  readonly resolve: (result: KeyboardRgbOperationResult) => void;
  state: KeyboardRgbOperationState;
  acknowledgedReports: number;
  reportsSubmitted: number;
  errorCode: KeyboardRgbOperationError | null;
  controller: AbortController | undefined;
  externalSignal: AbortSignal | undefined;
  externalAbort: (() => void) | undefined;
  settled: boolean;
}

export class PeripheralManager {
  private readonly transport: HidPeripheralTransport;
  private readonly pollIntervalMs: number;
  private readonly onStateChange: ((snapshot: PeripheralSnapshot) => void) | undefined;
  private readonly onRgbOperationChange: ((result: KeyboardRgbOperationResult) => void) | undefined;
  private readonly now: () => number;
  private readonly idFactory: (() => string) | undefined;
  private currentState: PeripheralState = 'disconnected';
  private generation = 0;
  private currentError: PeripheralErrorCode | null = null;
  private started = false;
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;
  private cycle: Promise<void> | undefined;
  private stopPromise: Promise<void> | undefined;
  private activeOperation: PendingRgbOperation | undefined;
  private activeTask: Promise<void> | undefined;
  private pendingOperation: PendingRgbOperation | undefined;
  private nextOperationId = 1;
  private hasConnected = false;

  constructor(options: PeripheralManagerOptions) {
    this.transport = options.transport;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.onStateChange = options.onStateChange;
    this.onRgbOperationChange = options.onRgbOperationChange;
    this.now = options.now ?? (() => performance.now());
    this.idFactory = options.idFactory;
  }

  get snapshot(): PeripheralSnapshot {
    return {
      state: this.currentState,
      generation: this.generation,
      device: this.currentState === 'connected' ? GHOUL_MK2_METADATA : null,
      error: this.currentError,
    };
  }

  async start(): Promise<void> {
    if (this.stopped) throw new Error('PeripheralManager has been stopped');
    if (this.started) return this.cycle;
    this.started = true;
    await this.runCycle();
    if (!this.stopped) {
      this.timer = setInterval(() => {
        void this.runCycle().catch(() => undefined);
      }, this.pollIntervalMs);
      this.timer.unref();
    }
  }

  async pollNow(): Promise<void> {
    if (!this.started || this.stopped || this.activeOperation) return;
    await this.runCycle();
  }

  applyTemporaryRgb(
    value: unknown,
    options: ApplyTemporaryRgbOptions = {},
  ): Promise<KeyboardRgbOperationResult> {
    const id = this.idFactory?.() ?? `ghoul-rgb-${this.nextOperationId++}`;
    const generation = this.generation;
    let resolve!: (result: KeyboardRgbOperationResult) => void;
    const promise = new Promise<KeyboardRgbOperationResult>(resolveResult => {
      resolve = resolveResult;
    });

    let requestedRgb: GhoulMk2Rgb;
    try {
      requestedRgb = normalizeGhoulMk2Rgb(value);
    } catch (error) {
      const operation = this.invalidOperation(id, generation, null, resolve);
      this.notifyOperation(operation);
      this.finishOperation(operation, 'failed', protocolOperationError(error));
      return promise;
    }

    let frame: ReturnType<typeof buildGhoulMk2RgbFrame>;
    try {
      validateGhoulMk2Rgb(requestedRgb);
      frame = buildGhoulMk2RgbFrame(requestedRgb);
    } catch (error) {
      const operation = this.invalidOperation(id, generation, requestedRgb, resolve);
      this.notifyOperation(operation);
      this.finishOperation(operation, 'failed', protocolOperationError(error));
      return promise;
    }

    const operation: PendingRgbOperation = {
      id,
      generation,
      requestedRgb,
      frame,
      resolve,
      state: 'requested',
      acknowledgedReports: 0,
      reportsSubmitted: 0,
      errorCode: null,
      controller: undefined,
      externalSignal: options.signal,
      externalAbort: undefined,
      settled: false,
    };
    this.notifyOperation(operation);

    if (this.stopped) {
      this.finishOperation(operation, 'failed', 'shutdown');
      return promise;
    }
    if (!this.started || this.currentState !== 'connected') {
      this.finishOperation(operation, 'failed', 'disconnected');
      return promise;
    }
    if (options.signal?.aborted) {
      this.finishOperation(operation, 'cancelled', 'cancelled');
      return promise;
    }

    if (options.signal) {
      operation.externalAbort = () => {
        if (operation.state === 'pending' && this.pendingOperation === operation) {
          this.pendingOperation = undefined;
          this.finishOperation(operation, 'cancelled', 'cancelled');
        } else if (this.activeOperation === operation) {
          operation.controller?.abort();
        }
      };
      options.signal.addEventListener('abort', operation.externalAbort, { once: true });
    }

    if (this.pendingOperation) {
      this.finishOperation(this.pendingOperation, 'superseded', null);
      this.pendingOperation = undefined;
    }
    operation.state = 'pending';
    this.pendingOperation = operation;
    this.notifyOperation(operation);
    this.pumpQueue();
    return promise;
  }

  async stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    this.stopPromise = this.stopInternal();
    return this.stopPromise;
  }

  private async stopInternal(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    if (this.pendingOperation) {
      this.finishOperation(this.pendingOperation, 'cancelled', 'shutdown');
      this.pendingOperation = undefined;
    }
    this.activeOperation?.controller?.abort();
    await this.cycle?.catch(() => undefined);
    await this.activeTask?.catch(() => undefined);
    if (this.currentState === 'connected') {
      this.transition('disconnecting');
      this.generation += 1;
    }
    try {
      await this.transport.close();
    } catch {
      // The helper process closes its OS handles when it exits.
    }
    try {
      await this.transport.dispose();
    } catch {
      // Peripheral cleanup failure cannot affect application shutdown or lamp service.
    }
    this.currentError = null;
    this.transition('disconnected');
  }

  private runCycle(): Promise<void> {
    if (this.cycle) return this.cycle;
    if (this.stopped || this.activeOperation) return Promise.resolve();
    this.cycle = this.reconcile().finally(() => {
      this.cycle = undefined;
    });
    return this.cycle;
  }

  private async reconcile(): Promise<void> {
    if (this.stopped || this.activeOperation) return;

    if (this.currentState === 'connected') {
      try {
        if (await this.transport.isConnected()) return;
        this.transition('disconnecting');
        await this.transport.close();
        this.generation += 1;
        this.currentError = null;
        this.transition('reconnecting');
      } catch (error) {
        await this.failAndReset(error);
        return;
      }
    }

    await this.discoverAndOpen(this.hasConnected);
  }

  private async discoverAndOpen(wasConnected: boolean): Promise<void> {
    if (this.stopped) return;
    this.transition(wasConnected ? 'reconnecting' : 'discovering');
    this.currentError = null;

    let discovery;
    try {
      discovery = await this.transport.discover();
    } catch (error) {
      await this.failAndReset(error);
      return;
    }

    if (this.stopped) return;
    if (discovery.kind === 'none') {
      this.transition(wasConnected ? 'reconnecting' : 'disconnected');
      return;
    }
    if (discovery.kind === 'unsupported') {
      this.transition('unsupported');
      return;
    }
    if (discovery.kind === 'ambiguous') {
      this.currentError = 'ambiguous-device';
      this.transition('error');
      return;
    }

    this.transition('available');
    this.transition('connecting');
    this.generation += 1;
    try {
      await this.transport.open();
      if (this.stopped) {
        await this.transport.close();
        return;
      }
      this.currentError = null;
      this.hasConnected = true;
      this.transition('connected');
    } catch (error) {
      this.currentError = toPeripheralErrorCode(error);
      this.transition('error');
      try {
        await this.transport.close();
      } catch {
        // Keep native cleanup failures away from the lamp service.
      }
    }
  }

  private pumpQueue(): void {
    if (this.stopped || this.activeOperation || !this.pendingOperation) return;
    const operation = this.pendingOperation;
    this.pendingOperation = undefined;
    this.activeOperation = operation;
    this.activeTask = this.executeOperation(operation).finally(() => {
      if (this.activeOperation === operation) this.activeOperation = undefined;
      this.activeTask = undefined;
      this.pumpQueue();
    });
  }

  private async executeOperation(operation: PendingRgbOperation): Promise<void> {
    if (operation.generation !== this.generation || this.currentState !== 'connected') {
      this.finishOperation(operation, 'failed', 'stale-generation');
      return;
    }

    const controller = new AbortController();
    operation.controller = controller;
    operation.state = 'transmitting';
    this.notifyOperation(operation);
    const operationDeadline = this.now() + GHOUL_MK2_RGB_OPERATION_DEADLINE_MS;
    const replyValidator = new GhoulMk2FrameReplyValidator();

    try {
      for (const report of operation.frame.reports) {
        if (controller.signal.aborted) throw operationFailure('cancelled');
        if (operation.generation !== this.generation || this.currentState !== 'connected') {
          throw operationFailure('stale-generation');
        }

        const startedAt = this.now();
        const remainingOperationMs = operationDeadline - startedAt;
        const reportBudgetMs = Math.min(GHOUL_MK2_RGB_REPORT_DEADLINE_MS, remainingOperationMs);
        const timeoutMs = Math.floor(reportBudgetMs);
        if (timeoutMs < 1) {
          throw operationFailure(operation.reportsSubmitted === 0 ? 'overall-timeout' : 'report-timeout');
        }
        const reportDeadline = startedAt + reportBudgetMs;

        // Count before IPC submission: cancellation can race the native Output call.
        operation.reportsSubmitted += 1;
        const reply = await this.transport.transmitOutputReport(report, timeoutMs, controller.signal);
        if (this.now() >= reportDeadline || this.now() >= operationDeadline) {
          throw operationFailure('report-timeout');
        }
        if (operation.generation !== this.generation || this.currentState !== 'connected') {
          throw operationFailure('stale-generation');
        }
        replyValidator.accept(report, reply);
        if (this.now() >= reportDeadline || this.now() >= operationDeadline) {
          throw operationFailure('report-timeout');
        }
        operation.acknowledgedReports += 1;
        this.notifyOperation(operation);
      }

      if (!replyValidator.complete) throw operationFailure('protocol-error');
      operation.state = 'acknowledged';
      this.notifyOperation(operation);
      await this.releaseFrameHandle(operation);
      this.finishOperation(operation, 'acknowledged', null);
    } catch (error) {
      const errorCode = operationError(error);
      const cancelledBeforeDelivery = errorCode === 'cancelled' && operation.reportsSubmitted === 0;
      const definitelyRejected = errorCode === 'device-rejected';
      const terminalState: KeyboardRgbOperationState = cancelledBeforeDelivery
        ? 'cancelled'
        : operation.reportsSubmitted > 0 && !definitelyRejected ? 'uncertain' : 'failed';

      if (operation.reportsSubmitted > 0 || errorCode !== 'cancelled') {
        await this.invalidateConnection(operation, error);
      }
      this.finishOperation(operation, terminalState, errorCode);
    }
  }

  private async releaseFrameHandle(operation: PendingRgbOperation): Promise<void> {
    if (this.stopped || operation.generation !== this.generation
        || this.currentState !== 'connected' || this.pendingOperation) return;

    this.transition('disconnecting');
    try {
      await this.transport.close();
    } catch (error) {
      await this.invalidateConnection(operation, error);
      return;
    }

    this.generation += 1;
    this.currentError = null;
    this.transition('reconnecting');
    await this.discoverAndOpen(true);
  }

  private async invalidateConnection(
    operation: PendingRgbOperation,
    error: unknown,
  ): Promise<void> {
    if (operation.generation === this.generation) {
      if (this.currentState === 'connected') this.transition('disconnecting');
      this.generation += 1;
    }
    const peripheralCode = toPeripheralErrorCode(error);
    this.currentError = peripheralCode;
    try {
      await this.transport.abort();
    } catch {
      // The transport owns helper termination and handle cleanup.
    }
    if (!this.stopped) this.transition('error');
  }

  private async failAndReset(error: unknown): Promise<void> {
    this.currentError = toPeripheralErrorCode(error);
    if (this.currentState === 'connected') this.generation += 1;
    this.transition('error');
    try {
      await this.transport.close();
    } catch {
      // The helper process owns the OS handle and closes it when it exits.
    }
  }

  private invalidOperation(
    id: string,
    generation: number,
    requestedRgb: GhoulMk2Rgb | null,
    resolve: (result: KeyboardRgbOperationResult) => void,
  ): PendingRgbOperation {
    return {
      id,
      generation,
      requestedRgb,
      frame: {
        requestedRgb: requestedRgb ?? Object.freeze({ r: 0, g: 0, b: 0 }),
        encodedRgb: requestedRgb ?? Object.freeze({ r: 0, g: 0, b: 0 }),
        bytes: new Uint8Array(),
        reports: [],
      },
      resolve,
      state: 'requested',
      acknowledgedReports: 0,
      reportsSubmitted: 0,
      errorCode: null,
      controller: undefined,
      externalSignal: undefined,
      externalAbort: undefined,
      settled: false,
    };
  }

  private finishOperation(
    operation: PendingRgbOperation,
    state: KeyboardRgbOperationState,
    errorCode: KeyboardRgbOperationError | null,
  ): void {
    if (operation.settled) return;
    const changed = operation.state !== state || operation.errorCode !== errorCode;
    operation.state = state;
    operation.errorCode = errorCode;
    operation.settled = state === 'acknowledged' || state === 'failed'
      || state === 'superseded' || state === 'cancelled' || state === 'uncertain';
    if (changed) this.notifyOperation(operation);
    if (operation.settled) {
      if (operation.externalSignal && operation.externalAbort) {
        operation.externalSignal.removeEventListener('abort', operation.externalAbort);
      }
      operation.resolve(this.operationSnapshot(operation));
    }
  }

  private operationSnapshot(operation: PendingRgbOperation): KeyboardRgbOperationResult {
    return Object.freeze({
      id: operation.id,
      generation: operation.generation,
      state: operation.state,
      requestedRgb: operation.requestedRgb,
      encodedRgb: operation.requestedRgb === null || operation.errorCode === 'unsupported-rgb'
        || operation.errorCode === 'invalid-rgb' ? null : operation.frame.encodedRgb,
      acknowledgedReports: operation.acknowledgedReports,
      acknowledgement: operation.acknowledgedReports === 0 ? 'none'
        : operation.acknowledgedReports === operation.frame.reports.length ? 'complete' : 'partial',
      observedRgb: null,
      errorCode: operation.errorCode,
    });
  }

  private notifyOperation(operation: PendingRgbOperation): void {
    try {
      this.onRgbOperationChange?.(this.operationSnapshot(operation));
    } catch {
      // Observers cannot change queue ordering, USB output, or command results.
    }
  }

  private transition(state: PeripheralState): void {
    if (this.currentState === state) return;
    this.currentState = state;
    const snapshot = this.snapshot;
    try {
      this.onStateChange?.(snapshot);
    } catch {
      // Observers cannot change discovery, ownership, or cleanup behavior.
    }
  }
}

function protocolOperationError(error: unknown): KeyboardRgbOperationError {
  if (error instanceof GhoulMk2ProtocolError) {
    return error.code === 'invalid-rgb' ? 'invalid-rgb'
      : error.code === 'unsupported-rgb' ? 'unsupported-rgb'
        : 'protocol-error';
  }
  return 'invalid-rgb';
}

function operationError(error: unknown): KeyboardRgbOperationError {
  if (error instanceof GhoulMk2ProtocolError) {
    if (error.code === 'device-rejected') return 'device-rejected';
    return 'protocol-error';
  }
  if (error && typeof error === 'object' && 'code' in error) {
    const code = error.code;
    if (code === 'cancelled') return 'cancelled';
    if (code === 'helper-timeout') return 'report-timeout';
    if (code === 'helper-crashed') return 'helper-crashed';
    if (code === 'protocol-error') return 'protocol-error';
    if (code === 'busy') return 'busy';
    if (code === 'disconnected') return 'disconnected';
    if (code === 'stale-generation') return 'stale-generation';
    if (code === 'overall-timeout') return 'overall-timeout';
    if (code === 'report-timeout') return 'report-timeout';
    if (code === 'device-rejected') return 'device-rejected';
    if (code === 'shutdown') return 'shutdown';
  }
  return 'io-error';
}

function operationFailure(code: KeyboardRgbOperationError): Error & { code: KeyboardRgbOperationError } {
  return Object.assign(new Error(code), { code });
}
