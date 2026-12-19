import { expect, test } from 'vitest';
import type { CommandResult, CommandTarget, DeviceCommand, GroupMember, RgbChannelRange, RgbColor } from '../../src/shared/contracts.js';
import { MixedCommandCoordinator, type PeripheralExecutionPort } from '../../src/server/mixed-command-coordinator.js';
import type { ContinuousRgbOperationResult, KeyboardRgbOperationResult } from '../../src/server/peripherals/peripheral-manager.js';
import { peripheralSupportsRgb } from '../../src/shared/capabilities.js';

const lampOne = '00000000-0000-4000-8000-000000000001';
const lampTwo = '00000000-0000-4000-8000-000000000002';
const keyboard = '00000000-0000-4000-8000-000000000003';
const target: CommandTarget = { type: 'group', groupId: '00000000-0000-4000-8000-000000000004' };
const red: RgbColor = { red: 254, green: 0, blue: 0 };

function keyboardResult(state: KeyboardRgbOperationResult['state'], color: RgbColor = red): KeyboardRgbOperationResult {
  return {
    id: 'private-manager-operation',
    generation: 1,
    state,
    requestedRgb: { r: color.red, g: color.green, b: color.blue },
    encodedRgb: { r: color.red, g: color.green, b: color.blue },
    stage: state === 'acknowledged' ? 'complete' : state === 'uncertain' ? 'report-transmission' : 'queue',
    failureStage: state === 'failed' || state === 'uncertain' || state === 'cancelled'
      ? state === 'uncertain' ? 'report-transmission' : 'queue' : null,
    reportsSubmitted: state === 'acknowledged' ? 7 : state === 'uncertain' ? 1 : 0,
    acknowledgedReports: state === 'acknowledged' ? 7 : 0,
    delivery: state === 'acknowledged' ? 'acknowledged' : state === 'uncertain' ? 'uncertain' : 'not-sent',
    acknowledgement: state === 'acknowledged' ? 'complete' : 'none',
    observedRgb: null,
    errorCode: null,
  };
}

function lampResult(commandId: string, deviceId: string, status: CommandResult['results'][number]['status']): CommandResult {
  return {
    commandId,
    target,
    status,
    results: [{ deviceId, status }],
  };
}

function harness(options: {
  readonly enabled?: boolean;
  readonly connection?: 'connected' | 'disconnected' | 'unavailable';
  readonly historyLimit?: number;
  readonly supportedRange?: RgbChannelRange;
  readonly sustainedRgb?: boolean;
  readonly submitLamp?: (id: string, commandId: string, action: DeviceCommand) => CommandResult | undefined;
  readonly applyKeyboard?: PeripheralExecutionPort['applyTemporaryRgb'];
} = {}) {
  const retained = new Map<string, CommandResult>();
  const lampCalls: Array<{ id: string; commandId: string; action: DeviceCommand }> = [];
  const keyboardCalls: Array<{ id: string; color: RgbColor }> = [];
  let currentGeneration = 4;
  const devices = {
    commandResults: () => [...retained.values()],
    submitCollectiveCommand(commandId: string, commandTarget: CommandTarget, id: string, action: DeviceCommand) {
      expect(commandTarget).toEqual(target);
      lampCalls.push({ id, commandId, action });
      const result = options.submitLamp ? options.submitLamp(id, commandId, action) : lampResult(commandId, id, 'requested');
      if (result) retained.set(commandId, result);
      return result;
    },
  };
  const peripherals: PeripheralExecutionPort = {
    enabled: options.enabled ?? true,
    sustainedRgb: options.sustainedRgb,
    currentGeneration: () => currentGeneration,
    listCandidates: () => [{
      id: '00000000-0000-4000-8000-000000000005',
      generation: 4,
      identityFingerprint: `hmac-sha256:${'c'.repeat(64)}`,
      model: 'Mancer Ghoul MK2',
      supportedColors: [red],
      ...(options.supportedRange && { supportedRange: options.supportedRange }),
    }],
    getConnectionState: () => options.connection ?? 'connected',
    supportsColor: (_id, color) => peripheralSupportsRgb({
      temporary: true,
      supportedColors: [red],
      ...(options.supportedRange && { supportedRange: options.supportedRange }),
    }, color),
    applyTemporaryRgb: async (id, color, onProgress, operationId, signal) => {
      keyboardCalls.push({ id, color });
      onProgress?.(keyboardResult('transmitting', color));
      return options.applyKeyboard
        ? options.applyKeyboard(id, color, onProgress, operationId, signal)
        : keyboardResult('acknowledged', color);
    },
  };
  const coordinator = new MixedCommandCoordinator({ devices, peripherals, historyLimit: options.historyLimit, idFactory: () => 'operation-id' });
  return {
    coordinator,
    devices,
    peripherals,
    retained,
    lampCalls,
    keyboardCalls,
    setGeneration(value: number) { currentGeneration = value; },
  };
}

