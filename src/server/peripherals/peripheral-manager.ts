import { performance } from 'node:perf_hooks';
import { GhoulMk2EffectFrame } from './ghoul-mk2-effects.js';
import { GhoulMk2RainbowFrame } from './ghoul-mk2-rainbow.js';
import type { PeripheralCapabilities } from '../../shared/contracts.js';
import { ghoulMk2Capabilities, peripheralSupportsRgb } from '../../shared/capabilities.js';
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

export type KeyboardRgbOperationStage =
  | 'queue'
  | 'identity-preparation'
  | 'report-transmission'
  | 'cleanup'
  | 'complete';

export type KeyboardRgbDelivery = 'not-sent' | 'partial' | 'uncertain' | 'acknowledged' | 'rejected';

export interface KeyboardRgbOperationResult {
  readonly id: string;
  readonly generation: number;
  readonly state: KeyboardRgbOperationState;
  readonly requestedRgb: GhoulMk2Rgb | null;
  readonly encodedRgb: GhoulMk2Rgb | null;
  readonly stage: KeyboardRgbOperationStage;
  readonly failureStage: KeyboardRgbOperationStage | null;
  readonly reportsSubmitted: number;
  readonly acknowledgedReports: number;
  readonly delivery: KeyboardRgbDelivery;
  readonly acknowledgement: 'none' | 'partial' | 'complete';
  readonly observedRgb: null;
  readonly errorCode: KeyboardRgbOperationError | null;
}

export interface ContinuousRgbSafetyConfiguration {
  readonly maxOperationDurationMs: number;
  readonly maxFrames: number;
  readonly frameSchedulingIntervalMs: number;
  readonly sustained?: boolean;
}

export type ContinuousRgbOperationState =
  | 'running'
  | 'succeeded'
  | 'cancelled'
  | 'failed'
  | 'uncertain';

export type ContinuousRgbStopReason =
  | 'duration-limit'
  | 'frame-limit'
  | 'insufficient-time'
  | 'cancelled'
  | 'disconnect'
  | 'shutdown'
  | 'failure'
  | 'uncertain-delivery';

export interface ContinuousRgbOperationResult {
  readonly id: string;
  readonly generation: number;
  readonly state: ContinuousRgbOperationState;
  readonly requestedRgb: GhoulMk2Rgb | null;
  readonly encodedRgb: GhoulMk2Rgb | null;
  readonly framesAttempted: number;
  readonly framesAcknowledged: number;
  readonly reportsAcknowledged: number;
  readonly metrics?: import('../../shared/contracts.js').KeyboardLightingSessionMetrics;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly transmissionEndedAt: string | null;
  readonly cleanupCompletedAt: string | null;
  readonly actualElapsedDurationMs: number;
  readonly transmissionElapsedDurationMs: number;
  readonly cancellationReason: 'requested' | 'shutdown' | null;
  readonly disconnectOrShutdownReason: 'disconnect' | 'shutdown' | null;
  readonly stopReason: ContinuousRgbStopReason | null;
  readonly physicalObservation: string | null;
  readonly errorCode: KeyboardRgbOperationError | 'configuration-required' | 'invalid-configuration' | null;
}

export interface PeripheralManagerOptions {
  readonly transport: HidPeripheralTransport;
  readonly pollIntervalMs?: number;
  readonly onStateChange?: (snapshot: PeripheralSnapshot) => void;
  readonly onRgbOperationChange?: (result: KeyboardRgbOperationResult) => void;
  readonly onContinuousRgbOperationChange?: (result: ContinuousRgbOperationResult) => void;
  readonly now?: () => number;
  readonly timestampNow?: () => string;
  readonly waitUntil?: (deadlineAt: number, signal: AbortSignal) => Promise<void>;
  readonly continuousRgbConfiguration?: ContinuousRgbSafetyConfiguration;
  readonly rgbCapabilities?: PeripheralCapabilities['rgb'];
  readonly idFactory?: () => string;
}

export interface ApplyTemporaryRgbOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (result: KeyboardRgbOperationResult) => void;
}

export interface ApplyContinuousRgbOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (result: ContinuousRgbOperationResult) => void;
  /** Optional monotonic-time renderer; called only when the next serial frame is ready to start. */
  readonly renderFrame?: (elapsedMs: number) => unknown;
}

interface PendingContinuousRgbOperation {
  readonly id: string;
  readonly configuration: ContinuousRgbSafetyConfiguration;
  readonly deadlineAt: number;
  readonly startedAt: string;
  readonly startMonotonic: number;
  readonly requestedRgb: GhoulMk2Rgb;
  readonly renderFrame: ApplyContinuousRgbOptions['renderFrame'];
  readonly resolve: (result: ContinuousRgbOperationResult) => void;
  generation: number;
  state: ContinuousRgbOperationState;
  framesAttempted: number;
  framesAcknowledged: number;
  reportsAcknowledged: number;
  frameStartCount: number;
  missedFrameSlots: number;
  maximumStartLatenessMs: number;
  frameIntervalTotalMs: number;
  minimumFrameIntervalMs: number | undefined;
  maximumFrameIntervalMs: number;
  lastFrameStartedAt: number | undefined;
  transportErrorCount: number;
  encodedRgb: GhoulMk2Rgb | null;
  currentFrameReportsSubmitted: number;
  stopAfterFrame: boolean;
  lastProgressAt: number;
  cancellationReason: 'requested' | 'shutdown' | null;
  disconnectOrShutdownReason: 'disconnect' | 'shutdown' | null;
  stopReason: ContinuousRgbStopReason | null;
  errorCode: ContinuousRgbOperationResult['errorCode'];
  controller: AbortController | undefined;
  externalSignal: AbortSignal | undefined;
  onProgress: ((result: ContinuousRgbOperationResult) => void) | undefined;
  externalAbort: (() => void) | undefined;
  transmissionEndMonotonic: number | undefined;
  transmissionEndedAt: string | undefined;
  completionMonotonic: number | undefined;
  endedAt: string | undefined;
  cleanupCompletedAt: string | undefined;
  settled: boolean;
}

