import { randomUUID } from 'node:crypto';
import type {
  CommandResult,
  CommandTarget,
  ActiveKeyboardLightingSession,
  GroupMember,
  KeyboardLightingConfiguration,
  MixedCommandAction,
  MixedCommandResult,
  MixedMemberResult,
  MixedMemberStatus,
  OperationTarget,
  PhysicalObservation,
  PeripheralCapabilities,
  PeripheralDiscoveryCandidate,
  PeripheralSubsystemStatus,
  RgbChannelRange,
  RgbColor,
} from '../shared/contracts.js';
import { peripheralSupportsRgb } from '../shared/capabilities.js';
import { keyboardSoftwareEffects } from '../shared/keyboard-lighting.js';
import type { ContinuousRgbOperationResult, KeyboardRgbOperationResult } from './peripherals/peripheral-manager.js';
import type { StoredPeripheralRegistration } from './state-schema.js';

export interface PrivatePeripheralCandidate {
  readonly id: string;
  readonly generation: number;
  readonly identityFingerprint: string;
  readonly model: 'Mancer Ghoul MK2';
  readonly supportedColors: readonly RgbColor[];
  readonly supportedRange?: RgbChannelRange;
}

export interface PeripheralExecutionPort {
  readonly enabled: boolean;
  readonly writesEnabled?: boolean;
  readonly boundedContinuousRgb?: boolean;
  readonly sustainedRgb?: boolean;
  getSubsystemStatus?(): PeripheralSubsystemStatus;
  readonly stateRevision?: number;
  currentGeneration(): number;
  listCandidates(): readonly PrivatePeripheralCandidate[];
  getConnectionState(peripheralId: string): 'connected' | 'disconnected' | 'discovering' | 'unavailable' | 'unsupported';
  supportsColor(peripheralId: string, color: RgbColor): boolean;
  updateLightingParameters?(id: string, operationId: string, next: KeyboardLightingConfiguration): boolean;
  activeLightingSessions?(): readonly ActiveKeyboardLightingSession[];
  applyTemporaryRgb(
    peripheralId: string,
    color: RgbColor,
    onProgress?: (result: KeyboardRgbOperationResult | ContinuousRgbOperationResult) => void,
    operationId?: string,
    signal?: AbortSignal,
  ): Promise<KeyboardRgbOperationResult | ContinuousRgbOperationResult>;
  applyLightingConfiguration?(
    peripheralId: string,
    configuration: KeyboardLightingConfiguration,
    onProgress?: (result: KeyboardRgbOperationResult | ContinuousRgbOperationResult) => void,
    operationId?: string,
    signal?: AbortSignal,
  ): Promise<KeyboardRgbOperationResult | ContinuousRgbOperationResult>;
  cancel?(operationId: string): boolean;
}

interface LampRuntimePort {
  submitCollectiveCommand?(commandId: string, target: CommandTarget, deviceId: string, action: import('../shared/contracts.js').DeviceCommand): CommandResult | undefined;
  commandResults?(): readonly CommandResult[];
}

export interface MixedCommandCoordinatorOptions {
  readonly devices: LampRuntimePort;
  readonly peripherals?: PeripheralExecutionPort;
  readonly historyLimit?: number;
  readonly idFactory?: () => string;
  readonly now?: () => Date;
}

const defaultHistoryLimit = 100;
const terminalMemberStatuses = new Set<MixedMemberStatus>([
  'confirmed', 'acknowledged', 'cancelled', 'failed', 'superseded', 'unavailable', 'unsupported',
]);
const qualifiedColor: RgbColor = Object.freeze({ red: 254, green: 0, blue: 0 });

function copyColor(color: RgbColor): RgbColor {
  return { red: color.red, green: color.green, blue: color.blue };
}

function validKeyboardAcknowledgementCount(value: number | undefined, sustained = false): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 && (sustained || value <= 14);
}

function validKeyboardFrameCount(value: number | undefined, sustained = false): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 && (sustained || value <= 2);
}

function isContinuousRgbResult(result: KeyboardRgbOperationResult | ContinuousRgbOperationResult): result is ContinuousRgbOperationResult {
  return 'framesAcknowledged' in result;
}

