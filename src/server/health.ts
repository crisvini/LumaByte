import type { Device } from '../shared/contracts.js';
import type { DeviceRuntimeDiagnostic, RuntimeDiagnostic } from './device-runtime.js';
import type { StorageHealth } from './state-store.js';
import type { RuntimeMode } from './runtime-config.js';

export interface HealthInput {
  readonly mode: RuntimeMode;
  readonly port: number;
  readonly storage: StorageHealth;
  readonly devices: readonly Device[];
  readonly runtimeDiagnostics: readonly RuntimeDiagnostic[];
}

export interface HealthDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly alias?: 'bulb-1' | 'bulb-2';
}

export interface HealthReportBody {
  readonly service: 'LumaByte';
  readonly version: '0.2.0';
  readonly mode: RuntimeMode;
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly status: 'ok' | 'degraded';
  readonly storage: StorageHealth;
  readonly devices: { readonly online: number; readonly offline: number; readonly unknown: number };
  readonly diagnostics: readonly HealthDiagnostic[];
}

export interface HealthReport {
  readonly httpStatus: 200 | 503;
  readonly body: HealthReportBody;
}

const diagnosticMessages: Readonly<Record<DeviceRuntimeDiagnostic, { code: string; message: string }>> = {
  credentials_unavailable: { code: 'credentials_unavailable', message: 'Local credentials are unavailable for a device.' },
  network_unavailable: { code: 'network_unavailable', message: 'The authorized local network is unavailable.' },
  configuration_incomplete: { code: 'device_configuration_incomplete', message: 'A registered device needs local configuration.' },
  device_disconnected: { code: 'device_disconnected', message: 'A local device is disconnected.' },
};

export function createHealthReport(input: HealthInput): HealthReport {
  const counts = { online: 0, offline: 0, unknown: 0 };
  for (const device of input.devices) counts[device.availability] += 1;

  const diagnostics: HealthDiagnostic[] = [];
  if (input.storage.status === 'degraded') {
    diagnostics.push({ code: 'storage_unavailable', message: 'Local storage is unavailable; metadata changes are disabled.' });
  } else if (input.storage.status === 'recovered') {
    diagnostics.push({ code: 'storage_recovered', message: 'Local state was recovered from a valid backup.' });
  }
  for (const item of input.runtimeDiagnostics) {
    const message = diagnosticMessages[item.status];
    if (message) diagnostics.push({ ...message, alias: item.alias });
  }

  const degraded = input.storage.status === 'degraded';
  return {
    httpStatus: degraded ? 503 : 200,
    body: {
      service: 'LumaByte',
      version: '0.2.0',
      mode: input.mode,
      host: '127.0.0.1',
      port: input.port,
      status: degraded ? 'degraded' : 'ok',
      storage: input.storage,
      devices: counts,
      diagnostics,
    },
  };
}