test('shares a qualified RGB range with one keyboard and keeps black unsupported per member', async () => {
  const context = harness({ supportedRange: { minimum: 0, maximum: 255, blackSupported: false } });
  const white: RgbColor = { red: 255, green: 255, blue: 255 };
  const whiteOperation = context.coordinator.submit('range-white', target, { type: 'color', color: white }, [
    { type: 'lamp', id: lampOne }, { type: 'keyboard', id: keyboard },
  ]);
  await new Promise(resolve => setImmediate(resolve));
  const whiteResult = context.coordinator.operationResults().find(result => result.operationId === 'range-white');

  expect(whiteOperation?.members).toHaveLength(2);
  expect(whiteResult?.members.map(member => member.status)).toEqual(['requested', 'acknowledged']);
  expect(context.keyboardCalls).toEqual([{ id: keyboard, color: white }]);
  expect(context.coordinator.listPublicCandidates()[0]?.capabilities.rgb.supportedRange).toEqual({
    minimum: 0, maximum: 255, blackSupported: false,
  });

  const blackOperation = context.coordinator.submit('range-black', target, { type: 'color', color: { red: 0, green: 0, blue: 0 } }, [
    { type: 'lamp', id: lampTwo }, { type: 'keyboard', id: keyboard },
  ]);
  await new Promise(resolve => setImmediate(resolve));
  expect(blackOperation?.members.map(member => member.status)).toEqual(['requested', 'unsupported']);
  expect(context.keyboardCalls).toHaveLength(1);
  expect(context.lampCalls.map(call => call.id)).toEqual([lampOne, lampTwo]);
});

