import { randomUUID } from 'node:crypto';
import type { RgbColor } from '../../shared/contracts.js';
import type { PeripheralExecutionPort, PrivatePeripheralCandidate } from '../mixed-command-coordinator.js';
import type { StoredPeripheralRegistration } from '../state-schema.js';
import type { PeripheralSnapshot } from './types.js';
import { PeripheralManager, type KeyboardRgbOperationResult } from './peripheral-manager.js';
import { WindowsHidTransport } from './windows-hid-transport.js';

const qualifiedColor: RgbColor = Object.freeze({ red: 254, green: 0, blue: 0 });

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
        model: 'Mancer Ghoul MK2', supportedColors: [qualifiedColor] };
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

  async applyTemporaryRgb(
    peripheralId: string,
    color: RgbColor,
    onProgress?: (result: KeyboardRgbOperationResult) => void,
  ): Promise<KeyboardRgbOperationResult> {
    const registration = this.registrations().find(item => item.id === peripheralId);
    if (!registration || this.getConnectionState(peripheralId) !== 'connected' ||
        color.red !== 254 || color.green !== 0 || color.blue !== 0) throw new Error('Keyboard unavailable');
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
