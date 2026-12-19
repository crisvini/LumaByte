import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { ghoulMk2Capabilities } from '../shared/capabilities.js';
import { buildServer } from './app.js';
import { DpapiCredentialReader } from './credential-reader.js';
import { DeviceRuntime } from './device-runtime.js';
import { closeManagementPipe, startManagementPipe } from './management-pipe.js';
import { createRotatingLogger, type LocalLogger } from './local-logger.js';
import { importPocRegistration } from './poc-import.js';
import { loadServerConfiguration } from './runtime-config.js';
import { StateStore } from './state-store.js';
import { selectKeyboardLightingConfiguration } from './state-schema.js';
import { MixedCommandCoordinator, type PeripheralExecutionPort } from './mixed-command-coordinator.js';
import { readKeyboardIdentityKey } from './peripherals/identity-key.js';
import { createKeyboardExecutionBinding, KeyboardExecutionAdapter } from './peripherals/keyboard-execution-adapter.js';
import { PeripheralManager } from './peripherals/peripheral-manager.js';
import { WindowsHidTransport } from './peripherals/windows-hid-transport.js';
import type { PeripheralSubsystemStatus } from '../shared/contracts.js';
import { toPeripheralErrorCode } from './peripherals/types.js';

const boundedRgbProfile = Object.freeze({ maxOperationDurationMs: 3_000, maxFrames: 2, frameSchedulingIntervalMs: 1_200 });
const sustainedRgbProfile = Object.freeze({ maxOperationDurationMs: 3_000, maxFrames: 2, frameSchedulingIntervalMs: 100, sustained: true });
const developmentRgbProfile = Object.freeze({ ...sustainedRgbProfile, frameSchedulingIntervalMs: 30 });

function peripheralFailureStatus(error: unknown, writesEnabled: boolean, boundedContinuousRgb: boolean): PeripheralSubsystemStatus {
  const code = toPeripheralErrorCode(error);
  const accessFailure = code === 'access-denied' || code === 'busy' || code === 'helper-unavailable';
  return {
    state: accessFailure ? 'hid-access-unavailable' : 'hardware-communication-failure',
    writesEnabled,
    boundedContinuousRgb,
    message: accessFailure
      ? 'Windows could not open the keyboard lighting interface. Close other RGB software, check device access, and restart LumaByte.'
      : 'Keyboard communication failed. Check the USB connection and other RGB software, then restart LumaByte.',
  };
}