export const GHOUL_MK2_RGB_OPERATION_DEADLINE_MS = 1_000;
export const GHOUL_MK2_RGB_PREPARATION_DEADLINE_MS = 1_000;
export const GHOUL_MK2_RGB_REPORT_DEADLINE_MS = 200;

const DEFAULT_POLL_INTERVAL_MS = 1_500;

interface PendingRgbOperation {
  readonly id: string;
  generation: number;
  readonly preparationDeadlineAt: number;
  readonly queuedBehindActive: boolean;
  readonly requestedRgb: GhoulMk2Rgb | null;
  readonly frame: ReturnType<typeof buildGhoulMk2RgbFrame>;
  readonly resolve: (result: KeyboardRgbOperationResult) => void;
  readonly onProgress: ((result: KeyboardRgbOperationResult) => void) | undefined;
  state: KeyboardRgbOperationState;
  acknowledgedReports: number;
  reportsSubmitted: number;
  stage: KeyboardRgbOperationStage;
  failureStage: KeyboardRgbOperationStage | null;
  errorCode: KeyboardRgbOperationError | null;
  controller: AbortController | undefined;
  externalSignal: AbortSignal | undefined;
  externalAbort: (() => void) | undefined;
  settled: boolean;
  resultResolved: boolean;
  preparationStarted: boolean;
  phase: 'preparing' | 'reporting' | 'finishing';
}

export class PeripheralManager {
  private readonly transport: HidPeripheralTransport;
  private readonly pollIntervalMs: number;
  private readonly onStateChange: ((snapshot: PeripheralSnapshot) => void) | undefined;
  private readonly onRgbOperationChange: ((result: KeyboardRgbOperationResult) => void) | undefined;
  private readonly onContinuousRgbOperationChange: ((result: ContinuousRgbOperationResult) => void) | undefined;
  private readonly now: () => number;
  private readonly timestampNow: () => string;
  private readonly waitUntil: (deadlineAt: number, signal: AbortSignal) => Promise<void>;
  private readonly continuousRgbConfiguration: ContinuousRgbSafetyConfiguration | undefined;
  private readonly rgbCapabilities: PeripheralCapabilities['rgb'];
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
  private continuousOperation: PendingContinuousRgbOperation | undefined;
  private continuousTask: Promise<void> | undefined;
  private cleanupInProgress = false;
  private cleanupBlocked = false;
  private nextOperationId = 1;
  private hasConnected = false;

  constructor(options: PeripheralManagerOptions) {
    this.transport = options.transport;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.onStateChange = options.onStateChange;
    this.onRgbOperationChange = options.onRgbOperationChange;
    this.onContinuousRgbOperationChange = options.onContinuousRgbOperationChange;
    this.now = options.now ?? (() => performance.now());
    this.timestampNow = options.timestampNow ?? (() => new Date().toISOString());
    this.waitUntil = options.waitUntil ?? ((deadlineAt, signal) => waitUntilMonotonic(deadlineAt, this.now, signal));
    this.continuousRgbConfiguration = options.continuousRgbConfiguration;
    this.rgbCapabilities = options.rgbCapabilities ?? ghoulMk2Capabilities.rgb;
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
    if (!this.started || this.stopped || this.activeOperation || this.continuousOperation) return;
    await this.runCycle();
  }

  async waitForContinuousIdle(): Promise<void> {
    await this.continuousTask;
  }

  stopContinuousAfterFrame(): boolean {
    const operation = this.continuousOperation;
    if (!operation || !operation.configuration.sustained) return false;
    operation.stopAfterFrame = true;
    if (operation.currentFrameReportsSubmitted === 0) operation.controller?.abort();
    return true;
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
      const operation = this.invalidOperation(id, generation, null, resolve, options.onProgress);
      this.notifyOperation(operation);
      this.finishOperation(operation, 'failed', protocolOperationError(error));
      return promise;
    }

    let frame: ReturnType<typeof buildGhoulMk2RgbFrame>;
    try {
      this.validateSupportedRgb(requestedRgb);
      frame = buildGhoulMk2RgbFrame(requestedRgb);
    } catch (error) {
      const operation = this.invalidOperation(id, generation, requestedRgb, resolve, options.onProgress);
      this.notifyOperation(operation);
      this.finishOperation(operation, 'failed', protocolOperationError(error));
      return promise;
    }

    const operation: PendingRgbOperation = {
      id,
      generation,
      preparationDeadlineAt: this.now() + GHOUL_MK2_RGB_PREPARATION_DEADLINE_MS,
      queuedBehindActive: this.activeOperation !== undefined,
      requestedRgb,
      frame,
      resolve,
      onProgress: options.onProgress,
      state: 'requested',
      acknowledgedReports: 0,
      reportsSubmitted: 0,
      stage: 'queue',
      failureStage: null,
      errorCode: null,
      controller: undefined,
      externalSignal: options.signal,
      externalAbort: undefined,
      settled: false,
      resultResolved: false,
      preparationStarted: false,
      phase: 'preparing',
    };
    this.notifyOperation(operation);