function acknowledgementCounts(result: KeyboardRgbOperationResult | ContinuousRgbOperationResult): { readonly reports: number; readonly frames: number } {
  return isContinuousRgbResult(result)
    ? { reports: result.reportsAcknowledged, frames: result.framesAcknowledged }
    : { reports: result.acknowledgedReports, frames: result.acknowledgement === 'complete' ? 1 : 0 };
}

function operationStatus(members: readonly MixedMemberResult[]): MixedCommandResult['status'] {
  const statuses = members.map(member => member.status);
  if (statuses.some(status => status === 'requested' || status === 'pending' || status === 'transmitting')) {
    return statuses.every(status => status === 'requested') ? 'requested' : 'pending';
  }
  if (statuses.length > 0 && statuses.every(status => status === 'confirmed' || status === 'acknowledged')) {
    return statuses.includes('acknowledged') ? 'acknowledged' : 'confirmed';
  }
  if (statuses.every(status => status === statuses[0])) return statuses[0] ?? 'failed';
  return 'partial';
}

function observationUnknown(): PhysicalObservation<RgbColor> {
  return { status: 'unknown' };
}

function mapLampStatus(status: CommandResult['results'][number]['status']): MixedMemberStatus {
  return status === 'requested' || status === 'pending' || status === 'confirmed' || status === 'failed' ||
    status === 'superseded' || status === 'unavailable' || status === 'unsupported'
    ? status
    : 'failed';
}

function mapKeyboardStatus(state: KeyboardRgbOperationResult['state']): MixedMemberStatus {
  if (state === 'requested' || state === 'pending' || state === 'transmitting' || state === 'acknowledged' ||
      state === 'failed' || state === 'superseded' || state === 'cancelled') return state;
  return 'failed';
}

function lampStatusMessage(status: MixedMemberStatus): string | undefined {
  if (status === 'unavailable') return 'Lamp is offline or unavailable.';
  if (status === 'unsupported') return 'Lamp does not support this action.';
  if (status === 'superseded') return 'A newer lamp command replaced this queued value.';
  if (status === 'failed') return 'Lamp command could not be accepted or completed.';
  return undefined;
}

function keyboardStatus(result: KeyboardRgbOperationResult | ContinuousRgbOperationResult): MixedMemberStatus {
  if (isContinuousRgbResult(result)) {
    if (result.state === 'running') return 'transmitting';
    if (result.state === 'cancelled') return 'cancelled';
    if (result.state === 'succeeded' && result.framesAcknowledged > 0 &&
        result.reportsAcknowledged === result.framesAcknowledged * 7) return 'acknowledged';
    return 'failed';
  }
  if (result.state === 'uncertain') return 'failed';
  if (result.errorCode === 'unsupported-rgb') return 'unsupported';
  if (result.errorCode === 'disconnected' || result.errorCode === 'busy') return 'unavailable';
  if (result.state === 'acknowledged' && (result.acknowledgement !== 'complete' ||
      result.acknowledgedReports !== 7 || result.errorCode !== null)) return 'failed';
  return mapKeyboardStatus(result.state);
}