async function main(): Promise<void> {
  let store: StateStore | undefined;
  let devices: DeviceRuntime | undefined;
  let mixedCommands: MixedCommandCoordinator | undefined;
  let keyboard: KeyboardExecutionAdapter | undefined;
  let keyboardStarting: Promise<void> | undefined;
  let keyboardRetry: NodeJS.Timeout | undefined;
  let keyboardVersion = 0;
  let keyboardStopping = false;
  let keyboardFailure: unknown;
  let peripheralPort: PeripheralExecutionPort | undefined;
  let startKeyboard: (() => Promise<void>) | undefined;
  let peripheralStatus: PeripheralSubsystemStatus = {
    state: 'disabled', writesEnabled: false, boundedContinuousRgb: false,
    message: 'Keyboard support is disabled. Enable keyboard discovery in the local LumaByte settings to continue.',
  };
  let server: FastifyInstance | undefined;
  let managementPipe: Awaited<ReturnType<typeof startManagementPipe>>;
  let logger: LocalLogger | undefined;
  let shutdownStarted = false;
  let configuredPort = 4780;
  let mode: 'development' | 'production' = 'production';

  try {
    const configuration = loadServerConfiguration();
    configuredPort = configuration.port;
    mode = configuration.mode;
    const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    store = await StateStore.open({
      directory: configuration.dataDirectory,
      server: { mode: configuration.mode, host: configuration.host, port: configuration.port },
    });
    try {
      logger = await createRotatingLogger(configuration.dataDirectory);
      if (store.health.status === 'degraded') await logger.record({ code: 'storage_unavailable', mode });
      else if (store.health.status === 'recovered') await logger.record({ code: 'storage_recovered', mode });
    } catch {
      logger = undefined;
    }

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

    devices = new DeviceRuntime({
      store,
      credentialReader: new DpapiCredentialReader(),
      onStatusChange: event => {
        const code = event.diagnostic === 'credentials_unavailable'
          ? 'credential_unavailable'
          : event.diagnostic === 'network_unavailable'
            ? 'network_unavailable'
            : event.availability === 'online'
              ? 'device_connected'
              : 'device_disconnected';
        return logger?.record({ code, mode, alias: event.alias });
      },
      onDiscoveryCompleted: count => logger?.record({ code: 'device_discovery_completed', mode, count }),
      onCommandResult: result => mixedCommands?.observeLampResult(result),
    });
    await devices.start();
    const peripheralMode = configuration.peripheralMode;
    const writesEnabled = peripheralMode === 'temporary-rgb' || peripheralMode === 'qualified-rgb' || peripheralMode === 'advanced-lighting';
    const boundedContinuousRgb = peripheralMode === 'qualified-rgb';
    const sustainedRgb = peripheralMode === 'advanced-lighting';
    const activeRgbProfile = configuration.mode === 'development' ? developmentRgbProfile : sustainedRgbProfile;
    if (peripheralMode !== 'disabled') {
      peripheralStatus = {
        state: process.platform === 'win32' ? 'initializing' : 'hardware-communication-failure',
        writesEnabled: false,
        boundedContinuousRgb: false,
        message: process.platform === 'win32'
          ? 'The keyboard subsystem is starting. Discovery will update shortly.'
          : 'The USB keyboard subsystem requires Windows.',
      };
    }
    if (peripheralMode !== 'disabled' && process.platform === 'win32') {
      const ensureKeyboard = (): Promise<void> => {
        if (keyboardStopping || keyboard) return Promise.resolve();
        if (keyboardStarting) return keyboardStarting;
        keyboardStarting = (async () => {
          let key: Buffer | undefined;
          let nextKeyboard: KeyboardExecutionAdapter | undefined;
          try {
            key = await readKeyboardIdentityKey(store!.snapshot.peripherals.length === 0, configuration.mode);
            if (keyboardStopping) { key.fill(0); return; }
            const transport = new WindowsHidTransport();
            const manager = new PeripheralManager({
              transport,
              rgbCapabilities: ghoulMk2Capabilities.rgb,
              ...(boundedContinuousRgb && { continuousRgbConfiguration: boundedRgbProfile }),
              ...(sustainedRgb && { continuousRgbConfiguration: activeRgbProfile }),
              onStateChange: snapshot => nextKeyboard?.onSnapshot(snapshot),
            });
            nextKeyboard = new KeyboardExecutionAdapter(manager, transport, key, () => store!.snapshot.peripherals, {
              writesEnabled,
              boundedContinuousRgb,
              sustainedRgb,
              ...(sustainedRgb && { frameSchedulingIntervalMs: activeRgbProfile.frameSchedulingIntervalMs }),
              ...(sustainedRgb && { saveColor: async (keyboardId: string, color: import('../shared/contracts.js').RgbColor) => {
                await store!.update(snapshot => {
                  if (!snapshot.peripherals.some(item => item.id === keyboardId)) throw new Error('Keyboard unavailable');
                  return { ...snapshot, keyboardLighting: selectKeyboardLightingConfiguration(
                    snapshot.keyboardLighting, keyboardId, { mode: 'static', color },
                  ) };
                });
              } }),
            });
            key = undefined;
            await manager.start();
            if (keyboardStopping) { await nextKeyboard.stop(); return; }
            keyboard = nextKeyboard;
            keyboardFailure = undefined;
            keyboardVersion += 1;
            if (keyboardRetry) clearInterval(keyboardRetry);
            keyboardRetry = undefined;
          } catch (error) {
            key?.fill(0);
            await nextKeyboard?.stop().catch(() => undefined);
            keyboardFailure = error;
            peripheralStatus = peripheralFailureStatus(error, writesEnabled, boundedContinuousRgb);
          }
        })().finally(() => { keyboardStarting = undefined; });
        return keyboardStarting;
      };
      startKeyboard = ensureKeyboard;
      peripheralPort = {
        enabled: true,
        writesEnabled,
        boundedContinuousRgb,
        sustainedRgb,
        get stateRevision() { return keyboardVersion + (keyboard?.stateRevision ?? 0); },
        getSubsystemStatus: () => keyboard?.getSubsystemStatus() ?? (keyboardFailure
          ? peripheralFailureStatus(keyboardFailure, writesEnabled, boundedContinuousRgb)
          : peripheralStatus),
        currentGeneration: () => keyboard?.currentGeneration() ?? 0,
        listCandidates: () => keyboard?.listCandidates() ?? [],
        getConnectionState: id => keyboard?.getConnectionState(id) ?? 'unavailable',
        supportsColor: (id, color) => keyboard?.supportsColor(id, color) ?? false,
        activeLightingSessions: () => keyboard?.activeLightingSessions() ?? [],
        updateLightingParameters: (id, operationId, settings) =>
          keyboard?.updateLightingParameters(id, operationId, settings) ?? false,
        applyTemporaryRgb: createKeyboardExecutionBinding(() => keyboard),
        applyLightingConfiguration: (id, configuration, onProgress, operationId, signal) =>
          keyboard?.applyLightingConfiguration(id, configuration, onProgress, operationId, signal)
            ?? Promise.reject(new Error('Keyboard unavailable')),
      };
    }
    mixedCommands = new MixedCommandCoordinator({ devices, ...(peripheralPort && { peripherals: peripheralPort }) });
    server = buildServer({
      mode: configuration.mode,
      port: configuration.port,
      apiServices: { store, devices, mixedCommands, bootId: randomUUID() },
      onClose: async () => {
        keyboardStopping = true;
        if (keyboardRetry) clearInterval(keyboardRetry);
        await keyboardStarting;
        await keyboard?.stop();
        await devices?.close();
        await logger?.record({ code: 'server_stopped', mode });
        await logger?.close();
        await store?.close();
      },
    });
    await server.listen({ host: configuration.host, port: configuration.port });
    if (startKeyboard) {
      void startKeyboard();
      keyboardRetry = setInterval(() => { void startKeyboard?.(); }, 5_000);
      keyboardRetry.unref();
    }
    const shutdown = (): void => {
      if (shutdownStarted) return;
      shutdownStarted = true;
      void (async () => {
        try {
          await server?.close();
        } catch {
          process.stderr.write('LumaByte could not close all local resources cleanly.\n');
          process.exitCode = 1;
        } finally {
          try {
            await closeManagementPipe(managementPipe);
          } catch {
            process.stderr.write('LumaByte could not close its local management channel cleanly.\n');
            process.exitCode = 1;
          }
          if (configuration.mode === 'development' && process.connected) process.disconnect();
        }
      })();
    };
    if (configuration.mode === 'production' && process.platform === 'win32') {
      managementPipe = await startManagementPipe(shutdown);
    }
    await logger?.record({ code: 'server_started', mode });
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    if (configuration.mode === 'development' && process.send) {
      process.on('message', message => { if (message === 'shutdown') shutdown(); });
    }
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (code === 'EADDRINUSE') await logger?.record({ code: 'port_in_use', mode });
    await server?.close().catch(() => undefined);
    keyboardStopping = true;
    if (keyboardRetry) clearInterval(keyboardRetry);
    await keyboardStarting?.catch(() => undefined);
    await keyboard?.stop().catch(() => undefined);
    await devices?.close().catch(() => undefined);
    await logger?.close().catch(() => undefined);
    await store?.close().catch(() => undefined);
    const message = code === 'EADDRINUSE'
      ? `Port ${configuredPort} is already in use.`
      : error instanceof Error && error.message === 'Production web build is missing; run npm run build:web'
        ? error.message
        : error instanceof Error && error.message === 'Storage is unavailable'
          ? 'Local storage is unavailable; LumaByte could not start.'
          : 'LumaByte could not start with the configured local settings.';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
    await closeManagementPipe(managementPipe).catch(() => undefined);
  }
}

await main();
