import { describe, expect, test, vi } from 'vitest';
import { createKeyboardExecutionBinding, KeyboardExecutionAdapter } from '../../src/server/peripherals/keyboard-execution-adapter.js';
import { PeripheralManager, type ContinuousRgbOperationResult } from '../../src/server/peripherals/peripheral-manager.js';
import { WindowsHidTransport, type HidHelperChannel, type HidHelperRuntimeInfo } from '../../src/server/peripherals/windows-hid-transport.js';
import type { PeripheralSnapshot } from '../../src/server/peripherals/types.js';
import { GHOUL_MK2_METADATA } from '../../src/server/peripherals/types.js';
import { MixedCommandCoordinator, type PeripheralExecutionPort } from '../../src/server/mixed-command-coordinator.js';
import { selectKeyboardLightingConfiguration } from '../../src/server/state-schema.js';
import type { KeyboardLightingSelection } from '../../src/shared/contracts.js';

const fingerprint = `hmac-sha256:${'a'.repeat(64)}`;
const snapshot: PeripheralSnapshot = { state: 'connected', generation: 1, device: GHOUL_MK2_METADATA, error: null };

describe('keyboard execution adapter', () => {
  test('keeps read-only discovery registerable while refusing every RGB write', async () => {
    const apply = vi.fn(async () => ({ state: 'acknowledged' }));
    const manager = { snapshot, applyTemporaryRgb: apply, stop: vi.fn() } as unknown as PeripheralManager;
    const transport = { setIdentityBinding: vi.fn(), identityFingerprint: vi.fn(async () => fingerprint) } as unknown as WindowsHidTransport;
    const registrations: Array<{ id: string; name: string; model: 'Mancer Ghoul MK2'; identityFingerprint: string }> = [];
    const adapter = new KeyboardExecutionAdapter(manager, transport, Buffer.alloc(32, 1), () => registrations, {
      writesEnabled: false,
      boundedContinuousRgb: false,
    });
    adapter.onSnapshot(snapshot);
    await vi.waitFor(() => expect(adapter.listCandidates()).toHaveLength(1));

    expect(adapter.getSubsystemStatus()).toMatchObject({ state: 'keyboard-discovered', writesEnabled: false });
    registrations.push({ id: 'one', name: 'Keyboard', model: 'Mancer Ghoul MK2', identityFingerprint: fingerprint });
    expect(adapter.getSubsystemStatus()).toMatchObject({ state: 'keyboard-registered-connected', writesEnabled: false });
    await expect(adapter.applyTemporaryRgb('one', { red: 254, green: 0, blue: 0 })).rejects.toThrow();
    expect(apply).not.toHaveBeenCalled();
  });

  test.each([
    [{ state: 'disconnected', generation: 2, device: null, error: null }, [], 'no-compatible-keyboard'],
    [{ state: 'disconnected', generation: 2, device: null, error: null }, [{ id: 'one', name: 'Keyboard', model: 'Mancer Ghoul MK2' as const, identityFingerprint: fingerprint }], 'keyboard-registered-disconnected'],
    [{ state: 'discovering', generation: 2, device: null, error: null }, [], 'discovery-in-progress'],
    [{ state: 'error', generation: 2, device: null, error: 'access-denied' }, [], 'hid-access-unavailable'],
    [{ state: 'error', generation: 2, device: null, error: 'protocol-error' }, [], 'hardware-communication-failure'],
  ] as const)('reports actionable subsystem status %s', async (current, registrations, expected) => {
    const manager = { snapshot: current, stop: vi.fn() } as unknown as PeripheralManager;
    const transport = { setIdentityBinding: vi.fn(), identityFingerprint: vi.fn(async () => fingerprint) } as unknown as WindowsHidTransport;
    const adapter = new KeyboardExecutionAdapter(manager, transport, Buffer.alloc(32, 1), () => registrations as never);
    adapter.onSnapshot(current as PeripheralSnapshot);
    expect(adapter.getSubsystemStatus().state).toBe(expected);
    await adapter.stop();
  });

  test('runs the fixed bounded production profile and cancels it by the public operation id', async () => {
    let resolveContinuous!: (result: unknown) => void;
    let signal: AbortSignal | undefined;
    const continuous = vi.fn((_value: unknown, options: { signal?: AbortSignal }) => {
      signal = options.signal;
      return new Promise(resolve => { resolveContinuous = resolve; });
    });
    const manager = { snapshot, applyContinuousRgb: continuous, stop: vi.fn() } as unknown as PeripheralManager;
    const transport = { setIdentityBinding: vi.fn(), identityFingerprint: vi.fn(async () => fingerprint) } as unknown as WindowsHidTransport;
    const adapter = new KeyboardExecutionAdapter(manager, transport, Buffer.alloc(32, 1), () => [
      { id: 'one', name: 'Keyboard', model: 'Mancer Ghoul MK2', identityFingerprint: fingerprint },
    ], { writesEnabled: true, boundedContinuousRgb: true });
    adapter.onSnapshot(snapshot);
    await vi.waitFor(() => expect(adapter.listCandidates()).toHaveLength(1));

    const request = adapter.applyTemporaryRgb('one', { red: 254, green: 0, blue: 0 }, undefined, 'public-operation');
    await vi.waitFor(() => expect(continuous).toHaveBeenCalledOnce());
    expect(adapter.cancel('public-operation')).toBe(true);
    expect(signal?.aborted).toBe(true);
    resolveContinuous({ state: 'cancelled', framesAcknowledged: 1, reportsAcknowledged: 7 });
    await expect(request).resolves.toMatchObject({ state: 'cancelled', framesAcknowledged: 1, reportsAcknowledged: 7 });
    expect(adapter.cancel('public-operation')).toBe(false);
  });

  test('replaces a sustained color after the previous frame ends and coalesces queued requests', async () => {
    const completions: Array<(value: unknown) => void> = [];
    const continuous = vi.fn((value: unknown) => { void value; return new Promise(resolve => { completions.push(resolve); }); });
    const stopAfterFrame = vi.fn(() => {
      completions[0]?.({ state: 'cancelled', framesAcknowledged: 1, reportsAcknowledged: 7 });
      return true;
    });
    const manager = {
      snapshot, applyContinuousRgb: continuous, stopContinuousAfterFrame: stopAfterFrame,
      waitForContinuousIdle: vi.fn(async () => undefined), pollNow: vi.fn(async () => undefined), stop: vi.fn(),
    } as unknown as PeripheralManager;
    const transport = { setIdentityBinding: vi.fn(), identityFingerprint: vi.fn(async () => fingerprint) } as unknown as WindowsHidTransport;
    const adapter = new KeyboardExecutionAdapter(manager, transport, Buffer.alloc(32, 1), () => [
      { id: 'one', name: 'Keyboard', model: 'Mancer Ghoul MK2', identityFingerprint: fingerprint },
    ], { writesEnabled: true, sustainedRgb: true, saveColor: vi.fn(async () => undefined) });
    adapter.onSnapshot(snapshot);
    await vi.waitFor(() => expect(adapter.listCandidates()).toHaveLength(1));

    const first = adapter.applyTemporaryRgb('one', { red: 254, green: 0, blue: 0 }, undefined, 'first');
    await vi.waitFor(() => expect(continuous).toHaveBeenCalledTimes(1));
    const second = adapter.applyTemporaryRgb('one', { red: 0, green: 254, blue: 0 }, undefined, 'second');
    const secondResult = second.catch(error => error);
    const third = adapter.applyTemporaryRgb('one', { red: 0, green: 0, blue: 254 }, undefined, 'third');

    await expect(first).resolves.toMatchObject({ state: 'cancelled' });
    expect(await secondResult).toBeInstanceOf(Error);
    await vi.waitFor(() => expect(continuous).toHaveBeenCalledTimes(2));
    expect(continuous.mock.calls[1]?.[0]).toEqual({ r: 0, g: 0, b: 254 });
    expect(stopAfterFrame).toHaveBeenCalledOnce();
    completions[1]?.({ state: 'cancelled', framesAcknowledged: 1, reportsAcknowledged: 7 });
    await third;
    await adapter.stop();
  });

  test('transitions a shared color to sustained static while preserving and exposing the prior effect', async () => {
    const previousEffect = { effect: 'breathing' as const, colors: [{ red: 0, green: 0, blue: 254 }], brightnessPercent: 60, speed: 3 };
    let selection: KeyboardLightingSelection[] = [{ keyboardId: 'one', configuration: { mode: 'effect', effect: previousEffect } }];
    let progressCallback: ((value: ContinuousRgbOperationResult) => void) | undefined;
    const progress: ContinuousRgbOperationResult = {
      id: 'internal-session', generation: 1, state: 'running', requestedRgb: { r: 30, g: 60, b: 90 },
      encodedRgb: { r: 30, g: 60, b: 90 }, framesAttempted: 1, framesAcknowledged: 1, reportsAcknowledged: 7,
      metrics: {
        frameSchedulingIntervalMs: 100, frameStartCount: 1, missedFrameSlots: 0,
        maximumStartLatenessMs: 0, meanFrameIntervalMs: null, minimumFrameIntervalMs: null,
        maximumFrameIntervalMs: 0, transportErrorCount: 0,
      },
      startedAt: '2026-12-18T14:00:00.000Z', endedAt: null, transmissionEndedAt: null, cleanupCompletedAt: null,
      actualElapsedDurationMs: 100, transmissionElapsedDurationMs: 100, cancellationReason: null,
      disconnectOrShutdownReason: null, stopReason: null, physicalObservation: null, errorCode: null,
    };
    const continuous = vi.fn((_value: unknown, options: { signal?: AbortSignal; onProgress?: (value: ContinuousRgbOperationResult) => void }) => {
      progressCallback = options.onProgress;
      return new Promise<ContinuousRgbOperationResult>(resolve => {
        options.signal?.addEventListener('abort', () => resolve({ ...progress, state: 'cancelled', errorCode: 'cancelled', stopReason: 'cancelled' }), { once: true });
      });
    });
    const manager = { snapshot, applyContinuousRgb: continuous, stop: vi.fn() } as unknown as PeripheralManager;
    const transport = { setIdentityBinding: vi.fn(), identityFingerprint: vi.fn(async () => fingerprint) } as unknown as WindowsHidTransport;
    const saveColor = vi.fn(async (keyboardId: string, color: { red: number; green: number; blue: number }) => {
      selection = [...selectKeyboardLightingConfiguration(selection, keyboardId, { mode: 'static', color })];
    });
    const adapter = new KeyboardExecutionAdapter(manager, transport, Buffer.alloc(32, 1), () => [
      { id: 'one', name: 'Keyboard', model: 'Mancer Ghoul MK2', identityFingerprint: fingerprint },
    ], { writesEnabled: true, sustainedRgb: true, saveColor });
    adapter.onSnapshot(snapshot);
    await vi.waitFor(() => expect(adapter.listCandidates()).toHaveLength(1));

    const color = { red: 30, green: 60, blue: 90 };
    const request = adapter.applyTemporaryRgb('one', color, undefined, 'shared-group-color');
    await vi.waitFor(() => expect(continuous).toHaveBeenCalledOnce());
    expect(saveColor).toHaveBeenCalledWith('one', color);
    expect(selection[0]?.configuration).toEqual({ mode: 'static', color });
    expect(selection[0]?.previousEffect).toEqual(previousEffect);
    expect(adapter.activeLightingSessions()[0]?.status).toBe('starting');
    progressCallback?.(progress);
    expect(adapter.activeLightingSessions()).toMatchObject([{
      keyboardId: 'one', operationId: 'shared-group-color', configuration: { mode: 'static', color },
      status: 'active', currentColor: color, framesAcknowledged: 1, reportsAcknowledged: 7,
      metrics: { frameSchedulingIntervalMs: 100, frameStartCount: 1, missedFrameSlots: 0, transportErrorCount: 0 },
    }]);
    expect(continuous.mock.calls[0]?.[1]).not.toHaveProperty('renderFrame');

    expect(adapter.updateLightingParameters('one', 'shared-group-color', { mode: 'static', color })).toBe(false);
    expect(adapter.cancel('shared-group-color')).toBe(true);
    await expect(request).resolves.toMatchObject({ state: 'cancelled' });
    expect(adapter.activeLightingSessions()).toEqual([]);

    const coordinator = new MixedCommandCoordinator({ peripherals: adapter, devices: {} });
    const configuration = { mode: 'effect' as const, effect: {
      effect: 'cloud' as const, colors: [color], speed: 5, brightnessPercent: 80,
    } };
    coordinator.submit('cloud', { type: 'keyboard', keyboardId: 'one' }, { type: 'keyboard-lighting', configuration },
      [{ type: 'keyboard', id: 'one' }]);
    await vi.waitFor(() => expect(continuous).toHaveBeenCalledTimes(2));
    progressCallback?.(progress);
    const adjusted = { ...configuration, effect: { ...configuration.effect, speedMultiplier: 2, direction: 'reverse' as const } };
    expect(coordinator.updateLightingParameters('one', adjusted)).toMatchObject({ operationId: 'cloud', action: { configuration: adjusted } });
    expect(adapter.activeLightingSessions()[0]?.configuration).toEqual(adjusted);
    expect(coordinator.updateLightingParameters('one', { mode: 'static', color })).toBeUndefined();
    expect(continuous).toHaveBeenCalledTimes(2);
    expect(coordinator.cancelKeyboardOperation('cloud')).toBe(true);
    await vi.waitFor(() => expect(adapter.activeLightingSessions()).toEqual([]));
    await adapter.stop();
  });

  test('production composition forwards progress, operation identity, and cancellation to the keyboard adapter', async () => {
    let finish!: (result: ContinuousRgbOperationResult) => void;
    let adapterSignal: AbortSignal | undefined;
    const color = { red: 254, green: 0, blue: 0 } as const;
    const progress: ContinuousRgbOperationResult = {
      id: 'internal-operation', generation: 1, state: 'running',
      requestedRgb: { r: 254, g: 0, b: 0 }, encodedRgb: { r: 254, g: 0, b: 0 },
      framesAttempted: 1, framesAcknowledged: 1, reportsAcknowledged: 7,
      startedAt: '2026-12-18T14:00:00.000Z', endedAt: null, transmissionEndedAt: null,
      cleanupCompletedAt: null, actualElapsedDurationMs: 100, transmissionElapsedDurationMs: 100,
      cancellationReason: null, disconnectOrShutdownReason: null, stopReason: null,
      physicalObservation: null, errorCode: null,
    };
    const cancelled: ContinuousRgbOperationResult = {
      ...progress, state: 'cancelled', endedAt: '2026-12-18T14:00:01.000Z',
      cleanupCompletedAt: '2026-12-18T14:00:01.000Z', cancellationReason: 'requested',
      stopReason: 'cancelled', errorCode: 'cancelled',
    };
    const adapter = {
      applyTemporaryRgb: vi.fn((...args: Parameters<KeyboardExecutionAdapter['applyTemporaryRgb']>) => {
        const onProgress = args[2];
        const operationId = args[3];
        const signal = args[4];
        expect(operationId).toBe('mixed-cancel');
        adapterSignal = signal;
        onProgress?.(progress);
        return new Promise<ContinuousRgbOperationResult>(resolve => { finish = resolve; });
      }),
    } as unknown as KeyboardExecutionAdapter;
    const applyTemporaryRgb = createKeyboardExecutionBinding(() => adapter);
    const peripherals: PeripheralExecutionPort = {
      enabled: true,
      currentGeneration: () => 1,
      listCandidates: () => [],
      getConnectionState: () => 'connected',
      supportsColor: () => true,
      applyTemporaryRgb,
    };
    const coordinator = new MixedCommandCoordinator({ devices: {}, peripherals });
    coordinator.submit('mixed-cancel', { type: 'keyboard', keyboardId: 'keyboard' }, { type: 'color', color }, [
      { type: 'keyboard', id: 'keyboard' },
    ]);
    await vi.waitFor(() => expect(coordinator.operationResults()[0]?.members[0]).toMatchObject({
      status: 'transmitting', keyboardAcknowledgedReports: 7, keyboardFramesAcknowledged: 1,
    }));

    expect(coordinator.cancelKeyboardOperation('mixed-cancel')).toBe(true);
    expect(adapterSignal?.aborted).toBe(true);
    finish(cancelled);
    await vi.waitFor(() => expect(coordinator.operationResults()[0]?.members[0]?.status).toBe('cancelled'));
  });

  test('binds the connected identity and refuses a different registered keyboard', async () => {
    const apply = vi.fn(async () => ({ state: 'acknowledged' }));
    const manager = { snapshot, applyTemporaryRgb: apply, stop: vi.fn() } as unknown as PeripheralManager;
    const transport = { setIdentityBinding: vi.fn(), identityFingerprint: vi.fn(async () => fingerprint) } as unknown as WindowsHidTransport;
    const registrations = [{ id: 'one', name: 'Keyboard', model: 'Mancer Ghoul MK2' as const, identityFingerprint: fingerprint },
      { id: 'other', name: 'Other', model: 'Mancer Ghoul MK2' as const, identityFingerprint: `hmac-sha256:${'b'.repeat(64)}` }];
    const adapter = new KeyboardExecutionAdapter(manager, transport, Buffer.alloc(32, 1), () => registrations);
    adapter.onSnapshot(snapshot);
    await vi.waitFor(() => expect(adapter.listCandidates()).toHaveLength(1));
    expect(adapter.getConnectionState('one')).toBe('connected');
    expect(adapter.getConnectionState('other')).toBe('disconnected');
    await expect(adapter.applyTemporaryRgb('other', { red: 254, green: 0, blue: 0 })).rejects.toThrow();
    await expect(adapter.applyTemporaryRgb('one', { red: 0, green: 0, blue: 0 })).rejects.toThrow();
    await adapter.applyTemporaryRgb('one', { red: 254, green: 0, blue: 0 });
    expect(transport.setIdentityBinding).toHaveBeenLastCalledWith(expect.any(Buffer), fingerprint);
    expect(apply).toHaveBeenCalledOnce();
    adapter.onSnapshot({ state: 'disconnected', generation: 2, device: null, error: null });
    expect(adapter.listCandidates()).toHaveLength(0);
    expect(adapter.getConnectionState('one')).toBe('disconnected');
  });

  test('does not publish an identity that resolves after a generation change', async () => {
    let resolveIdentity!: (value: string) => void;
    const identity = new Promise<string>(resolve => { resolveIdentity = resolve; });
    const manager = { snapshot } as PeripheralManager;
    const transport = { setIdentityBinding: vi.fn(), identityFingerprint: () => identity } as unknown as WindowsHidTransport;
    const adapter = new KeyboardExecutionAdapter(manager, transport, Buffer.alloc(32, 1), () => []);
    adapter.onSnapshot(snapshot);
    adapter.onSnapshot({ state: 'disconnected', generation: 2, device: null, error: null });
    resolveIdentity(fingerprint);
    await identity;
    await Promise.resolve();
    expect(adapter.listCandidates()).toHaveLength(0);
  });

  test('dispatches a mixed operation through the real manager and adapter with independent fixture outcomes', async () => {
    let connected = false;
    let reports = 0;
    const transport = {
      setIdentityBinding: vi.fn(), identityFingerprint: async () => fingerprint,
      discover: async () => ({ kind: 'supported' as const }),
      open: async () => { connected = true; }, isConnected: async () => connected,
      prepareRgbOperation: async () => { connected = true; },
      transmitOutputReport: async (report: Uint8Array) => { reports += 1; return report.slice(); },
      finishRgbOperation: async () => { connected = false; },
      close: async () => { connected = false; }, abort: async () => { connected = false; }, dispose: async () => undefined,
    };
    const manager = new PeripheralManager({ transport, now: () => 0, pollIntervalMs: 60_000,
      onStateChange: state => adapter?.onSnapshot(state) });
    const adapter = new KeyboardExecutionAdapter(manager, transport as unknown as WindowsHidTransport, Buffer.alloc(32, 1),
      () => [{ id: 'keyboard', name: 'Keyboard', model: 'Mancer Ghoul MK2', identityFingerprint: fingerprint }]);
    try {
      await manager.start();
      await vi.waitFor(() => expect(adapter.getConnectionState('keyboard')).toBe('connected'));
      const coordinator = new MixedCommandCoordinator({
        peripherals: adapter,
        devices: { submitCollectiveCommand: (commandId, target, deviceId) => ({
          commandId, target, status: 'confirmed', results: [{ deviceId, status: 'confirmed' }],
        }) },
      });
      coordinator.submit('mixed', { type: 'group', groupId: 'group' }, { type: 'color', color: { red: 254, green: 0, blue: 0 } },
        [{ type: 'lamp', id: 'lamp' }, { type: 'keyboard', id: 'keyboard' }]);
      await vi.waitFor(() => expect(coordinator.operationResults()[0]?.members.map(item => item.status)).toEqual(['confirmed', 'acknowledged']));
      expect(reports).toBe(7);
    } finally {
      await adapter.stop();
    }
  });

  test('completes a coordinator command when identity preparation consumes most of its separate budget', async () => {
    let now = 0;
    let channelCount = 0;
    let reportsSent = 0;
    const runtimeInfo: HidHelperRuntimeInfo = { architecture: 'x64', sessionId: 1 };
    const channelFactory = (): HidHelperChannel => {
      const channelIndex = channelCount++;
      return {
        ready: Promise.resolve(runtimeInfo),
        async exchange(requestLine) {
          const request = /^GHID\/1 (\d+) (.+)$/.exec(requestLine);
          if (!request) throw new Error('Invalid fixture protocol request');
          const requestId = request[1]!;
          const command = request[2]!;
          let response: string;
          if (command === 'DISCOVER') {
            if (channelIndex === 1) now += 850;
            response = 'FOUND';
          } else if (command === 'OPEN') response = 'OPENED';
          else if (command === 'CLOSE') response = 'CLOSED';
          else if (command === 'QUIT') response = 'BYE';
          else if (command.startsWith('IDENTITY ')) response = `IDENTITY ${'A'.repeat(64)}`;
          else if (command.startsWith('REPORT ')) {
            const match = /^REPORT \d+ ([0-9A-F]{128})$/.exec(command);
            if (!match) throw new Error('Invalid fixture report request');
            now += 70;
            reportsSent += 1;
            response = `REPORT ${match[1]}`;
          } else if (command === 'POLL') response = 'CONNECTED';
          else throw new Error('Unexpected fixture command');
          return `GHID/1 ${requestId} ${response}`;
        },
        async terminate() {},
      };
    };
    const transport = new WindowsHidTransport({
      helperPath: 'C:\\fixture-helper.exe',
      platform: 'win32',
      architecture: 'x64',
      now: () => now,
      channelFactory,
    });
    const registrations = [{ id: 'keyboard', name: 'Keyboard', model: 'Mancer Ghoul MK2' as const, identityFingerprint: fingerprint }];
    const adapterRef: { current?: KeyboardExecutionAdapter } = {};
    const manager = new PeripheralManager({
      transport,
      now: () => now,
      pollIntervalMs: 60_000,
      onStateChange: state => adapterRef.current?.onSnapshot(state),
    });
    const adapter = new KeyboardExecutionAdapter(manager, transport, Buffer.alloc(32, 1), () => registrations);
    adapterRef.current = adapter;

    try {
      await manager.start();
      expect(manager.snapshot).toMatchObject({ state: 'connected', error: null });
      await vi.waitFor(() => expect(adapter?.listCandidates()).toHaveLength(1));
      expect(adapter.getConnectionState('keyboard')).toBe('connected');
      const coordinator = new MixedCommandCoordinator({ peripherals: adapter,
        devices: { submitCollectiveCommand: () => undefined } });
      coordinator.submit('slow-identity-preparation', { type: 'keyboard', keyboardId: 'keyboard' },
        { type: 'color', color: { red: 254, green: 0, blue: 0 } }, [{ type: 'keyboard', id: 'keyboard' }]);
      await vi.waitFor(() => expect(coordinator.operationResults()[0]?.members[0]?.status).toBe('acknowledged'));
      expect(reportsSent).toBe(7);
      expect(now).toBe(1_340);
      expect(coordinator.operationResults()[0]?.members[0]?.message).toBeUndefined();
    } finally {
      await adapter.stop();
    }
  });
});