function keyboardStatusMessage(result: KeyboardRgbOperationResult | ContinuousRgbOperationResult, sustained = false): string | undefined {
  if (isContinuousRgbResult(result)) {
    const rgbName = sustained ? 'Sustained RGB' : 'Temporary RGB';
    if (sustained && result.state === 'running') return result.framesAcknowledged > 0
      ? 'Sustained color is running. The keyboard does not provide physical color readback.'
      : 'Starting sustained color.';
    if (sustained && result.state === 'cancelled') return 'Sustained color stopped.';
    if (result.state === 'running') return `Temporary RGB is active: ${result.framesAcknowledged} of 2 frames acknowledged.`;
    if (result.state === 'succeeded') return `${rgbName} finished: ${result.framesAcknowledged} frames and ${result.reportsAcknowledged} protocol acknowledgements.`;
    if (result.state === 'cancelled') return `${rgbName} was cancelled after ${result.framesAcknowledged} acknowledged frames.`;
    if (result.state === 'uncertain' || result.stopReason === 'uncertain-delivery') return `${rgbName} stopped with uncertain delivery. Do not retry this operation automatically.`;
    const failureReason = continuousRgbFailureReason(result.errorCode);
    if (failureReason) {
      return `${rgbName} stopped after ${result.framesAcknowledged} acknowledged frames and ${result.reportsAcknowledged} protocol acknowledgements: ${failureReason} No further reports were sent.`;
    }
    return `${rgbName} stopped after ${result.framesAcknowledged} acknowledged frames; no further reports were sent.`;
  }
  if (result.errorCode === 'unsupported-rgb') return 'The keyboard does not support the requested RGB value.';
  if (result.state === 'superseded') return 'A newer keyboard color request replaced this pending frame.';
  if (result.state === 'failed' || result.state === 'uncertain' || result.state === 'cancelled' ||
      keyboardStatus(result) === 'failed') {
    const stage = result.failureStage ?? result.stage;
    const submitted = result.reportsSubmitted;
    const acknowledged = result.acknowledgedReports;
    const stageLabel = stage === 'identity-preparation' ? 'identity preparation'
      : stage === 'report-transmission' ? 'report transmission'
        : stage === 'complete' ? 'completion' : stage;
    const reportLabel = submitted === 1 ? 'report' : 'reports';
    const delivery = result.state === 'uncertain' || result.delivery === 'uncertain'
      ? 'delivery is uncertain; do not retry this frame'
      : result.reportsSubmitted === 7 && result.acknowledgedReports === 7 && result.acknowledgement === 'complete'
        ? 'the complete frame was acknowledged'
        : result.acknowledgedReports > 0 ? 'delivery was partial'
          : result.errorCode === 'device-rejected' || result.delivery === 'rejected' ? 'the keyboard rejected a report'
            : result.reportsSubmitted === 0 ? 'no reports were submitted'
              : 'no report acknowledgements were received';
    return `Keyboard RGB stopped during ${stageLabel} (${submitted} ${reportLabel} submitted, ${acknowledged} acknowledged); ${delivery}.`;
  }
  if (result.errorCode === 'busy') return 'The keyboard is busy with another lighting operation.';
  return undefined;
}

function continuousRgbFailureReason(errorCode: ContinuousRgbOperationResult['errorCode']): string | undefined {
  switch (errorCode) {
    case 'helper-timeout': return 'the HID helper timed out during the operation.';
    case 'overall-timeout': return 'the operation exceeded its deadline.';
    case 'report-timeout': return 'a HID report acknowledgement exceeded its deadline.';
    case 'disconnected': return 'the keyboard disconnected during the operation.';
    case 'helper-crashed': return 'the HID helper stopped unexpectedly.';
    case 'protocol-error': return 'the keyboard returned an invalid protocol acknowledgement.';
    case 'device-rejected': return 'the keyboard rejected a HID report.';
    case 'busy': return 'the keyboard is busy with another lighting operation.';
    case 'stale-generation': return 'the keyboard connection changed during the operation.';
    case 'cancelled': return 'the operation was cancelled.';
    case 'shutdown': return 'LumaByte shut down during the operation.';
    case 'io-error': return 'keyboard communication failed.';
    case 'configuration-required': return 'bounded RGB is not enabled for this runtime.';
    case 'invalid-configuration': return 'the bounded RGB safety configuration is invalid.';
    case 'unsupported-rgb': return 'the requested RGB value is not supported.';
    case 'invalid-rgb': return 'the requested RGB value is invalid.';
    case null: return undefined;
  }
}

function memberKey(member: GroupMember): string {
  return `${member.type}:${member.id}`;
}

function isRgbAction(action: MixedCommandAction): action is Extract<MixedCommandAction, { readonly type: 'color' }> {
  return action.type === 'color';
}

function requestedRgb(action: MixedCommandAction): RgbColor | undefined {
  if (isRgbAction(action)) return action.color;
  if (action.type === 'keyboard-lighting') {
    return action.configuration.mode === 'static' ? action.configuration.color : action.configuration.effect.colors[0];
  }
  return undefined;
}

function runtimeLampAction(action: MixedCommandAction): Parameters<NonNullable<LampRuntimePort['submitCollectiveCommand']>>[3] | undefined {
  if (action.type === 'keyboard-lighting') return undefined;
  if (action.type === 'rgb-preset') return undefined;
  if (action.type === 'preset') return undefined;
  return action;
}

