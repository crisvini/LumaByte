import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildServer } from './app.js';
import { DpapiCredentialReader } from './credential-reader.js';
import { DeviceRuntime } from './device-runtime.js';
import { importPocRegistration } from './poc-import.js';
import { loadServerConfiguration } from './runtime-config.js';
import { StateStore } from './state-store.js';

async function main(): Promise<void> {
  let store: StateStore | undefined;
  let devices: DeviceRuntime | undefined;
  let server: FastifyInstance | undefined;
  let configuredPort = 4780;

  try {
    const configuration = loadServerConfiguration();
    configuredPort = configuration.port;
    const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    store = await StateStore.open({
      directory: configuration.dataDirectory,
      server: { mode: configuration.mode, host: configuration.host, port: configuration.port },
    });

    if (configuration.mode === 'production') {
      try {
        const registrationPath = join(localAppData, 'LumaByte', 'poc-devices.json');
        const pocRegistration: unknown = JSON.parse(await readFile(registrationPath, 'utf8'));
        const current = store.snapshot;
        const imported = importPocRegistration(current, pocRegistration);
        if (JSON.stringify(imported) !== JSON.stringify(current)) {
          await store.update(() => imported);
        }
      } catch {
        // Keep the local service available if the optional PoC import is absent or invalid.
      }
    }

    devices = new DeviceRuntime({ store, credentialReader: new DpapiCredentialReader() });
    await devices.start();
    server = buildServer({
      mode: configuration.mode,
      port: configuration.port,
      apiServices: { store, devices, bootId: randomUUID() },
      onClose: async () => {
        await devices?.close();
        await store?.close();
      },
    });
    await server.listen({ host: configuration.host, port: configuration.port });

    const shutdown = (): void => {
      void server?.close().catch(() => {
        process.stderr.write('LumaByte could not close all local resources cleanly.\n');
        process.exitCode = 1;
      });
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    await server?.close().catch(() => undefined);
    await devices?.close().catch(() => undefined);
    await store?.close().catch(() => undefined);
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    const message = code === 'EADDRINUSE'
      ? `Port ${configuredPort} is already in use.`
      : error instanceof Error && error.message === 'Production web build is missing; run npm run build:web'
        ? error.message
        : error instanceof Error && error.message === 'Storage is unavailable'
          ? 'Local storage is unavailable; LumaByte could not start.'
          : 'LumaByte could not start with the configured local settings.';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
}

await main();