test('publishes bounded frame acknowledgements and cancels through the mixed operation id', async () => {
  let resolveOperation!: (result: KeyboardRgbOperationResult | ContinuousRgbOperationResult) => void;
  let operationSignal: AbortSignal | undefined;
  const context = harness({ applyKeyboard: (_id, _color, onProgress, _operationId, signal) => {
    operationSignal = signal;
    onProgress?.({
      id: 'internal-operation', generation: 1, state: 'running', requestedRgb: { r: 254, g: 0, b: 0 },
      encodedRgb: { r: 254, g: 0, b: 0 }, framesAttempted: 1, framesAcknowledged: 1, reportsAcknowledged: 7,
      startedAt: '2026-12-18T14:00:00.000Z', endedAt: null, transmissionEndedAt: null, cleanupCompletedAt: null,
      actualElapsedDurationMs: 100, transmissionElapsedDurationMs: 85, cancellationReason: null,
      disconnectOrShutdownReason: null, stopReason: null, physicalObservation: null, errorCode: null,
    });
    return new Promise(resolve => { resolveOperation = resolve; });
  } });
  context.coordinator.submit('cancel-operation', { type: 'keyboard', keyboardId: keyboard }, { type: 'color', color: red }, [
    { type: 'keyboard', id: keyboard },
  ]);
  await new Promise(resolve => setImmediate(resolve));
  expect(context.coordinator.operationResults()[0]?.members[0]).toMatchObject({
    status: 'transmitting', keyboardAcknowledgedReports: 7, keyboardFramesAcknowledged: 1,
  });
  expect(context.coordinator.cancelKeyboardOperation('cancel-operation')).toBe(true);
  expect(operationSignal?.aborted).toBe(true);

  resolveOperation({
    id: 'internal-operation', generation: 1, state: 'cancelled', requestedRgb: { r: 254, g: 0, b: 0 },
    encodedRgb: { r: 254, g: 0, b: 0 }, framesAttempted: 1, framesAcknowledged: 1, reportsAcknowledged: 7,
    startedAt: '2026-12-18T14:00:00.000Z', endedAt: '2026-12-18T14:00:01.000Z', transmissionEndedAt: '2026-12-18T14:00:00.100Z',
    cleanupCompletedAt: '2026-12-18T14:00:01.000Z', actualElapsedDurationMs: 1_000, transmissionElapsedDurationMs: 100,
    cancellationReason: 'requested', disconnectOrShutdownReason: null, stopReason: 'cancelled', physicalObservation: null, errorCode: 'cancelled',
  });
  await new Promise(resolve => setImmediate(resolve));
  expect(context.coordinator.operationResults()[0]?.members[0]).toMatchObject({
    status: 'cancelled', keyboardAcknowledgedReports: 7, keyboardFramesAcknowledged: 1,
  });
  expect(context.coordinator.cancelKeyboardOperation('cancel-operation')).toBe(false);
});

test('dispatches one mixed color independently and reports partial failures with unknown physical observation', async () => {
  const context = harness({
    submitLamp: (id, commandId) => id === lampTwo ? undefined : lampResult(commandId, id, 'confirmed'),
  });
  const operation = context.coordinator.submit('mixed-one', target, { type: 'color', color: red }, [
    { type: 'lamp', id: lampOne },
    { type: 'keyboard', id: keyboard },
    { type: 'lamp', id: lampTwo },
    { type: 'lamp', id: lampOne },
  ]);
  await new Promise(resolve => setImmediate(resolve));
  const result = context.coordinator.operationResults()[0];

  expect(operation?.operationId).toBe('mixed-one');
  expect(context.lampCalls.map(call => call.id)).toEqual([lampOne, lampTwo]);
  expect(context.keyboardCalls).toEqual([{ id: keyboard, color: red }]);
  expect(result?.members.map(item => [item.member.type, item.member.id, item.status])).toEqual([
    ['lamp', lampOne, 'confirmed'],
    ['keyboard', keyboard, 'acknowledged'],
    ['lamp', lampTwo, 'failed'],
  ]);
  expect(result?.status).toBe('partial');
  expect(result?.members[1]?.observation).toEqual({ status: 'unknown' });
});

test('reports acknowledged when lamp confirmation and keyboard protocol acknowledgement both succeed', async () => {
  const context = harness({
    submitLamp: (id, commandId) => lampResult(commandId, id, 'confirmed'),
  });
  context.coordinator.submit('all-success', target, { type: 'color', color: red }, [
    { type: 'lamp', id: lampOne },
    { type: 'keyboard', id: keyboard },
  ]);
  await new Promise(resolve => setImmediate(resolve));

  const operation = context.coordinator.operationResults()[0];
  expect(operation?.status).toBe('acknowledged');
  expect(operation?.members.map(item => item.status)).toEqual(['confirmed', 'acknowledged']);
  expect(operation?.members.map(item => item.requestedColor)).toEqual([red, red]);
  expect(operation?.members[1]?.keyboardAcknowledgedReports).toBe(7);
  expect(operation?.members[1]?.observation).toEqual({ status: 'unknown' });
});

