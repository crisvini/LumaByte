import { randomUUID } from 'node:crypto';
import type { PeripheralSubsystemStatus, RgbColor } from '../../shared/contracts.js';
import { ghoulMk2Capabilities, peripheralSupportsRgb } from '../../shared/capabilities.js';
import type { PeripheralExecutionPort, PrivatePeripheralCandidate } from '../mixed-command-coordinator.js';
import type { StoredPeripheralRegistration } from '../state-schema.js';
import { toPeripheralErrorCode, type PeripheralErrorCode, type PeripheralSnapshot } from './types.js';
import { PeripheralManager, type ContinuousRgbOperationResult, type KeyboardRgbOperationResult } from './peripheral-manager.js';

export type KeyboardExecutionResult = KeyboardRgbOperationResult | ContinuousRgbOperationResult;
import { WindowsHidTransport } from './windows-hid-transport.js';

export interface KeyboardExecutionAdapterOptions {
  readonly writesEnabled?: boolean;
  readonly boundedContinuousRgb?: boolean;
}

/** Private identity stays in this adapter and the native helper, never in public state. */
export class KeyboardExecutionAdapter implements PeripheralExecutionPort {
  readonly enabled = true;
  readonly writesEnabled: boolean;
  readonly boundedContinuousRgb: boolean;
  stateRevision = 0;
  private candidate: PrivatePeripheralCandidate | undefined;
  private snapshot: PeripheralSnapshot;
  private closed = false;
  private applying = 0;
  private identifying = false;
  private identityError: PeripheralErrorCode | null = null;
  private readonly activeOperations = new Map<string, AbortController>();
  private readonly retryTimer: NodeJS.Timeout;

  constructor(
    private readonly manager: PeripheralManager,
    private readonly transport: WindowsHidTransport,
    private readonly key: Buffer,
    private readonly registrations: () => readonly StoredPeripheralRegistration[],
    options: KeyboardExecutionAdapterOptions = {},
  ) {
    this.writesEnabled = options.writesEnabled ?? true;
    this.boundedContinuousRgb = options.boundedContinuousRgb ?? false;
    this.snapshot = manager.snapshot;
    transport.setIdentityBinding(key);
    this.retryTimer = setInterval(() => this.refreshIdentity(), 1_500);
    this.retryTimer.unref();
  }

  currentGeneration(): number { return this.snapshot.generation; }
  listCandidates(): readonly PrivatePeripheralCandidate[] { return this.candidate ? [this.candidate] : []; }

  getSubsystemStatus(): PeripheralSubsystemStatus {
    const registrations = this.registrations();
    const connectionError = this.snapshot.error ?? this.identityError;
    let state: PeripheralSubsystemStatus['state'];
    if (connectionError === 'access-denied' || connectionError === 'busy' || connectionError === 'helper-unavailable') {
      state = 'hid-access-unavailable';
    } else if (connectionError || this.snapshot.state === 'error') {
      state = 'hardware-communication-failure';
    } else if (this.candidate) {
      state = registrations.some(item => this.getConnectionState(item.id) === 'connected')
        ? 'keyboard-registered-connected' : 'keyboard-discovered';
    } else if (registrations.length > 0 && this.snapshot.state === 'disconnected') {
      state = 'keyboard-registered-disconnected';
    } else if (this.snapshot.state === 'discovering' || this.snapshot.state === 'available' ||
        this.snapshot.state === 'connecting' || this.snapshot.state === 'disconnecting' || this.snapshot.state === 'reconnecting') {
      state = 'discovery-in-progress';
    } else if (this.snapshot.state === 'connected' || this.identifying) {
      state = 'initializing';
    } else {
      state = registrations.length > 0 ? 'keyboard-registered-disconnected' : 'no-compatible-keyboard';
    }
    return {
      state,
      writesEnabled: this.writesEnabled,
      boundedContinuousRgb: this.boundedContinuousRgb,
      message: peripheralSubsystemMessage(state, this.writesEnabled),
    };
  }

  onSnapshot(snapshot: PeripheralSnapshot): void {
    if (this.closed) return;
    this.snapshot = snapshot;
    this.candidate = undefined;
    this.identityError = null;
    this.stateRevision += 1;
    this.refreshIdentity();
  }

  private refreshIdentity(): void {
    if (this.closed || this.identifying || this.candidate || this.snapshot.state !== 'connected' || this.applying > 0) return;
    const snapshot = this.snapshot;
    this.identifying = true;
    void this.transport.identityFingerprint().then(identityFingerprint => {
      if (this.closed || this.snapshot.state !== 'connected' || this.snapshot.generation !== snapshot.generation) return;
      this.candidate = { id: randomUUID(), generation: snapshot.generation, identityFingerprint,
        model: 'Mancer Ghoul MK2', supportedColors: ghoulMk2Capabilities.rgb.supportedColors,
        supportedRange: ghoulMk2Capabilities.rgb.supportedRange };
      this.stateRevision += 1;
    }).catch(error => {
      this.identityError = toPeripheralErrorCode(error);
      this.stateRevision += 1;
    }).finally(() => { this.identifying = false; });
  }

