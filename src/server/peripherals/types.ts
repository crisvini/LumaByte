export const GHOUL_MK2_METADATA = Object.freeze({
  manufacturer: 'EVision / Mancer',
  model: 'Mancer Ghoul MK2',
  revision: '0103',
  interface: 'MI_01',
  usagePage: 0xff1c,
  usage: 0x0092,
  reportId: 0x04,
  inputReportBytes: 64,
  outputReportBytes: 64,
});

export type PeripheralState =
  | 'disconnected'
  | 'discovering'
  | 'available'
  | 'connecting'
  | 'connected'
  | 'disconnecting'
  | 'reconnecting'
  | 'error'
  | 'unsupported';

export type PeripheralErrorCode =
  | 'busy'
  | 'access-denied'
  | 'disconnected'
  | 'helper-unavailable'
  | 'helper-crashed'
  | 'helper-timeout'
  | 'protocol-error'
  | 'cancelled'
  | 'ambiguous-device'
  | 'io-error';

export type HidDiscoveryResult =
  | { readonly kind: 'supported' }
  | { readonly kind: 'none' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'ambiguous' };

export interface HidPeripheralTransport {
  discover(): Promise<HidDiscoveryResult>;
  open(): Promise<void>;
  isConnected(deadlineAt?: number, signal?: AbortSignal): Promise<boolean>;
  prepareRgbOperation(deadlineAt: number, signal?: AbortSignal): Promise<void>;
  transmitOutputReport(report: Uint8Array, timeoutMs: number, signal?: AbortSignal): Promise<Uint8Array>;
  finishRgbOperation(deadlineAt: number, signal?: AbortSignal): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
  dispose(): Promise<void>;
}

export interface PeripheralSnapshot {
  readonly state: PeripheralState;
  readonly generation: number;
  readonly device: typeof GHOUL_MK2_METADATA | null;
  readonly error: PeripheralErrorCode | null;
}

export function toPeripheralErrorCode(error: unknown): PeripheralErrorCode {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = error.code;
    if (code === 'busy' || code === 'access-denied' || code === 'disconnected'
      || code === 'helper-unavailable' || code === 'helper-crashed'
      || code === 'helper-timeout' || code === 'protocol-error'
      || code === 'cancelled' || code === 'ambiguous-device' || code === 'io-error') {
      return code;
    }
  }
  return 'io-error';
}