test('does not report an incomplete keyboard frame as acknowledged', async () => {
  const context = harness({
    applyKeyboard: async () => ({ ...keyboardResult('acknowledged'), acknowledgedReports: 6, acknowledgement: 'partial' }),
  });
  context.coordinator.submit('incomplete', { type: 'keyboard', keyboardId: keyboard },
    { type: 'color', color: red }, [{ type: 'keyboard', id: keyboard }]);
  await new Promise(resolve => setImmediate(resolve));

  expect(context.coordinator.operationResults()[0]?.members[0]).toMatchObject({
    status: 'failed',
    message: 'Keyboard RGB stopped during completion (7 reports submitted, 6 acknowledged); delivery was partial.',
    observation: { status: 'unknown' },
  });
});

test('explains bounded RGB helper failures using only the normalized error category', async () => {
  const context = harness({
    applyKeyboard: async () => ({
      id: 'private-manager-operation', generation: 1, state: 'failed',
      requestedRgb: { r: 254, g: 0, b: 0 }, encodedRgb: { r: 254, g: 0, b: 0 },
      framesAttempted: 2, framesAcknowledged: 2, reportsAcknowledged: 14,
      startedAt: '2026-12-18T14:00:00.000Z', endedAt: '2026-12-18T14:00:03.000Z',
      transmissionEndedAt: '2026-12-18T14:00:01.200Z', cleanupCompletedAt: '2026-12-18T14:00:03.100Z',
      actualElapsedDurationMs: 3_100, transmissionElapsedDurationMs: 1_200,
      cancellationReason: null, disconnectOrShutdownReason: null, stopReason: 'failure',
      physicalObservation: null, errorCode: 'helper-timeout',
    }),
  });
  context.coordinator.submit('sanitized-failure', { type: 'keyboard', keyboardId: keyboard },
    { type: 'color', color: red }, [{ type: 'keyboard', id: keyboard }]);
  await new Promise(resolve => setImmediate(resolve));

  expect(context.coordinator.operationResults()[0]?.members[0]).toMatchObject({
    status: 'failed',
    keyboardAcknowledgedReports: 14,
    keyboardFramesAcknowledged: 2,
    message: 'Temporary RGB stopped after 2 acknowledged frames and 14 protocol acknowledgements: the HID helper timed out during the operation. No further reports were sent.',
    observation: { status: 'unknown' },
  });
});

test('uses sustained RGB wording for advanced-lighting failures', async () => {
  const context = harness({
    sustainedRgb: true,
    applyKeyboard: async () => ({
      id: 'private-manager-operation', generation: 1, state: 'failed', requestedRgb: { r: 254, g: 0, b: 0 },
      encodedRgb: { r: 254, g: 0, b: 0 }, framesAttempted: 2, framesAcknowledged: 1, reportsAcknowledged: 7,
      startedAt: '2026-12-18T14:00:00.000Z', endedAt: '2026-12-18T14:00:03.000Z',
      transmissionEndedAt: '2026-12-18T14:00:01.200Z', cleanupCompletedAt: '2026-12-18T14:00:03.100Z',
      actualElapsedDurationMs: 3_100, transmissionElapsedDurationMs: 1_200,
      cancellationReason: null, disconnectOrShutdownReason: null, stopReason: 'failure',
      physicalObservation: null, errorCode: 'helper-timeout',
    }),
  });
  context.coordinator.submit('sustained-failure', { type: 'keyboard', keyboardId: keyboard },
    { type: 'color', color: red }, [{ type: 'keyboard', id: keyboard }]);
  await new Promise(resolve => setImmediate(resolve));

  const message = context.coordinator.operationResults()[0]?.members[0]?.message;
  expect(message).toContain('Sustained RGB stopped');
  expect(message).not.toContain('Temporary RGB');
});