function normalizeOperation(result: MixedCommandResult, sustained = false): MixedCommandResult {
  return {
    operationId: result.operationId,
    target: structuredClone(result.target),
    action: structuredClone(result.action),
    status: operationStatus(result.members),
    members: result.members.map(item => ({
      member: { ...item.member },
      status: item.status,
      ...(item.requestedColor && { requestedColor: copyColor(item.requestedColor) }),
      ...(item.member.type === 'keyboard' && validKeyboardAcknowledgementCount(item.keyboardAcknowledgedReports, sustained)
        ? { keyboardAcknowledgedReports: item.keyboardAcknowledgedReports } : {}),
      ...(item.member.type === 'keyboard' && validKeyboardFrameCount(item.keyboardFramesAcknowledged, sustained)
        ? { keyboardFramesAcknowledged: item.keyboardFramesAcknowledged } : {}),
      ...(item.message && { message: item.message }),
      observation: structuredClone(item.observation),
    })),
    acceptedAt: result.acceptedAt,
  };
}

export class MixedCommandCoordinator {
  private readonly historyLimit: number;
  private readonly idFactory: () => string;
  private readonly now: () => Date;
  private readonly operations = new Map<string, MixedCommandResult>();
  private readonly operationOrder: string[] = [];
  private readonly suppressedRuntimeIds = new Set<string>();
  private readonly activeKeyboardOperations = new Map<string, Set<AbortController>>();
  private revision = 0;

  constructor(private readonly options: MixedCommandCoordinatorOptions) {
    this.historyLimit = Math.max(1, options.historyLimit ?? defaultHistoryLimit);
    this.idFactory = options.idFactory ?? randomUUID;
    this.now = options.now ?? (() => new Date());
  }

  get stateRevision(): number {
    return this.revision + (this.options.peripherals?.stateRevision ?? 0);
  }

  get suppressedCommandIds(): ReadonlySet<string> {
    this.pruneSuppressedRuntimeIds();
    return new Set(this.suppressedRuntimeIds);
  }

  get peripheralWritesEnabled(): boolean {
    const runtime = this.options.peripherals;
    return Boolean(runtime?.enabled && runtime.writesEnabled !== false);
  }

  get peripheralSubsystemStatus(): PeripheralSubsystemStatus {
    const runtime = this.options.peripherals;
    if (runtime?.getSubsystemStatus) return runtime.getSubsystemStatus();
    if (!runtime?.enabled) return {
      state: 'disabled', writesEnabled: false, boundedContinuousRgb: false,
      message: 'Keyboard support is disabled. Enable keyboard discovery in the local LumaByte settings to continue.',
    };
    return {
      state: 'initializing', writesEnabled: runtime.writesEnabled !== false,
      boundedContinuousRgb: runtime.boundedContinuousRgb ?? false,
      ...(runtime.sustainedRgb && { sustainedRgb: true }),
      message: 'The keyboard subsystem is starting. Discovery will update shortly.',
    };
  }

  cancelKeyboardOperation(operationId: string): boolean {
    const controllers = this.activeKeyboardOperations.get(operationId);
    if (!controllers?.size) return false;
    for (const controller of controllers) controller.abort();
    return true;
  }

  operationResults(): readonly MixedCommandResult[] {
    this.pruneSuppressedRuntimeIds();
    return this.operationOrder.flatMap(id => {
      const item = this.operations.get(id);
      return item ? [normalizeOperation(item, this.options.peripherals?.sustainedRgb)] : [];
    });
  }

  activeLightingSessions(): readonly ActiveKeyboardLightingSession[] {
    return (this.options.peripherals?.activeLightingSessions?.() ?? []).map(session => structuredClone(session));
  }

  updateLightingParameters(id: string, configuration: KeyboardLightingConfiguration): MixedCommandResult | undefined {
    const session = this.activeLightingSessions().find(item => item.keyboardId === id);
    if (!session) return undefined;
    const operation = this.operations.get(session.operationId);
    if (!operation || operation.target.type !== 'keyboard' || operation.target.keyboardId !== id ||
        operation.action.type !== 'keyboard-lighting' ||
        !this.options.peripherals?.updateLightingParameters?.(id, session.operationId, configuration)) return undefined;
    this.replaceOperation({ ...operation, action: { type: 'keyboard-lighting', configuration: structuredClone(configuration) } });
    return this.getOperation(session.operationId);
  }

