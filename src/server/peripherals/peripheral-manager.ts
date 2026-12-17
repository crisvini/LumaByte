import {
  GHOUL_MK2_METADATA,
  toPeripheralErrorCode,
  type HidPeripheralTransport,
  type PeripheralErrorCode,
  type PeripheralSnapshot,
  type PeripheralState,
} from './types.js';

export interface PeripheralManagerOptions {
  readonly transport: HidPeripheralTransport;
  readonly pollIntervalMs?: number;
  readonly onStateChange?: (snapshot: PeripheralSnapshot) => void;
}

const DEFAULT_POLL_INTERVAL_MS = 1_500;

export class PeripheralManager {
  private readonly transport: HidPeripheralTransport;
  private readonly pollIntervalMs: number;
  private readonly onStateChange: ((snapshot: PeripheralSnapshot) => void) | undefined;
  private currentState: PeripheralState = 'disconnected';
  private generation = 0;
  private currentError: PeripheralErrorCode | null = null;
  private started = false;
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;
  private cycle: Promise<void> | undefined;
  private stopPromise: Promise<void> | undefined;
  private hasConnected = false;

  constructor(options: PeripheralManagerOptions) {
    this.transport = options.transport;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.onStateChange = options.onStateChange;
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
    if (!this.started || this.stopped) return;
    await this.runCycle();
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
    await this.cycle?.catch(() => undefined);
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
    if (this.stopped) return Promise.resolve();
    this.cycle = this.reconcile().finally(() => {
      this.cycle = undefined;
    });
    return this.cycle;
  }

  private async reconcile(): Promise<void> {
    if (this.stopped) return;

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

    if (this.stopped) return;
    const wasConnected = this.hasConnected;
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
