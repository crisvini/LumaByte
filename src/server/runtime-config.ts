import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export type RuntimeMode = 'development' | 'production';
export type PeripheralMode = 'disabled' | 'read-only' | 'temporary-rgb' | 'qualified-rgb' | 'advanced-lighting';

export interface ServerConfiguration {
  readonly mode: RuntimeMode;
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly dataDirectory: string;
  readonly peripheralMode: PeripheralMode;
}

export function loadServerConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
  localAppData: string | undefined = environment.LOCALAPPDATA,
): ServerConfiguration {
  const modeValue = environment.LUMABYTE_MODE ?? 'production';
  if (modeValue !== 'development' && modeValue !== 'production') {
    throw new Error('LUMABYTE_MODE must be development or production');
  }

  const host = environment.LUMABYTE_HOST ?? '127.0.0.1';
  if (host !== '127.0.0.1') {
    throw new Error('LumaByte must bind to 127.0.0.1');
  }

  const port = Number(environment.LUMABYTE_PORT ?? (modeValue === 'development' ? '4781' : '4780'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('LUMABYTE_PORT must be an integer between 1 and 65535');
  }

  if (environment.LUMABYTE_DATA_DIRECTORY !== undefined) {
    throw new Error('LUMABYTE_DATA_DIRECTORY is not supported; data storage is fixed under Local AppData');
  }

  const defaultPeripheralMode = modeValue === 'development' ? 'temporary-rgb' : 'disabled';
  const peripheralModeValue = environment.LUMABYTE_PERIPHERAL_MODE ?? defaultPeripheralMode;
  if (peripheralModeValue !== 'disabled' && peripheralModeValue !== 'read-only' &&
      peripheralModeValue !== 'temporary-rgb' && peripheralModeValue !== 'qualified-rgb' &&
      peripheralModeValue !== 'advanced-lighting') {
    throw new Error('LUMABYTE_PERIPHERAL_MODE must be disabled, read-only, temporary-rgb, qualified-rgb, or advanced-lighting');
  }
  if (modeValue === 'production' && peripheralModeValue === 'advanced-lighting') {
    throw new Error('Advanced lighting requires production qualification before it can run in production');
  }

  const appDataRoot = localAppData || join(homedir(), 'AppData', 'Local');
  if (!isAbsolute(appDataRoot)) {
    throw new Error('LOCALAPPDATA must be an absolute path');
  }
  const dataDirectory = join(appDataRoot, 'LumaByte', modeValue);

  return { mode: modeValue, host, port, dataDirectory, peripheralMode: peripheralModeValue };
}