    if (this.stopped) {
      this.finishOperation(operation, 'failed', 'shutdown');
      return promise;
    }
    if (this.continuousOperation || this.continuousTask) {
      this.finishOperation(operation, 'failed', 'busy');
      return promise;
    }
    if (this.cleanupInProgress || this.cleanupBlocked) {
      this.finishOperation(operation, 'failed', 'disconnected');
      return promise;
    }
    const canQueueBehindActive = this.activeOperation !== undefined
      && (this.currentState === 'connected' || this.currentState === 'disconnected');
    const canStartFromDisconnected = this.activeOperation === undefined
      && this.currentState === 'disconnected' && this.cycle === undefined;
    if (!this.started || (this.currentState !== 'connected'
        && !canQueueBehindActive && !canStartFromDisconnected)) {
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

  applyContinuousRgb(
    value: unknown,
    options: ApplyContinuousRgbOptions = {},
  ): Promise<ContinuousRgbOperationResult> {
    const id = this.idFactory?.() ?? `ghoul-rgb-${this.nextOperationId++}`;
    let requestedRgb: GhoulMk2Rgb;
    try {
      requestedRgb = normalizeGhoulMk2Rgb(value);
    } catch (error) {
      return Promise.resolve(rejectedContinuousResult(id, this.generation, protocolOperationError(error), null));
    }
    try {
      this.validateSupportedRgb(requestedRgb);
    } catch (error) {
      return Promise.resolve(rejectedContinuousResult(
        id,
        this.generation,
        protocolOperationError(error),
        requestedRgb,
      ));
    }

    if (!this.continuousRgbConfiguration) {
      return Promise.resolve(rejectedContinuousResult(id, this.generation, 'configuration-required', requestedRgb));
    }
    if (!isValidContinuousRgbConfiguration(this.continuousRgbConfiguration)) {
      return Promise.resolve(rejectedContinuousResult(id, this.generation, 'invalid-configuration', requestedRgb));
    }
    const configuration = Object.freeze({
      maxOperationDurationMs: this.continuousRgbConfiguration.sustained
        ? Number.POSITIVE_INFINITY : this.continuousRgbConfiguration.maxOperationDurationMs,
      maxFrames: this.continuousRgbConfiguration.sustained
        ? Number.POSITIVE_INFINITY : this.continuousRgbConfiguration.maxFrames,
      frameSchedulingIntervalMs: this.continuousRgbConfiguration.frameSchedulingIntervalMs,
      sustained: this.continuousRgbConfiguration.sustained,
    });
    if (this.stopped) {
      return Promise.resolve(rejectedContinuousResult(id, this.generation, 'shutdown', requestedRgb, {
        stopReason: 'shutdown',
        disconnectOrShutdownReason: 'shutdown',
      }));
    }
    if (this.continuousOperation || this.continuousTask || this.activeOperation || this.pendingOperation
        || this.cleanupInProgress || this.cleanupBlocked) {
      return Promise.resolve(rejectedContinuousResult(id, this.generation, 'busy', requestedRgb));
    }
    if (!this.started || this.currentState !== 'connected') {
      return Promise.resolve(rejectedContinuousResult(id, this.generation, 'disconnected', requestedRgb));
    }
    if (options.signal?.aborted) {
      const stoppedAt = this.timestampNow();
      return Promise.resolve(rejectedContinuousResult(id, this.generation, 'cancelled', requestedRgb, {
        state: 'cancelled',
        startedAt: stoppedAt,
        endedAt: stoppedAt,
        cancellationReason: 'requested',
        stopReason: 'cancelled',
      }));
    }

    const startMonotonic = this.now();
    const deadlineAt = startMonotonic + configuration.maxOperationDurationMs;
    if (!Number.isFinite(deadlineAt) && !configuration.sustained) {
      return Promise.resolve(rejectedContinuousResult(id, this.generation, 'invalid-configuration', requestedRgb));
    }
    buildGhoulMk2RgbFrame(requestedRgb);
    let resolve!: (result: ContinuousRgbOperationResult) => void;
    const promise = new Promise<ContinuousRgbOperationResult>(resolveResult => {
      resolve = resolveResult;
    });
    const operation: PendingContinuousRgbOperation = {
      id,
      configuration,
      deadlineAt,
      startedAt: this.timestampNow(),
      startMonotonic,
      requestedRgb,
      renderFrame: options.renderFrame,
      resolve,
      generation: this.generation,
      state: 'running',
      framesAttempted: 0,
      framesAcknowledged: 0,
      reportsAcknowledged: 0,
      frameStartCount: 0,
      missedFrameSlots: 0,
      maximumStartLatenessMs: 0,
      frameIntervalTotalMs: 0,
      minimumFrameIntervalMs: undefined,
      maximumFrameIntervalMs: 0,
      lastFrameStartedAt: undefined,
      transportErrorCount: 0,
      encodedRgb: null,
      currentFrameReportsSubmitted: 0,
      stopAfterFrame: false,
      lastProgressAt: startMonotonic,
      cancellationReason: null,
      disconnectOrShutdownReason: null,
      stopReason: null,
      errorCode: null,
      controller: undefined,
      externalSignal: options.signal,
      onProgress: options.onProgress,
      externalAbort: undefined,
      transmissionEndMonotonic: undefined,
      transmissionEndedAt: undefined,
      completionMonotonic: undefined,
      endedAt: undefined,
      cleanupCompletedAt: undefined,
      settled: false,
    };
    if (options.signal) {
      operation.externalAbort = () => {
        operation.cancellationReason = 'requested';
        operation.controller?.abort();
      };
      options.signal.addEventListener('abort', operation.externalAbort, { once: true });
    }
    this.continuousOperation = operation;
    this.notifyContinuousOperation(operation);
    this.continuousTask = this.executeContinuousRgb(operation).then(() => {
      this.finishContinuousOperation(operation);
    }).catch(error => {
      const errorCode = operationError(error);
      const uncertain = operation.currentFrameReportsSubmitted > 0;
      operation.stopReason = uncertain ? 'uncertain-delivery' : 'failure';
      operation.errorCode = errorCode;
      operation.state = uncertain ? 'uncertain' : 'failed';
      this.markContinuousTransmissionEnded(operation);
      this.finishContinuousOperation(operation);
    }).finally(() => {
      if (this.continuousOperation === operation) this.continuousOperation = undefined;
      this.continuousTask = undefined;
      this.pumpQueue();
    });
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
    if (this.continuousOperation) {
      this.continuousOperation.cancellationReason = 'shutdown';
      this.continuousOperation.disconnectOrShutdownReason = 'shutdown';
      this.continuousOperation.controller?.abort();
    }
    await this.cycle?.catch(() => undefined);
    await this.activeTask?.catch(() => undefined);
    await this.continuousTask?.catch(() => undefined);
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
    if (this.stopped || this.activeOperation || this.continuousOperation) return Promise.resolve();
    this.cycle = this.reconcile().finally(() => {
      this.cycle = undefined;
    });
    return this.cycle;
  }

  private async reconcile(): Promise<void> {
    if (this.stopped || this.activeOperation || this.continuousOperation) return;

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
      if (operation.settled) this.resolveOperation(operation);
      this.pumpQueue();
    });
  }

  private async executeOperation(operation: PendingRgbOperation): Promise<void> {
    const canPrepareFromState = this.currentState === 'connected' || this.currentState === 'disconnected';
    if (this.stopped || (!operation.queuedBehindActive
        && (operation.generation !== this.generation || !canPrepareFromState))
        || (operation.queuedBehindActive && this.currentState === 'error')) {
      this.finishOperation(operation, 'failed', 'stale-generation');
      return;
    }

    const controller = new AbortController();
    operation.controller = controller;
    const preparationDeadline = operation.preparationDeadlineAt;
    const replyValidator = new GhoulMk2FrameReplyValidator();

    try {
      if (controller.signal.aborted) throw operationFailure('cancelled');
      let remainingOperationMs = preparationDeadline - this.now();
      if (remainingOperationMs < 1) throw operationFailure('overall-timeout');

      if (this.currentState === 'connected') this.transition('disconnecting');
      else this.transition(this.hasConnected ? 'reconnecting' : 'discovering');
      this.generation += 1;
      operation.generation = this.generation;
      this.transition('connecting');
      operation.preparationStarted = true;
      operation.phase = 'preparing';
      operation.stage = 'identity-preparation';
      operation.state = 'transmitting';
      this.notifyOperation(operation);
      remainingOperationMs = preparationDeadline - this.now();
      if (remainingOperationMs < 1) throw operationFailure('overall-timeout');
      await this.transport.prepareRgbOperation(preparationDeadline, controller.signal);
      if (this.now() >= preparationDeadline) throw operationFailure('overall-timeout');
      if (controller.signal.aborted) throw operationFailure('cancelled');
      if (operation.generation !== this.generation || this.stopped) {
        throw operationFailure('stale-generation');
      }
      this.currentError = null;
      this.hasConnected = true;
      this.transition('connected');

      const frameDeadline = this.now() + GHOUL_MK2_RGB_OPERATION_DEADLINE_MS;
      operation.phase = 'reporting';
      for (const report of operation.frame.reports) {
        if (controller.signal.aborted) throw operationFailure('cancelled');
        if (operation.generation !== this.generation || this.currentState !== 'connected') {
          throw operationFailure('stale-generation');
        }

        const startedAt = this.now();
        const operationDeadline = frameDeadline;
        remainingOperationMs = operationDeadline - startedAt;
        const reportBudgetMs = Math.min(GHOUL_MK2_RGB_REPORT_DEADLINE_MS, remainingOperationMs);
        const timeoutMs = Math.floor(reportBudgetMs);
        if (timeoutMs < 1) {
          throw operationFailure(operation.reportsSubmitted === 0 ? 'overall-timeout' : 'report-timeout');
        }
        const reportDeadline = startedAt + reportBudgetMs;

        // Count before IPC submission: cancellation can race the native Output call.
        operation.stage = 'report-transmission';
        operation.reportsSubmitted += 1;
        this.notifyOperation(operation);
        let reply: Uint8Array;
        try {
          reply = await this.transport.transmitOutputReport(report, timeoutMs, controller.signal);
        } catch (error) {
          if (isDefinitelyNotSubmitted(error)) operation.reportsSubmitted -= 1;
          throw error;
        }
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
      this.transition('disconnecting');
      this.generation += 1;
      operation.phase = 'finishing';
      operation.stage = 'cleanup';
      this.notifyOperation(operation);
      const cleanupDeadline = this.now() + GHOUL_MK2_RGB_OPERATION_DEADLINE_MS;
      remainingOperationMs = cleanupDeadline - this.now();
      if (remainingOperationMs < 1) throw operationFailure('overall-timeout');
      this.cleanupInProgress = true;
      try {
        await this.transport.finishRgbOperation(cleanupDeadline, controller.signal);
      } finally {
        this.cleanupInProgress = false;
      }
      if (this.now() >= cleanupDeadline) throw operationFailure('overall-timeout');

      this.currentError = null;
      this.transition('disconnected');
      operation.stage = 'complete';
      operation.state = 'acknowledged';
      this.notifyOperation(operation);
      this.finishOperation(operation, 'acknowledged', null);
    } catch (error) {
      const mappedError = operationError(error);
      const errorCode = operation.phase !== 'reporting' && mappedError === 'report-timeout'
        ? 'overall-timeout' : mappedError;
      const cancelledBeforeDelivery = errorCode === 'cancelled' && operation.reportsSubmitted === 0;
      const definitelyRejected = errorCode === 'device-rejected';
      const definitelyNotDelivered = isDefinitelyNotSubmitted(error) && operation.acknowledgedReports === 0;
      const uncertainDelivery = operation.reportsSubmitted > operation.acknowledgedReports
        && !definitelyRejected && !definitelyNotDelivered;
      operation.failureStage = operation.stage;
      const terminalState: KeyboardRgbOperationState = cancelledBeforeDelivery
        ? 'cancelled'
        : uncertainDelivery ? 'uncertain' : 'failed';

      operation.state = terminalState;
      operation.errorCode = errorCode;
      this.notifyOperation(operation);

      if (operation.preparationStarted || operation.reportsSubmitted > 0 || errorCode !== 'cancelled') {
        await this.invalidateConnection(operation, error);
      }
      this.finishOperation(operation, terminalState, errorCode);
    }
  }

  private async executeContinuousRgb(
    operation: PendingContinuousRgbOperation,
  ): Promise<ContinuousRgbOperationResult> {
    const controller = new AbortController();
    operation.controller = controller;
    // The existing one-second frame ceiling gates new starts; cleanup has its own bounded window.
    const latestFrameStartAt = operation.deadlineAt - GHOUL_MK2_RGB_OPERATION_DEADLINE_MS;
    let prepared = false;
    let preparationStarted = false;
    let terminalError: unknown;
    let frameReportsAcknowledgedBeforeStart = 0;

    try {
      if (this.stopped) throw operationFailure('shutdown');
      if (controller.signal.aborted) throw operationFailure('cancelled');
      if (this.now() >= operation.deadlineAt) throw operationFailure('overall-timeout');

      if (this.currentState === 'connected') this.transition('disconnecting');
      else this.transition(this.hasConnected ? 'reconnecting' : 'discovering');
      this.generation += 1;
      operation.generation = this.generation;
      this.transition('connecting');
      const preparationDeadline = Math.min(
        operation.deadlineAt,
        this.now() + GHOUL_MK2_RGB_OPERATION_DEADLINE_MS,
      );
      preparationStarted = true;
      await this.transport.prepareRgbOperation(preparationDeadline, controller.signal);
      prepared = true;
      if (this.now() >= preparationDeadline) throw operationFailure('overall-timeout');
      if (controller.signal.aborted) throw operationFailure('cancelled');
      if (operation.generation !== this.generation || this.stopped) {
        throw operationFailure(this.stopped ? 'shutdown' : 'stale-generation');
      }
      this.currentError = null;
      this.hasConnected = true;
      this.transition('connected');

      let scheduledStartAt: number | undefined;
      for (;;) {
        if (controller.signal.aborted) throw operationFailure('cancelled');
        if (this.stopped) throw operationFailure('shutdown');
        if (operation.generation !== this.generation || this.currentState !== 'connected') {
          throw operationFailure('stale-generation');
        }
        if (this.now() >= operation.deadlineAt) {
          operation.stopReason = 'duration-limit';
          break;
        }
        if (operation.framesAttempted >= operation.configuration.maxFrames) {
          // No further output is possible after the frame cap. Keep cancellation active
          // through the configured duration without a deadline-starved HID poll.
          this.markContinuousTransmissionEnded(operation);
          await this.waitUntil(operation.deadlineAt, controller.signal);
          if (controller.signal.aborted) throw operationFailure('cancelled');
          if (this.now() < operation.deadlineAt) throw operationFailure('overall-timeout');
          operation.stopReason = 'duration-limit';
          break;
        }

        if (scheduledStartAt !== undefined) {
          const now = this.now();
          if (scheduledStartAt < now) {
            const missedIntervals = Math.ceil(
              (now - scheduledStartAt) / operation.configuration.frameSchedulingIntervalMs,
            );
            operation.missedFrameSlots += missedIntervals;
            operation.maximumStartLatenessMs = Math.max(operation.maximumStartLatenessMs, now - scheduledStartAt);
            scheduledStartAt += missedIntervals * operation.configuration.frameSchedulingIntervalMs;
          }
          if (scheduledStartAt > latestFrameStartAt) {
            operation.stopReason = this.now() >= operation.deadlineAt
              ? 'duration-limit' : 'insufficient-time';
            break;
          }
          while (this.now() < scheduledStartAt) {
            const disconnectCheckAt = Math.min(
              scheduledStartAt,
              this.now() + Math.max(1, this.pollIntervalMs),
            );
            await this.waitUntil(disconnectCheckAt, controller.signal);
            if (controller.signal.aborted) throw operationFailure('cancelled');
            if (this.now() < scheduledStartAt) {
              if (!await this.transport.isConnected(operation.deadlineAt, controller.signal)) {
                throw operationFailure('disconnected');
              }
              if (operation.generation !== this.generation || this.currentState !== 'connected') {
                throw operationFailure('stale-generation');
              }
            }
          }
          if (controller.signal.aborted) throw operationFailure('cancelled');
          if (this.now() >= operation.deadlineAt) {
            operation.stopReason = 'duration-limit';
            break;
          }
        }

        if (this.now() > latestFrameStartAt) {
          operation.stopReason = 'insufficient-time';
          if (operation.framesAttempted === 0) throw operationFailure('overall-timeout');
          break;
        }

        const connected = await this.transport.isConnected(operation.deadlineAt, controller.signal);
        if (!connected) throw operationFailure('disconnected');
        if (controller.signal.aborted) throw operationFailure('cancelled');
        if (operation.generation !== this.generation || this.currentState !== 'connected') {
          throw operationFailure('stale-generation');
        }
        const frameStartedAt = this.now();
        if (scheduledStartAt !== undefined && frameStartedAt > scheduledStartAt) {
          const lateness = frameStartedAt - scheduledStartAt;
          operation.maximumStartLatenessMs = Math.max(operation.maximumStartLatenessMs, lateness);
          operation.missedFrameSlots += Math.floor(lateness / operation.configuration.frameSchedulingIntervalMs);
        }
        if (frameStartedAt > latestFrameStartAt) {
          operation.stopReason = 'insufficient-time';
          if (operation.framesAttempted === 0) throw operationFailure('overall-timeout');
          break;
        }
        if (operation.lastFrameStartedAt !== undefined) {
          const interval = frameStartedAt - operation.lastFrameStartedAt;
          operation.frameIntervalTotalMs += interval;
          operation.minimumFrameIntervalMs = operation.minimumFrameIntervalMs === undefined
            ? interval : Math.min(operation.minimumFrameIntervalMs, interval);
          operation.maximumFrameIntervalMs = Math.max(operation.maximumFrameIntervalMs, interval);
        }
        operation.frameStartCount += 1;
        operation.lastFrameStartedAt = frameStartedAt;
        const frameDeadline = Math.min(
          frameStartedAt + GHOUL_MK2_RGB_OPERATION_DEADLINE_MS,
          operation.deadlineAt,
        );
        let frame: ReturnType<typeof buildGhoulMk2RgbFrame>;
        try {
          const rendered = operation.renderFrame?.(Math.max(0, frameStartedAt - operation.startMonotonic)) ?? operation.requestedRgb;
          if (rendered instanceof GhoulMk2RainbowFrame || rendered instanceof GhoulMk2EffectFrame) {
            for (const column of rendered.columns) this.validateSupportedRgb(column);
            frame = buildGhoulMk2RgbFrame(rendered.columns[1], rendered);
          } else {
            frame = buildGhoulMk2RgbFrame(this.validateSupportedRgb(rendered));
          }
        } catch (error) {
          throw operationFailure(protocolOperationError(error));
        }
        operation.encodedRgb = frame.encodedRgb;
        const replyValidator = new GhoulMk2FrameReplyValidator();
        operation.currentFrameReportsSubmitted = 0;
        frameReportsAcknowledgedBeforeStart = operation.reportsAcknowledged;
        let reportIndex = 0;
        for (const report of frame.reports) {
          if (controller.signal.aborted) throw operationFailure('cancelled');
          if (operation.generation !== this.generation || this.currentState !== 'connected') {
            throw operationFailure('stale-generation');
          }
          if (reportIndex === 0) {
            operation.framesAttempted += 1;
            if (!operation.configuration.sustained || operation.framesAttempted === 1) {
              this.notifyContinuousOperation(operation);
            }
          }
          const reportStartedAt = this.now();
          const remainingFrameMs = Math.min(frameDeadline, operation.deadlineAt) - reportStartedAt;
          const timeoutMs = Math.floor(Math.min(GHOUL_MK2_RGB_REPORT_DEADLINE_MS, remainingFrameMs));
          if (timeoutMs < 1) {
            throw operationFailure(reportStartedAt >= operation.deadlineAt
              ? 'overall-timeout' : 'report-timeout');
          }
          const reportDeadline = reportStartedAt + timeoutMs;
          operation.currentFrameReportsSubmitted += 1;
          const reply = await this.transport.transmitOutputReport(report, timeoutMs, controller.signal);
          if (this.now() >= reportDeadline || this.now() >= frameDeadline) {
            throw operationFailure('report-timeout');
          }
          if (this.now() >= operation.deadlineAt) throw operationFailure('overall-timeout');
          if (operation.generation !== this.generation || this.currentState !== 'connected') {
            throw operationFailure('stale-generation');
          }
          replyValidator.accept(report, reply);
          operation.reportsAcknowledged += 1;
          if (!operation.configuration.sustained) this.notifyContinuousOperation(operation);
          reportIndex += 1;
        }

        if (!replyValidator.complete) throw operationFailure('protocol-error');
        operation.framesAcknowledged += 1;
        operation.currentFrameReportsSubmitted = 0;
        if (!operation.configuration.sustained || operation.framesAcknowledged === 1 ||
            this.now() - operation.lastProgressAt >= 1_000) {
          operation.lastProgressAt = this.now();
          this.notifyContinuousOperation(operation);
        }
        if (operation.stopAfterFrame) throw operationFailure('cancelled');
        if (operation.framesAttempted >= operation.configuration.maxFrames) {
          operation.stopReason = 'frame-limit';
          this.markContinuousTransmissionEnded(operation);
          continue;
        }
        scheduledStartAt = frameStartedAt + operation.configuration.frameSchedulingIntervalMs;
      }
      operation.state = 'succeeded';
    } catch (error) {
      terminalError = error;
      const errorCode = operationError(error);
      if (errorCode === 'report-timeout' || errorCode === 'helper-crashed' || errorCode === 'protocol-error' ||
          errorCode === 'io-error' ||
          errorCode === 'disconnected' || errorCode === 'stale-generation') {
        operation.transportErrorCount += 1;
      }
      const interruptedFrame = operation.currentFrameReportsSubmitted > 0;
      const definiteRejection = errorCode === 'device-rejected'
        && operation.reportsAcknowledged === frameReportsAcknowledgedBeforeStart;
      const definitelyNotSubmitted = isDefinitelyNotSubmitted(error)
        && operation.reportsAcknowledged === frameReportsAcknowledgedBeforeStart;
      const uncertainDelivery = interruptedFrame && !definiteRejection && !definitelyNotSubmitted;
      operation.errorCode = errorCode;
      if (errorCode === 'cancelled' || errorCode === 'shutdown') {
        operation.cancellationReason ??= errorCode === 'shutdown' ? 'shutdown' : 'requested';
        if (operation.cancellationReason === 'shutdown') {
          operation.disconnectOrShutdownReason = 'shutdown';
          operation.stopReason = 'shutdown';
        } else {
          operation.stopReason = 'cancelled';
        }
      } else if (errorCode === 'disconnected') {
        operation.disconnectOrShutdownReason = 'disconnect';
        operation.stopReason = 'disconnect';
      } else if (uncertainDelivery) {
        operation.stopReason = 'uncertain-delivery';
      } else if (operation.stopReason !== 'insufficient-time') {
        operation.stopReason = 'failure';
      }
      operation.state = uncertainDelivery ? 'uncertain'
        : errorCode === 'cancelled' || errorCode === 'shutdown' ? 'cancelled' : 'failed';
    }

    if (controller.signal.aborted && operation.state === 'succeeded') {
      operation.errorCode = 'cancelled';
      operation.state = operation.currentFrameReportsSubmitted > 0 ? 'uncertain' : 'cancelled';
      if (operation.cancellationReason === 'shutdown' || this.stopped) {
        operation.cancellationReason = 'shutdown';
        operation.disconnectOrShutdownReason = 'shutdown';
        operation.stopReason = 'shutdown';
      } else {
        operation.cancellationReason = 'requested';
        operation.stopReason = operation.state === 'uncertain' ? 'uncertain-delivery' : 'cancelled';
      }
    }
    this.markContinuousTransmissionEnded(operation);
    if (prepared) {
      if (operation.state === 'succeeded' && !controller.signal.aborted && !this.stopped) {
        if (this.currentState === 'connected') this.transition('disconnecting');
        this.generation += 1;
        operation.generation = this.generation;
        const cleanupDeadline = this.now() + GHOUL_MK2_RGB_OPERATION_DEADLINE_MS;
        try {
          if (cleanupDeadline - this.now() < 1) throw operationFailure('overall-timeout');
          this.cleanupInProgress = true;
          await this.transport.finishRgbOperation(cleanupDeadline, controller.signal);
          if (this.now() >= cleanupDeadline) throw operationFailure('overall-timeout');
          this.cleanupInProgress = false;
          this.currentError = null;
          this.transition('disconnected');
          operation.cleanupCompletedAt = this.timestampNow();
        } catch (error) {
          this.cleanupInProgress = false;
          const cleanupError = operationError(error);
          operation.errorCode = cleanupError === 'report-timeout' ? 'overall-timeout' : cleanupError;
          operation.state = operation.framesAttempted > 0 ? 'uncertain' : 'failed';
          if (operation.cancellationReason === 'shutdown' || this.stopped) {
            operation.cancellationReason = 'shutdown';
            operation.disconnectOrShutdownReason = 'shutdown';
            operation.stopReason = 'shutdown';
          } else if (operation.cancellationReason === 'requested') {
            operation.stopReason = operation.framesAttempted > 0 ? 'uncertain-delivery' : 'cancelled';
          } else {
            operation.stopReason = operation.framesAttempted > 0 ? 'uncertain-delivery' : 'failure';
          }
          await this.invalidateContinuousConnection(operation, error);
        }
      } else {
        await this.invalidateContinuousConnection(operation, terminalError ?? operationFailure('cancelled'));
      }
    } else if (preparationStarted) {
      await this.invalidateContinuousConnection(operation, terminalError ?? operationFailure('io-error'));
    }
    if (!operation.errorCode && operation.stopReason === null) operation.stopReason = 'duration-limit';
    return this.continuousSnapshot(operation);
  }

  private async invalidateContinuousConnection(
    operation: PendingContinuousRgbOperation,
    error: unknown,
  ): Promise<void> {
    if (operation.generation === this.generation) {
      if (this.currentState === 'connected') this.transition('disconnecting');
      this.generation += 1;
      operation.generation = this.generation;
    }
    this.currentError = toPeripheralErrorCode(error);
    this.cleanupInProgress = true;
    try {
      await this.transport.abort();
      operation.cleanupCompletedAt = this.timestampNow();
    } catch {
      this.cleanupBlocked = true;
    } finally {
      this.cleanupInProgress = false;
    }
    if (!this.stopped) this.transition('error');
  }

  private markContinuousTransmissionEnded(operation: PendingContinuousRgbOperation): void {
    if (operation.transmissionEndMonotonic !== undefined) return;
    operation.transmissionEndMonotonic = this.now();
    operation.transmissionEndedAt = this.timestampNow();
  }

  private continuousSnapshot(operation: PendingContinuousRgbOperation): ContinuousRgbOperationResult {
    return Object.freeze({
      id: operation.id,
      generation: operation.generation,
      state: operation.state,
      requestedRgb: operation.requestedRgb,
      encodedRgb: operation.encodedRgb,
      framesAttempted: operation.framesAttempted,
      framesAcknowledged: operation.framesAcknowledged,
      reportsAcknowledged: operation.reportsAcknowledged,
      metrics: {
        frameSchedulingIntervalMs: operation.configuration.frameSchedulingIntervalMs,
        frameStartCount: operation.frameStartCount,
        missedFrameSlots: operation.missedFrameSlots,
        maximumStartLatenessMs: operation.maximumStartLatenessMs,
        meanFrameIntervalMs: operation.frameStartCount > 1
          ? operation.frameIntervalTotalMs / (operation.frameStartCount - 1) : null,
        minimumFrameIntervalMs: operation.minimumFrameIntervalMs ?? null,
        maximumFrameIntervalMs: operation.maximumFrameIntervalMs,
        transportErrorCount: operation.transportErrorCount,
      },
      startedAt: operation.startedAt,
      endedAt: operation.endedAt ?? null,
      transmissionEndedAt: operation.transmissionEndedAt ?? null,
      cleanupCompletedAt: operation.cleanupCompletedAt ?? null,
      actualElapsedDurationMs: Math.max(0,
        (operation.completionMonotonic ?? this.now()) - operation.startMonotonic),
      transmissionElapsedDurationMs: Math.max(0,
        (operation.transmissionEndMonotonic ?? this.now()) - operation.startMonotonic),
      cancellationReason: operation.cancellationReason,
      disconnectOrShutdownReason: operation.disconnectOrShutdownReason,
      stopReason: operation.stopReason,
      physicalObservation: null,
      errorCode: operation.errorCode,
    });
  }

  private notifyContinuousOperation(operation: PendingContinuousRgbOperation): void {
    const result = this.continuousSnapshot(operation);
    try {
      this.onContinuousRgbOperationChange?.(result);
    } catch {
      // Observers cannot change frame scheduling, USB output, or operation results.
    }
    try {
      operation.onProgress?.(result);
    } catch {
      // Observers cannot change frame scheduling, USB output, or operation results.
    }
  }

  private finishContinuousOperation(operation: PendingContinuousRgbOperation): void {
    if (operation.settled) return;
    operation.settled = true;
    operation.completionMonotonic = this.now();
    operation.endedAt = this.timestampNow();
    if (operation.externalSignal && operation.externalAbort) {
      operation.externalSignal.removeEventListener('abort', operation.externalAbort);
    }
    const result = this.continuousSnapshot(operation);
    this.notifyContinuousOperation(operation);
    operation.resolve(result);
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
    this.cleanupInProgress = true;
    try {
      await this.transport.abort();
    } catch {
      this.cleanupBlocked = true;
    } finally {
      this.cleanupInProgress = false;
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
    onProgress?: (result: KeyboardRgbOperationResult) => void,
  ): PendingRgbOperation {
    return {
      id,
      generation,
      preparationDeadlineAt: this.now(),
      queuedBehindActive: false,
      requestedRgb,
      frame: {
        requestedRgb: requestedRgb ?? Object.freeze({ r: 0, g: 0, b: 0 }),
        encodedRgb: requestedRgb ?? Object.freeze({ r: 0, g: 0, b: 0 }),
        bytes: new Uint8Array(),
        reports: [],
      },
      resolve,
      onProgress,
      state: 'requested',
      acknowledgedReports: 0,
      reportsSubmitted: 0,
      stage: 'queue',
      failureStage: null,
      errorCode: null,
      controller: undefined,
      externalSignal: undefined,
      externalAbort: undefined,
      settled: false,
      resultResolved: false,
      preparationStarted: false,
      phase: 'preparing',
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
    if (state !== 'acknowledged' && state !== 'requested' && state !== 'pending' && state !== 'transmitting'
        && operation.failureStage === null) operation.failureStage = operation.stage;
    operation.settled = state === 'acknowledged' || state === 'failed'
      || state === 'superseded' || state === 'cancelled' || state === 'uncertain';
    if (changed) this.notifyOperation(operation);
    if (operation.settled) {
      if (operation.externalSignal && operation.externalAbort) {
        operation.externalSignal.removeEventListener('abort', operation.externalAbort);
      }
      if (this.activeOperation !== operation) this.resolveOperation(operation);
    }
  }

  private resolveOperation(operation: PendingRgbOperation): void {
    if (operation.resultResolved) return;
    operation.resultResolved = true;
    operation.resolve(this.operationSnapshot(operation));
  }

  private operationSnapshot(operation: PendingRgbOperation): KeyboardRgbOperationResult {
    const delivery: KeyboardRgbDelivery = operation.state === 'acknowledged'
      || (operation.acknowledgedReports === operation.frame.reports.length && operation.frame.reports.length > 0)
      ? 'acknowledged'
      : operation.state === 'uncertain' ? 'uncertain'
        : operation.errorCode === 'device-rejected' ? 'rejected'
          : operation.acknowledgedReports > 0 ? 'partial' : 'not-sent';
    return Object.freeze({
      id: operation.id,
      generation: operation.generation,
      state: operation.state,
      requestedRgb: operation.requestedRgb,
      encodedRgb: operation.requestedRgb === null || operation.errorCode === 'unsupported-rgb'
        || operation.errorCode === 'invalid-rgb' ? null : operation.frame.encodedRgb,
      stage: operation.stage,
      failureStage: operation.failureStage,
      reportsSubmitted: operation.reportsSubmitted,
      acknowledgedReports: operation.acknowledgedReports,
      delivery,
      acknowledgement: operation.acknowledgedReports === 0 ? 'none'
        : operation.acknowledgedReports === operation.frame.reports.length ? 'complete' : 'partial',
      observedRgb: null,
      errorCode: operation.errorCode,
    });
  }

  private notifyOperation(operation: PendingRgbOperation): void {
    const result = this.operationSnapshot(operation);
    try {
      this.onRgbOperationChange?.(result);
    } catch {
      // Observers cannot change queue ordering, USB output, or command results.
    }
    try {
      operation.onProgress?.(result);
    } catch {
      // Per-request observers cannot change queue ordering, USB output, or command results.
    }
  }

  private validateSupportedRgb(value: unknown): GhoulMk2Rgb {
    const rgb = validateGhoulMk2Rgb(value);
    if (!peripheralSupportsRgb(this.rgbCapabilities, { red: rgb.r, green: rgb.g, blue: rgb.b })) {
      throw new GhoulMk2ProtocolError('unsupported-rgb');
    }
    return rgb;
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

function isDefinitelyNotSubmitted(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'definitelyNotSubmitted' in error
    && error.definitelyNotSubmitted === true;
}

function isValidContinuousRgbConfiguration(value: ContinuousRgbSafetyConfiguration): boolean {
  return (value.sustained === undefined || typeof value.sustained === 'boolean')
    && Number.isSafeInteger(value.maxOperationDurationMs) && value.maxOperationDurationMs > 0
    && value.maxOperationDurationMs <= 2_147_483_647
    && Number.isSafeInteger(value.maxFrames) && value.maxFrames > 0
    && Number.isSafeInteger(value.frameSchedulingIntervalMs) && value.frameSchedulingIntervalMs > 0
    && value.frameSchedulingIntervalMs <= 2_147_483_647;
}

function rejectedContinuousResult(
  id: string,
  generation: number,
  errorCode: ContinuousRgbOperationResult['errorCode'],
  requestedRgb: GhoulMk2Rgb | null,
  details: Partial<ContinuousRgbOperationResult> = {},
): ContinuousRgbOperationResult {
  return Object.freeze({
    id,
    generation,
    state: details.state ?? 'failed',
    requestedRgb,
    encodedRgb: null,
    framesAttempted: 0,
    framesAcknowledged: 0,
    reportsAcknowledged: 0,
    metrics: {
      frameSchedulingIntervalMs: 100,
      frameStartCount: 0,
      missedFrameSlots: 0,
      maximumStartLatenessMs: 0,
      meanFrameIntervalMs: null,
      minimumFrameIntervalMs: null,
      maximumFrameIntervalMs: 0,
      transportErrorCount: 0,
    },
    startedAt: details.startedAt ?? null,
    endedAt: details.endedAt ?? null,
    transmissionEndedAt: details.transmissionEndedAt ?? null,
    cleanupCompletedAt: null,
    actualElapsedDurationMs: 0,
    transmissionElapsedDurationMs: 0,
    cancellationReason: details.cancellationReason ?? null,
    disconnectOrShutdownReason: details.disconnectOrShutdownReason ?? null,
    stopReason: details.stopReason ?? (errorCode === 'cancelled' ? 'cancelled' : 'failure'),
    physicalObservation: null,
    errorCode,
  });
}

async function waitUntilMonotonic(
  deadlineAt: number,
  now: () => number,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) throw operationFailure('cancelled');
  const remainingMs = deadlineAt - now();
  if (remainingMs <= 0) return;
  await new Promise<void>((resolveWait, rejectWait) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolveWait();
    }, remainingMs);
    const onAbort = (): void => {
      clearTimeout(timer);
      rejectWait(operationFailure('cancelled'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