  createOperationId(): string {
    return this.idFactory();
  }

  submit(
    operationId: string,
    target: OperationTarget,
    action: MixedCommandAction,
    membership: readonly GroupMember[],
    rgbPresetColor?: RgbColor,
    lampActionOverride?: Parameters<NonNullable<LampRuntimePort['submitCollectiveCommand']>>[3],
  ): MixedCommandResult | undefined {
    const members = [...new Map(membership.map(member => [memberKey(member), { ...member }])).values()];
    if (members.length === 0 || this.operations.has(operationId) || !this.makeRoom()) return undefined;
    const operationAction = action.type === 'rgb-preset' && rgbPresetColor
      ? { type: 'color' as const, color: copyColor(rgbPresetColor) }
      : structuredClone(action);
    const requestedColor = action.type === 'color' ? copyColor(action.color)
      : action.type === 'rgb-preset' && rgbPresetColor ? copyColor(rgbPresetColor) : undefined;
    const slots: MixedMemberResult[] = members.map(member => ({
      member,
      status: 'requested',
      ...(requestedColor && { requestedColor: copyColor(requestedColor) }),
      observation: observationUnknown(),
    }));
    const accepted: MixedCommandResult = {
      operationId,
      target: structuredClone(target),
      action: structuredClone(action),
      status: 'requested',
      members: slots,
      acceptedAt: this.now().toISOString(),
    };
    this.operations.set(operationId, accepted);
    this.operationOrder.push(operationId);
    this.revision += 1;
    if (members.some(member => member.type === 'lamp')) this.suppressedRuntimeIds.add(operationId);

    const effectiveAction = action.type === 'rgb-preset' && rgbPresetColor
      ? { type: 'color' as const, color: copyColor(rgbPresetColor) }
      : operationAction;
    const lampAction = lampActionOverride ?? runtimeLampAction(effectiveAction);
    if (lampAction) this.dispatchLamps(operationId, target, lampAction, members);

    const color = requestedRgb(effectiveAction);
    const resolvedColor = color ?? (action.type === 'rgb-preset' ? rgbPresetColor : undefined);
    for (const member of members) {
      if (member.type === 'keyboard') this.dispatchKeyboard(operationId, member, effectiveAction, resolvedColor);
    }
    return this.getOperation(operationId);
  }

  observeLampResult(result: Readonly<CommandResult>): void {
    const current = this.operations.get(result.commandId);
    if (!current) {
      this.pruneSuppressedRuntimeIds();
      return;
    }
    let changed = false;
    const byId = new Map(result.results.map(item => [item.deviceId, item.status]));
    const members = current.members.map(item => {
      if (item.member.type !== 'lamp') return item;
      const status = byId.get(item.member.id);
      if (!status || terminalMemberStatuses.has(item.status)) return item;
      const nextStatus = mapLampStatus(status);
      const message = lampStatusMessage(nextStatus);
      if (item.status === nextStatus && item.message === message) return item;
      changed = true;
      return { ...item, status: nextStatus, message };
    });
    if (changed) this.replaceOperation({ ...current, members, status: operationStatus(members) });
    this.pruneSuppressedRuntimeIds();
  }

  validateRegistrationCandidate(
    candidateId: string,
    registrations: readonly StoredPeripheralRegistration[],
  ): { readonly status: 'ready'; readonly model: 'Mancer Ghoul MK2'; readonly identityFingerprint: string }
    | { readonly status: 'disabled' }
    | { readonly status: 'not-found' }
    | { readonly status: 'stale' }
    | { readonly status: 'duplicate' } {
    const runtime = this.options.peripherals;
    if (!runtime?.enabled) return { status: 'disabled' };
    const candidate = runtime.listCandidates().find(item => item.id === candidateId);
    if (!candidate) return { status: 'not-found' };
    if (candidate.generation !== runtime.currentGeneration() || !/^hmac-sha256:[0-9a-f]{64}$/i.test(candidate.identityFingerprint)) return { status: 'stale' };
    if (registrations.some(item => item.identityFingerprint.toLowerCase() === candidate.identityFingerprint.toLowerCase())) return { status: 'duplicate' };
    return { status: 'ready', model: candidate.model, identityFingerprint: candidate.identityFingerprint.toLowerCase() };
  }

