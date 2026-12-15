import { homedir } from 'node:os';
import { join } from 'node:path';

export type RuntimeMode = 'development' | 'production';

export interface ServerConfiguration {
  readonly mode: RuntimeMode;
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly dataDirectory: string;
}

export function loadServerConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
  localAppData: string | undefined = environment.LOCALAPPDATA,
): ServerConfiguration {
  const modeValue = environment.LUMABYTE_MODE ?? 'development';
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

  const appDataRoot = localAppData ?? join(homedir(), 'AppData', 'Local');
  const configuredDirectory = environment.LUMABYTE_DATA_DIRECTORY;
  if (configuredDirectory?.toLowerCase().includes('%localappdata%') && !localAppData) {
    throw new Error('LOCALAPPDATA is required when LUMABYTE_DATA_DIRECTORY uses its placeholder');
  }
  const dataDirectory = configuredDirectory
    ? configuredDirectory.replace(/%LOCALAPPDATA%/gi, appDataRoot)
    : join(appDataRoot, 'LumaByte', modeValue);

  return { mode: modeValue, host, port, dataDirectory };
}