test('keeps accepted membership stable when the saved group changes after acceptance', () => {
  const context = harness();
  const membership: GroupMember[] = [{ type: 'lamp', id: lampOne }, { type: 'keyboard', id: keyboard }];
  context.coordinator.submit('accepted-before-edit', target, { type: 'color', color: red }, membership);
  membership.splice(0, membership.length, { type: 'lamp', id: lampTwo });
  expect(context.coordinator.operationResults()[0]?.members.map(item => item.member)).toEqual([
    { type: 'lamp', id: lampOne }, { type: 'keyboard', id: keyboard },
  ]);
});

test('reports offline, unavailable, unqualified, and unsupported keyboard requests without writing', async () => {
  const offline = harness({ connection: 'disconnected' });
  offline.coordinator.submit('offline', { type: 'keyboard', keyboardId: keyboard }, { type: 'color', color: red }, [{ type: 'keyboard', id: keyboard }]);
  expect(offline.coordinator.operationResults()[0]?.members[0]?.status).toBe('unavailable');
  expect(offline.keyboardCalls).toEqual([]);

  const disabled = harness({ enabled: false });
  disabled.coordinator.submit('disabled', { type: 'keyboard', keyboardId: keyboard }, { type: 'color', color: red }, [{ type: 'keyboard', id: keyboard }]);
  expect(disabled.coordinator.operationResults()[0]?.members[0]?.status).toBe('unavailable');
  expect(disabled.keyboardCalls).toEqual([]);

  const unsupportedColor = harness();
  unsupportedColor.coordinator.submit('unsupported-color', { type: 'keyboard', keyboardId: keyboard }, {
    type: 'color', color: { red: 255, green: 0, blue: 0 },
  }, [{ type: 'keyboard', id: keyboard }]);
  expect(unsupportedColor.coordinator.operationResults()[0]?.members[0]?.status).toBe('unsupported');
  expect(unsupportedColor.keyboardCalls).toEqual([]);

  const unsupportedAction = harness();
  unsupportedAction.coordinator.submit('unsupported-power', { type: 'keyboard', keyboardId: keyboard }, {
    type: 'power', value: true,
  }, [{ type: 'keyboard', id: keyboard }]);
  expect(unsupportedAction.coordinator.operationResults()[0]?.members[0]?.status).toBe('unsupported');
  expect(unsupportedAction.keyboardCalls).toEqual([]);
});

test('captures terminal lamp outcomes before runtime history eviction and suppresses only retained bookkeeping rows', () => {
  const context = harness();
  context.coordinator.submit('mixed-lamp-id', target, { type: 'color', color: red }, [{ type: 'lamp', id: lampOne }]);
  expect(context.coordinator.suppressedCommandIds.has('mixed-lamp-id')).toBe(true);
  context.coordinator.observeLampResult(lampResult('mixed-lamp-id', lampOne, 'confirmed'));
  context.retained.clear();
  expect(context.coordinator.operationResults()[0]?.members[0]?.status).toBe('confirmed');
  expect(context.coordinator.suppressedCommandIds.has('mixed-lamp-id')).toBe(false);
});