  listPublicCandidates(registrations: readonly StoredPeripheralRegistration[] = []): readonly PeripheralDiscoveryCandidate[] {
    const runtime = this.options.peripherals;
    if (!runtime?.enabled) return [];
    return runtime.listCandidates()
      .filter(candidate => candidate.generation === runtime.currentGeneration() &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate.id) &&
        /^hmac-sha256:[0-9a-f]{64}$/i.test(candidate.identityFingerprint) &&
        !registrations.some(item => item.identityFingerprint.toLowerCase() === candidate.identityFingerprint.toLowerCase()) &&
        peripheralSupportsRgb({
          temporary: true,
          supportedColors: candidate.supportedColors,
          ...(candidate.supportedRange && { supportedRange: candidate.supportedRange }),
        }, qualifiedColor))
      .map(candidate => ({
        id: candidate.id,
        model: candidate.model,
        capabilities: {
          rgb: {
            supportedColors: candidate.supportedColors.map(copyColor),
            temporary: true as const,
            ...(runtime.sustainedRgb && { sustained: true as const }),
            ...(candidate.supportedRange && { supportedRange: { ...candidate.supportedRange } }),
          },
          effects: false as const,
          ...(runtime.sustainedRgb && {
            softwareEffects: keyboardSoftwareEffects,
            softwareBrightness: true,
            softwareSpeed: true,
          }),
          brightness: false as const,
          speed: false as const,
          direction: false as const,
          lightingPower: false as const,
        } satisfies PeripheralCapabilities,
      }));
  }

  peripheralConnectionState(peripheralId: string): 'connected' | 'disconnected' | 'discovering' | 'unavailable' | 'unsupported' {
    const runtime = this.options.peripherals;
    return runtime?.enabled ? runtime.getConnectionState(peripheralId) : 'unavailable';
  }

  private dispatchLamps(
    operationId: string,
    target: OperationTarget,
    action: NonNullable<ReturnType<typeof runtimeLampAction>>,
    members: readonly GroupMember[],
  ): void {
    for (const member of members) {
      if (member.type !== 'lamp') continue;
      let result: CommandResult | undefined;
      try {
        if (target.type !== 'keyboard') {
          result = this.options.devices.submitCollectiveCommand?.(operationId, target, member.id, action);
        }
      } catch {
        result = undefined;
      }
      if (!result) {
        this.updateMember(operationId, member, 'failed', 'Lamp command could not be accepted');
      } else {
        this.observeLampResult(result);
      }
    }
  }

  private dispatchKeyboard(operationId: string, member: GroupMember, action: MixedCommandAction, color?: RgbColor): void {
    const runtime = this.options.peripherals;
    if (!runtime?.enabled) {
      this.updateMember(operationId, member, 'unavailable', 'Keyboard control is unavailable');
      return;
    }
    if (runtime.writesEnabled === false) {
      this.updateMember(operationId, member, 'unavailable', 'Keyboard lighting writes are disabled during read-only qualification');
      return;
    }
    const lightingConfiguration = action.type === 'keyboard-lighting' ? action.configuration : undefined;
    if (action.type !== 'color' && action.type !== 'rgb-preset' && !lightingConfiguration) {
      this.updateMember(operationId, member, 'unsupported', 'Keyboard action is not supported');
      return;
    }
    if (lightingConfiguration?.mode === 'effect' && !runtime.applyLightingConfiguration) {
      this.updateMember(operationId, member, 'unsupported', 'Software lighting effects are unavailable');
      return;
    }
    if (!color || !runtime.supportsColor(member.id, color)) {
      this.updateMember(operationId, member, 'unsupported', 'The keyboard does not support the requested RGB value');
      return;
    }
    if (runtime.getConnectionState(member.id) !== 'connected') {
      this.updateMember(operationId, member, 'unavailable', 'Keyboard is unavailable');
      return;
    }
    this.updateMember(operationId, member, 'pending');
    const controller = new AbortController();
    const controllers = this.activeKeyboardOperations.get(operationId) ?? new Set<AbortController>();
    controllers.add(controller);
    this.activeKeyboardOperations.set(operationId, controllers);
    void Promise.resolve().then(() => lightingConfiguration && runtime.applyLightingConfiguration
      ? runtime.applyLightingConfiguration!(member.id, lightingConfiguration, progress => {
        const status = keyboardStatus(progress);
        const message = keyboardStatusMessage(progress, runtime.sustainedRgb);
        if (!terminalMemberStatuses.has(status)) {
          const counts = acknowledgementCounts(progress);
          this.updateMember(operationId, member, status, message, counts.reports, counts.frames);
        }
      }, operationId, controller.signal)
      : runtime.applyTemporaryRgb(member.id, color, progress => {
      const status = keyboardStatus(progress);
      const message = keyboardStatusMessage(progress, runtime.sustainedRgb);
      if (!terminalMemberStatuses.has(status)) {
        const counts = acknowledgementCounts(progress);
        this.updateMember(operationId, member, status, message, counts.reports, counts.frames);
      }
      }, operationId, controller.signal)).then(result => {
      const counts = acknowledgementCounts(result);
      this.updateMember(operationId, member, keyboardStatus(result), keyboardStatusMessage(result, runtime.sustainedRgb), counts.reports, counts.frames);
    }).catch(() => {
      this.updateMember(operationId, member, 'failed', 'Keyboard RGB request failed');
    }).finally(() => {
      controllers.delete(controller);
      if (controllers.size === 0 && this.activeKeyboardOperations.get(operationId) === controllers) {
        this.activeKeyboardOperations.delete(operationId);
      }
    });
  }

  private updateMember(
    operationId: string,
    member: GroupMember,
    status: MixedMemberStatus,
    message?: string,
    keyboardAcknowledgedReports?: number,
    keyboardFramesAcknowledged?: number,
  ): void {
    const current = this.operations.get(operationId);
    if (!current) return;
    const members = current.members.map(item => {
      if (memberKey(item.member) !== memberKey(member) || terminalMemberStatuses.has(item.status)) return item;
      return {
        ...item,
        status,
        ...(message && { message }),
        ...(member.type === 'keyboard' && validKeyboardAcknowledgementCount(keyboardAcknowledgedReports, this.options.peripherals?.sustainedRgb)
          ? { keyboardAcknowledgedReports } : {}),
        ...(member.type === 'keyboard' && validKeyboardFrameCount(keyboardFramesAcknowledged, this.options.peripherals?.sustainedRgb)
          ? { keyboardFramesAcknowledged } : {}),
      };
    });
    if (members.every((item, index) => item === current.members[index])) return;
    this.replaceOperation({ ...current, members, status: operationStatus(members) });
  }

  private replaceOperation(operation: MixedCommandResult): void {
    this.operations.set(operation.operationId, normalizeOperation(operation, this.options.peripherals?.sustainedRgb));
    this.revision += 1;
  }

  private getOperation(id: string): MixedCommandResult {
    const operation = this.operations.get(id);
    if (!operation) throw new Error('Mixed operation was not recorded');
    return normalizeOperation(operation, this.options.peripherals?.sustainedRgb);
  }

  private makeRoom(): boolean {
    while (this.operationOrder.length >= this.historyLimit) {
      const removableIndex = this.operationOrder.findIndex(id => {
        const operation = this.operations.get(id);
        return operation !== undefined && operation.members.every(member => terminalMemberStatuses.has(member.status));
      });
      if (removableIndex < 0) return false;
      const [removedId] = this.operationOrder.splice(removableIndex, 1);
      if (removedId) this.operations.delete(removedId);
      this.revision += 1;
    }
    return true;
  }

  private pruneSuppressedRuntimeIds(): void {
    const activeRuntimeIds = new Set((this.options.devices.commandResults?.() ?? []).map(result => result.commandId));
    for (const id of this.suppressedRuntimeIds) {
      if (!activeRuntimeIds.has(id)) this.suppressedRuntimeIds.delete(id);
    }
  }
}
