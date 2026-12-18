import { describe, expect, test, vi } from 'vitest';
import { KeyboardExecutionAdapter } from '../../src/server/peripherals/keyboard-execution-adapter.js';
import { PeripheralManager } from '../../src/server/peripherals/peripheral-manager.js';
import { WindowsHidTransport, type HidHelperChannel, type HidHelperRuntimeInfo } from '../../src/server/peripherals/windows-hid-transport.js';
import type { PeripheralSnapshot } from '../../src/server/peripherals/types.js';
import { GHOUL_MK2_METADATA } from '../../src/server/peripherals/types.js';
import { MixedCommandCoordinator } from '../../src/server/mixed-command-coordinator.js';

const fingerprint = `hmac-sha256:${'a'.repeat(64)}`;
const snapshot: PeripheralSnapshot = { state: 'connected', generation: 1, device: GHOUL_MK2_METADATA, error: null };

describe('keyboard execution adapter', () => {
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
    await expect(adapter.applyTemporaryRgb('one', { red: 255, green: 0, blue: 0 })).rejects.toThrow();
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
