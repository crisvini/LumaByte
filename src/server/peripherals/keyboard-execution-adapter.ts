import { randomUUID } from 'node:crypto';
import type { RgbColor } from '../../shared/contracts.js';
import { ghoulMk2Capabilities, peripheralSupportsRgb } from '../../shared/capabilities.js';
import type { PeripheralExecutionPort, PrivatePeripheralCandidate } from '../mixed-command-coordinator.js';
import type { StoredPeripheralRegistration } from '../state-schema.js';
import type { PeripheralSnapshot } from './types.js';
import { PeripheralManager, type KeyboardRgbOperationResult } from './peripheral-manager.js';
import { WindowsHidTransport } from './windows-hid-transport.js';

/** Private identity stays in this adapter and the native helper, never in public state. */
export class KeyboardExecutionAdapter implements PeripheralExecutionPort {
  readonly enabled = true;
  stateRevision = 0;
  private candidate: PrivatePeripheralCandidate | undefined;
  private snapshot: PeripheralSnapshot;
  private closed = false;
  private applying = 0;
  private identifying = false;
  private readonly retryTimer: NodeJS.Timeout;

  constructor(
    private readonly manager: PeripheralManager,
    private readonly transport: WindowsHidTransport,
    private readonly key: Buffer,
    private readonly registrations: () => readonly StoredPeripheralRegistration[],
  ) {
    this.snapshot = manager.snapshot;
    transport.setIdentityBinding(key);
    this.retryTimer = setInterval(() => this.refreshIdentity(), 1_500);
    this.retryTimer.unref();
  }

  currentGeneration(): number { return this.snapshot.generation; }
  listCandidates(): readonly PrivatePeripheralCandidate[] { return this.candidate ? [this.candidate] : []; }

  onSnapshot(snapshot: PeripheralSnapshot): void {
    if (this.closed) return;
    this.snapshot = snapshot;
    this.candidate = undefined;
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
    }).catch(() => undefined).finally(() => { this.identifying = false; });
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
    onProgress?: (result: KeyboardRgbOperationResult) => void,
  ): Promise<KeyboardRgbOperationResult> {
    const registration = this.registrations().find(item => item.id === peripheralId);
    if (!registration || this.getConnectionState(peripheralId) !== 'connected' || !this.supportsColor(peripheralId, color)) {
      throw new Error('Keyboard unavailable');
    }
    this.transport.setIdentityBinding(this.key, registration.identityFingerprint.toLowerCase());
    this.applying += 1;
    try {
      return await this.manager.applyTemporaryRgb(
        { r: color.red, g: color.green, b: color.blue },
        { onProgress },
      );
    } finally {
      this.applying -= 1;
      if (this.applying === 0 && !this.closed) this.onSnapshot(this.manager.snapshot);
    }
  }

  async stop(): Promise<void> {
    this.closed = true;
    clearInterval(this.retryTimer);
    this.candidate = undefined;
    try { await this.manager.stop(); } finally { this.key.fill(0); }
  }
}