  getConnectionState(peripheralId: string): 'connected' | 'disconnected' | 'discovering' | 'unavailable' | 'unsupported' {
    const registration = this.registrations().find(item => item.id === peripheralId);
    if (!registration) return 'unavailable';
    if (this.snapshot.state === 'unsupported') return 'unsupported';
    if (this.snapshot.state === 'discovering' || this.snapshot.state === 'connecting' || this.snapshot.state === 'reconnecting') return 'discovering';
    return this.snapshot.state === 'connected' && this.candidate?.generation === this.snapshot.generation &&
      this.candidate.identityFingerprint === registration.identityFingerprint.toLowerCase() ? 'connected' : 'disconnected';
  }

  supportsColor(peripheralId: string, color: RgbColor): boolean {
    return this.registrations().some(item => item.id === peripheralId) &&
      peripheralSupportsRgb(ghoulMk2Capabilities.rgb, color);
  }

  async applyTemporaryRgb(
    peripheralId: string,
    color: RgbColor,
    onProgress?: (result: KeyboardExecutionResult) => void,
    operationId?: string,
    signal?: AbortSignal,
  ): Promise<KeyboardExecutionResult> {
    if (!this.writesEnabled) throw new Error('Keyboard lighting writes are disabled');
    const registration = this.registrations().find(item => item.id === peripheralId);
    if (!registration || this.getConnectionState(peripheralId) !== 'connected' || !this.supportsColor(peripheralId, color)) {
      throw new Error('Keyboard unavailable');
    }
    this.transport.setIdentityBinding(this.key, registration.identityFingerprint.toLowerCase());
    this.applying += 1;
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    else signal?.addEventListener('abort', abort, { once: true });
    if (operationId) this.activeOperations.set(operationId, controller);
    try {
      const rgb = { r: color.red, g: color.green, b: color.blue };
      if (this.boundedContinuousRgb) {
        return await this.manager.applyContinuousRgb(rgb, {
          signal: controller.signal,
          onProgress: result => onProgress?.(result),
        });
      }
      return await this.manager.applyTemporaryRgb(rgb, {
        signal: controller.signal,
        onProgress: result => onProgress?.(result),
      });
    } finally {
      if (signal) signal.removeEventListener('abort', abort);
      if (operationId && this.activeOperations.get(operationId) === controller) this.activeOperations.delete(operationId);
      this.applying -= 1;
      if (this.applying === 0 && !this.closed) this.onSnapshot(this.manager.snapshot);
    }
  }

  cancel(operationId: string): boolean {
    const controller = this.activeOperations.get(operationId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  async stop(): Promise<void> {
    this.closed = true;
    clearInterval(this.retryTimer);
    this.candidate = undefined;
    try { await this.manager.stop(); } finally { this.key.fill(0); }
  }
}

/** Keep progress, cancellation, and operation identity intact across production composition. */
export function createKeyboardExecutionBinding(
  getAdapter: () => Pick<KeyboardExecutionAdapter, 'applyTemporaryRgb'> | undefined,
): PeripheralExecutionPort['applyTemporaryRgb'] {
  return (peripheralId, color, onProgress, operationId, signal) => {
    const adapter = getAdapter();
    if (!adapter) return Promise.reject(new Error('Keyboard unavailable'));
    return adapter.applyTemporaryRgb(peripheralId, color, onProgress, operationId, signal);
  };
}

function peripheralSubsystemMessage(state: PeripheralSubsystemStatus['state'], writesEnabled: boolean): string {
  const messages: Readonly<Record<PeripheralSubsystemStatus['state'], string>> = {
    disabled: 'Keyboard support is disabled. Enable keyboard discovery in the local LumaByte settings to continue.',
    initializing: 'The keyboard subsystem is starting. Discovery will update shortly.',
    'discovery-in-progress': 'Searching for compatible USB keyboards.',
    'no-compatible-keyboard': 'No compatible keyboard is connected. Connect the registered Ghoul MK2 revision 0103 and refresh.',
    'keyboard-discovered': 'A Mancer Ghoul MK2 is available to register.',
    'keyboard-registered-connected': 'The registered Mancer Ghoul MK2 is connected.',
    'keyboard-registered-disconnected': 'The registered keyboard is disconnected. Reconnect it; lighting commands will not be replayed.',
    'hid-access-unavailable': 'Windows could not open the keyboard lighting interface. Close other RGB software, check device access, and restart LumaByte.',
    'hardware-communication-failure': 'Keyboard communication failed. Check the USB connection and other RGB software, then restart LumaByte.',
  };
  return !writesEnabled && (state === 'keyboard-discovered' || state === 'keyboard-registered-connected')
    ? `${messages[state]} Lighting writes are disabled while access is being qualified.`
    : messages[state];
}