test('propagates superseded lamp members and protects active history from eviction', async () => {
  let finishKeyboard: ((result: KeyboardRgbOperationResult) => void) | undefined;
  const context = harness({
    historyLimit: 1,
    applyKeyboard: (_id, color) => new Promise<KeyboardRgbOperationResult>(resolve => {
      finishKeyboard = result => resolve(result);
      void color;
    }),
  });
  context.coordinator.submit('active', target, { type: 'color', color: red }, [{ type: 'lamp', id: lampOne }, { type: 'keyboard', id: keyboard }]);
  expect(context.coordinator.submit('blocked', target, { type: 'color', color: red }, [{ type: 'lamp', id: lampTwo }])).toBeUndefined();
  context.coordinator.observeLampResult(lampResult('active', lampOne, 'superseded'));
  expect(context.coordinator.operationResults()[0]?.members[0]?.status).toBe('superseded');
  for (let attempt = 0; attempt < 10 && !finishKeyboard; attempt += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
  finishKeyboard?.(keyboardResult('acknowledged'));
  await new Promise(resolve => setImmediate(resolve));
  expect(context.coordinator.submit('after-terminal', target, { type: 'color', color: red }, [{ type: 'lamp', id: lampTwo }])).toBeDefined();
  expect(context.coordinator.operationResults().map(item => item.operationId)).toEqual(['after-terminal']);
});

test('rejects stale and duplicate registration candidates and keeps fingerprints private', () => {
  const context = harness();
  const candidateId = '00000000-0000-4000-8000-000000000005';
  const fingerprint = `hmac-sha256:${'c'.repeat(64)}`;
  const existing = [{ id: keyboard, name: 'Keyboard', model: 'Mancer Ghoul MK2' as const, identityFingerprint: fingerprint.toUpperCase() }];
  expect(context.coordinator.validateRegistrationCandidate(candidateId, existing)).toEqual({ status: 'duplicate' });
  expect(context.coordinator.validateRegistrationCandidate(candidateId, [])).toEqual({
    status: 'ready', model: 'Mancer Ghoul MK2', identityFingerprint: fingerprint,
  });
  context.setGeneration(5);
  expect(context.coordinator.validateRegistrationCandidate(candidateId, [])).toEqual({ status: 'stale' });
  expect(JSON.stringify(context.coordinator.listPublicCandidates())).not.toContain(fingerprint);
});

test('hides the current connected candidate after its hardware identity is registered', () => {
  const context = harness();
  const candidate = context.peripherals.listCandidates()[0];
  expect(context.coordinator.listPublicCandidates()).toHaveLength(1);
  expect(context.coordinator.listPublicCandidates([{
    id: keyboard,
    name: 'Studio keyboard',
    model: 'Mancer Ghoul MK2',
    identityFingerprint: candidate!.identityFingerprint,
  }])).toEqual([]);
});

test('preserves uncertain keyboard delivery as a terminal failure without exposing transport details', async () => {
  const context = harness({ applyKeyboard: async () => ({ ...keyboardResult('uncertain'), errorCode: 'disconnected' }) });
  context.coordinator.submit('uncertain', { type: 'keyboard', keyboardId: keyboard }, { type: 'color', color: red }, [{ type: 'keyboard', id: keyboard }]);
  await viWaitForTerminal(context.coordinator);
  const member = context.coordinator.operationResults()[0]?.members[0];
  expect(member?.status).toBe('failed');
  expect(member?.message).toBe('Keyboard RGB stopped during report transmission (1 report submitted, 0 acknowledged); delivery is uncertain; do not retry this frame.');
  expect(context.keyboardCalls).toHaveLength(1);
});

test('reports sanitized preparation stage and zero submitted reports for a pre-transmission failure', async () => {
  const context = harness({ applyKeyboard: async () => ({
    ...keyboardResult('failed'),
    stage: 'identity-preparation',
    failureStage: 'identity-preparation',
    reportsSubmitted: 0,
    acknowledgedReports: 0,
    delivery: 'not-sent',
    errorCode: 'helper-timeout',
  }) });
  context.coordinator.submit('prepare-failure', { type: 'keyboard', keyboardId: keyboard }, { type: 'color', color: red }, [{ type: 'keyboard', id: keyboard }]);
  await viWaitForTerminal(context.coordinator);
  const member = context.coordinator.operationResults()[0]?.members[0];
  expect(member?.status).toBe('failed');
  expect(member?.message).toBe('Keyboard RGB stopped during identity preparation (0 reports submitted, 0 acknowledged); no reports were submitted.');
  expect(member?.message).not.toMatch(/helper-timeout|hmac|devicePath|native|report bytes/i);
});

async function viWaitForTerminal(coordinator: MixedCommandCoordinator): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (coordinator.operationResults()[0]?.members[0]?.status === 'failed') return;
    await new Promise(resolve => setImmediate(resolve));
  }
}
