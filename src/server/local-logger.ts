import { appendFile, mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { DeviceAlias } from '../shared/capabilities.js';
import type { RuntimeMode } from './runtime-config.js';

export type LocalLogCode =
  | 'server_started'
  | 'server_stopped'
  | 'port_in_use'
  | 'storage_unavailable'
  | 'storage_recovered'
  | 'credential_unavailable'
  | 'network_unavailable'
  | 'device_connected'
  | 'device_disconnected'
  | 'device_discovery_completed';

export interface LocalLogEvent {
  readonly code: LocalLogCode;
  readonly mode: RuntimeMode;
  readonly alias?: DeviceAlias;
  readonly count?: number;
}

export interface LocalLogger {
  record(event: LocalLogEvent): Promise<void>;
  close(): Promise<void>;
}

export interface RotatingLoggerOptions {
  readonly maxBytes?: number;
  readonly files?: number;
}

const allowedCodes = new Set<LocalLogCode>([
  'server_started',
  'server_stopped',
  'port_in_use',
  'storage_unavailable',
  'storage_recovered',
  'credential_unavailable',
  'network_unavailable',
  'device_connected',
  'device_disconnected',
  'device_discovery_completed',
]);

function safeEvent(value: LocalLogEvent): LocalLogEvent | undefined {
  if (!value || typeof value !== 'object' || !allowedCodes.has(value.code) ||
      (value.mode !== 'development' && value.mode !== 'production')) return undefined;
  const alias = value.alias === 'bulb-1' || value.alias === 'bulb-2' ? value.alias : undefined;
  const count = Number.isSafeInteger(value.count) && Number(value.count) >= 0 && Number(value.count) <= 100
    ? Number(value.count)
    : undefined;
  return { code: value.code, mode: value.mode, ...(alias && { alias }), ...(count !== undefined && { count }) };
}

function errorCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

class RotatingFileLogger implements LocalLogger {
  private readonly directory: string;
  private readonly maxBytes: number;
  private readonly files: number;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(dataDirectory: string, options: Required<RotatingLoggerOptions>) {
    this.directory = join(dataDirectory, 'logs');
    this.maxBytes = options.maxBytes;
    this.files = options.files;
  }

  record(event: LocalLogEvent): Promise<void> {
    if (this.closed) return Promise.resolve();
    const safe = safeEvent(event);
    if (!safe) return Promise.resolve();
    const operation = this.queue.then(() => this.write(safe));
    this.queue = operation.catch(() => undefined);
    return operation;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.queue;
  }

  private async write(event: LocalLogEvent): Promise<void> {
    try {
      await mkdir(this.directory, { recursive: true });
      const current = join(this.directory, 'app.log');
      const line = `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`;
      const currentSize = await stat(current).then(file => file.size).catch(error => errorCode(error) === 'ENOENT' ? 0 : Promise.reject(error));
      if (currentSize > 0 && currentSize + Buffer.byteLength(line) > this.maxBytes) await this.rotate();
      await appendFile(current, line, { encoding: 'utf8' });
    } catch {
      throw new Error('Local logging is unavailable');
    }
  }

  private async rotate(): Promise<void> {
    const current = join(this.directory, 'app.log');
    for (let index = this.files - 1; index >= 1; index -= 1) {
      const source = index === 1 ? current : join(this.directory, `app.${index - 1}.log`);
      const target = join(this.directory, `app.${index}.log`);
      if (!(await fileExists(source))) continue;
      if (await fileExists(target)) await rm(target, { force: true });
      await rename(source, target);
    }
  }
}

export async function createRotatingLogger(
  dataDirectory: string,
  options: RotatingLoggerOptions = {},
): Promise<LocalLogger> {
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const files = options.files ?? 3;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 128 || !Number.isInteger(files) || files < 1 || files > 3) {
    throw new Error('Logger rotation limits are invalid');
  }
  const logger = new RotatingFileLogger(dataDirectory, { maxBytes, files });
  await mkdir(join(dataDirectory, 'logs'), { recursive: true });
  return logger;
}
