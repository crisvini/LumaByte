import { randomUUID } from 'node:crypto';
import { createLocalTuyaClient, type CreateLocalTuyaClientOptions, type LocalTuyaClient } from '@open-tuya/local';
import type { DiscoveredTuyaDevice } from '@open-tuya/local';
import { setInterval } from 'node:timers';
import type { CommandMemberStatus, CommandResult, CommandTarget, Device, DeviceCommand, LightingCommand, LightingState } from '../shared/contracts.js';
import { verifiedLampCapabilities, type DeviceAlias } from '../shared/capabilities.js';
import { discoverOnInterface } from './discovery.js';
import { isPrivateOnSubnet, physicalEthernetAddresses, selectAuthorizedEthernet, type EthernetAddress } from './network.js';
import { StateStore } from './state-store.js';
import type { AuthorizedNetwork, DeviceIdentity, DeviceRegistration, TuyaProtocolVersion } from './state-schema.js';
import { normalizeDataPoints } from './state-adapter.js';
import { percentToNativeBrightness, rgbToHsv } from './state-adapter.js';
import { decodeColor } from './profiles.js';
import { encodeColor } from './profiles.js';
import { DeviceCommandQueue, type QueuedCommand } from './command-queue.js';
import { DpapiCredentialReader, type CredentialReader } from './credential-reader.js';

export type RuntimeDataPoints = Parameters<Parameters<LocalTuyaClient['onDataPoints']>[0]>[0];
export type RuntimeClient = Pick<LocalTuyaClient, 'connected' | 'onDataPoints' | 'close' | 'readDataPoints' | 'writeDataPoints'>;
export type RuntimeClientOptions = Pick<CreateLocalTuyaClientOptions, 'deviceId' | 'host' | 'version' | 'localKey' | 'localAddress'>;
export type RuntimeClientFactory = (options: RuntimeClientOptions) => RuntimeClient;

export type DeviceRuntimeDiagnostic = 'credentials_unavailable' | 'network_unavailable' | 'configuration_incomplete' | 'device_disconnected';

export interface RuntimeDiagnostic {
  readonly alias: DeviceAlias;
  readonly status: DeviceRuntimeDiagnostic;
}

export interface RuntimeDiscoveryResult {
  readonly accepted: ReadonlyMap<string, DiscoveredTuyaDevice>;
  readonly mismatches: ReadonlyMap<string, DiscoveredTuyaDevice>;
  readonly unverified: ReadonlyMap<string, DiscoveredTuyaDevice>;
}

export type AuthorizedScanner = (
  localAddress: string,
  netmask: string,
  expected: Record<string, { id: string; cloudProductId?: string; lanProductKey?: string }>,
) => Promise<RuntimeDiscoveryResult>;

export interface RuntimeCandidate {
  readonly id: string;
  readonly alias: DeviceAlias;
  readonly name: string;
  readonly model: string;
  readonly protocol: TuyaProtocolVersion;
}

export interface DeviceRuntimeOptions {
  readonly store: StateStore;
  readonly credentialReader?: CredentialReader;
  readonly clientFactory?: RuntimeClientFactory;
  readonly scan?: AuthorizedScanner;
  readonly isAuthorizedNetworkActive?: (network: AuthorizedNetwork) => boolean;
  readonly ethernetAddresses?: () => Promise<readonly EthernetAddress[]>;
  readonly monitorIntervalMs?: number;
  readonly scanIntervalMs?: number;
  readonly connectionTimeoutMs?: number;
  readonly commandIntervalMs?: number;
  readonly commandConfirmationTimeoutMs?: number;
  readonly maximumOutstandingCommands?: number;
  readonly candidateLifetimeMs?: number;
  /** Synchronous, read-only notification after an internal result is recorded. */
  readonly onCommandResult?: (result: Readonly<CommandResult>) => void;
  readonly onStatusChange?: (event: { readonly alias: DeviceAlias; readonly availability: Device['availability']; readonly diagnostic?: DeviceRuntimeDiagnostic }) => void | Promise<void>;
  readonly onDiscoveryCompleted?: (count: number) => void | Promise<void>;
}

interface RuntimeState {
  registration: DeviceRegistration;
  readonly signature: string;
  client?: RuntimeClient;
  unsubscribe?: () => void;
  readonly dataPoints: Record<string, unknown>;
  readonly pendingConfirmations: Map<string, {
    readonly expected: RuntimeDataPoints;
    readonly observed: Record<string, unknown>;
    readonly timer?: NodeJS.Timeout;
    readonly settled?: () => void;
  }>;
  readonly modeMemory: {
    white?: { readonly brightness?: number; readonly temperature?: number };
    colour?: { readonly hue: number; readonly saturation: number; readonly value: number };
  };
  observationRevision: number;
  queue?: DeviceCommandQueue<DeviceCommand>;
  state: LightingState | null;
  availability: Device['availability'];
  lastSeenAt?: string;
  lastConnectionReadAt?: number;
  connectionReadTask?: Promise<boolean>;
  attemptedAt: number;
  connectedOnce: boolean;
  diagnostic?: DeviceRuntimeDiagnostic;
}

interface CandidateEntry {
  readonly expiresAt: number;
  readonly seed: { readonly alias: DeviceAlias; readonly identity: DeviceIdentity };
  readonly candidate: RuntimeCandidate;
}

const names: Readonly<Record<DeviceAlias, string>> = {
  'bulb-1': 'LED BULB W5K',
  'bulb-2': 'Luminaria A60',
};

const protocolVersions = new Set<TuyaProtocolVersion>(['3.1', '3.2', '3.3', '3.4', '3.5']);
const maximumCommandResults = 100;
const maximumOutstandingCommands = 100;
const initialStateReadRetryMs = 5_000;
const terminalCommandStatuses = new Set<CommandMemberStatus>(['confirmed', 'unavailable', 'unsupported', 'superseded', 'failed']);

function aggregateCommandStatus(results: CommandResult['results']): CommandResult['status'] {
  if (results.length === 0) return 'failed';
  const firstStatus = results[0]!.status;
  if (results.every(result => result.status === firstStatus)) return firstStatus;
  if (results.some(result => result.status === 'requested' || result.status === 'pending')) return 'pending';
  return 'partial';
}

function isTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'REQUEST_TIMED_OUT';
}

function expectedPointsMatch(current: Readonly<Record<string, unknown>>, expected: RuntimeDataPoints): boolean {
  return Object.entries(expected).every(([key, value]) => current[key] === value);
}

function signature(registration: DeviceRegistration): string {
  const { deviceId, host, version } = registration.identity;
  return JSON.stringify([registration.alias, deviceId, host ?? null, version ?? null]);
}

function reportedNetworkState(announcement: DiscoveredTuyaDevice, network: AuthorizedNetwork): boolean {
  return announcement.host.length > 0 && isPrivateOnSubnet(announcement.host, network.localAddress, network.netmask) && protocolVersions.has(announcement.version);
}

function identityForAnnouncement(previous: DeviceIdentity, announcement: DiscoveredTuyaDevice): DeviceIdentity {
  return {
    deviceId: previous.deviceId,
    ...(previous.cloudProductId !== undefined && { cloudProductId: previous.cloudProductId }),
    ...(previous.lanProductKey !== undefined && { lanProductKey: previous.lanProductKey }),
    observedProductKey: announcement.productKey,
    host: announcement.host,
    version: announcement.version,
  };
}

function expectedIdentities(registrations: readonly DeviceRegistration[]): Record<string, { id: string; cloudProductId?: string; lanProductKey?: string }> {
  return Object.fromEntries(registrations.map(registration => [registration.alias, {
    id: registration.identity.deviceId,
    ...(registration.identity.cloudProductId !== undefined && { cloudProductId: registration.identity.cloudProductId }),
    ...((registration.identity.lanProductKey ?? registration.identity.observedProductKey) !== undefined && {
      lanProductKey: registration.identity.lanProductKey ?? registration.identity.observedProductKey,
    }),
  }]));
}

export class DeviceRuntime {
  private readonly states = new Map<string, RuntimeState>();
  private readonly candidates = new Map<string, CandidateEntry>();
  private readonly credentialReader: CredentialReader;
  private readonly clientFactory: RuntimeClientFactory;
  private readonly scanner: AuthorizedScanner;
  private activeNetwork: AuthorizedNetwork | undefined;
  private pinnedInterfaceIndex: number | undefined;
  private networkCheck: Promise<void> | undefined;
  private networkRevision = 0;
  private rescanAfterCurrent = false;
  private readonly monitorIntervalMs: number;
  private readonly scanIntervalMs: number;
  private readonly connectionTimeoutMs: number;
  private readonly candidateLifetimeMs: number;
  private readonly commandIntervalMs: number;
  private readonly commandConfirmationTimeoutMs: number;
  private readonly maximumOutstandingCommandCount: number;
  private readonly commandResultsById = new Map<string, CommandResult>();
  private readonly commandResultOrder: string[] = [];
  private syncQueue: Promise<void> = Promise.resolve();
  private scanTask: Promise<readonly RuntimeCandidate[]> | undefined;
  private monitorTimer: NodeJS.Timeout | undefined;
  private discoveryTimer: NodeJS.Timeout | undefined;
  private started = false;
  private closed = false;
  private revision = 0;

  get stateRevision(): number {
    return this.revision;
  }

  constructor(private readonly options: DeviceRuntimeOptions) {
    this.credentialReader = options.credentialReader ?? new DpapiCredentialReader();
    this.clientFactory = options.clientFactory ?? (clientOptions => createLocalTuyaClient(clientOptions));
    this.scanner = options.scan ?? discoverOnInterface;
    this.monitorIntervalMs = options.monitorIntervalMs ?? 2_500;
    this.scanIntervalMs = options.scanIntervalMs ?? 120_000;
    this.connectionTimeoutMs = options.connectionTimeoutMs ?? 15_000;
    this.candidateLifetimeMs = options.candidateLifetimeMs ?? 300_000;
    this.commandIntervalMs = options.commandIntervalMs ?? 150;
    this.commandConfirmationTimeoutMs = options.commandConfirmationTimeoutMs ?? 5_500;
    this.maximumOutstandingCommandCount = options.maximumOutstandingCommands ?? maximumOutstandingCommands;
  }

  async start(): Promise<void> {
    if (this.started || this.closed) return;
    this.started = true;
    await this.updateNetwork();
    await this.sync(this.options.store.snapshot.registrations);
    this.monitorTimer = setInterval(() => { this.refreshAvailability(); void this.updateNetwork().catch(() => undefined); }, this.monitorIntervalMs);
    this.discoveryTimer = setInterval(() => { void this.discover().catch(() => undefined); }, this.scanIntervalMs);
    this.monitorTimer.unref();
    this.discoveryTimer.unref();
    if (this.activeNetwork && !this.options.isAuthorizedNetworkActive) void this.discover().catch(() => undefined);
  }

  private updateNetwork(): Promise<void> {
    if (this.networkCheck) return this.networkCheck;
    this.networkCheck = this.resolveNetwork().finally(() => { this.networkCheck = undefined; });
    return this.networkCheck;
  }

  private async resolveNetwork(): Promise<void> {
    const configured = this.options.store.snapshot.network;
    let next: AuthorizedNetwork | undefined;
    if (configured && this.options.isAuthorizedNetworkActive) {
      if (this.options.isAuthorizedNetworkActive(configured)) next = configured;
    } else if (configured) {
      const addresses = await (this.options.ethernetAddresses ?? physicalEthernetAddresses)();
      const selected = selectAuthorizedEthernet(configured, addresses, this.pinnedInterfaceIndex);
      if (selected) {
        this.pinnedInterfaceIndex ??= selected.interfaceIndex;
        next = { localAddress: selected.address, netmask: configured.netmask };
      }
    }
    if (this.closed || JSON.stringify(next) === JSON.stringify(this.activeNetwork)) return;
    this.activeNetwork = next;
    this.networkRevision += 1;
    this.candidates.clear();
    for (const state of this.states.values()) this.setStatus(state, 'offline', 'network_unavailable');
    const task = this.syncQueue.then(async () => {
      const states = [...this.states.values()];
      this.states.clear();
      await Promise.all(states.map(state => this.closeState(state)));
      await this.reconcile(this.options.store.snapshot.registrations);
    });
    this.syncQueue = task.catch(() => undefined);
    await task;
    if (next && !this.closed && this.states.size > 0) {
      if (this.scanTask) this.rescanAfterCurrent = true;
      else void this.discover().catch(() => undefined);
    }
  }

  listDevices(registrations: readonly DeviceRegistration[]): readonly Device[] {
    this.refreshAvailability();
    return registrations.map(registration => {
      const state = this.states.get(registration.publicId);
      return {
        id: registration.publicId,
        name: registration.name,
        model: names[registration.alias],
        availability: state?.availability ?? 'unknown',
        capabilities: verifiedLampCapabilities[registration.alias],
        state: state?.state ?? null,
        ...(state?.lastSeenAt && { lastSeenAt: state.lastSeenAt }),
      };
    });
  }

  diagnostics(): readonly RuntimeDiagnostic[] {
    return [...this.states.values()]
      .filter(state => state.diagnostic !== undefined)
      .map(state => ({ alias: state.registration.alias, status: state.diagnostic! }));
  }

  submitCommand(commandId: string, deviceId: string, action: LightingCommand): CommandResult | undefined {
    return this.submitMemberCommand(commandId, { type: 'device', deviceId }, deviceId, action, false);
  }

  submitCollectiveCommand(commandId: string, target: CommandTarget, deviceId: string, action: DeviceCommand): CommandResult | undefined {
    return this.submitMemberCommand(commandId, target, deviceId, action, true);
  }

  private submitMemberCommand(
    commandId: string,
    target: CommandTarget,
    deviceId: string,
    action: DeviceCommand,
    collective: boolean,
  ): CommandResult | undefined {
    const current = this.commandResultsById.get(commandId);
    if (current && (JSON.stringify(current.target) !== JSON.stringify(target) || current.results.some(result => result.deviceId === deviceId))) {
      return undefined;
    }
    const state = this.states.get(deviceId);
    let status: CommandMemberStatus = 'requested';
    if (!state || !state.client?.connected || state.availability === 'offline' || !state.queue) status = 'unavailable';
    else if (!this.supports(state.registration.alias, action)) status = 'unsupported';

    const coalesceKey = action.type === 'color' || action.type === 'brightness' ? action.type : undefined;
    const queuedCommand = { commandId, value: action, ...(coalesceKey && { coalesceKey }) };
    if (status === 'requested' && state?.queue?.isAtCapacity(queuedCommand)) {
      if (!collective) return undefined;
      status = 'failed';
    }

    if (!current && !this.makeRoomForCommandResult()) return undefined;
    const supersededCommandId = status === 'requested' ? state?.queue?.coalescedCommandId(queuedCommand) : undefined;
    if (supersededCommandId) this.setCommandStatus(supersededCommandId, deviceId, 'superseded');

    const results = [...(current?.results ?? []), { deviceId, status }];
    const result = this.recordCommandResult({
      commandId,
      target,
      status: aggregateCommandStatus(results),
      results,
    });
    if (status !== 'requested' || !state?.queue) return structuredClone(result);

    const enqueueResult = state.queue.enqueue(queuedCommand);
    if (enqueueResult === 'full') this.setCommandStatus(commandId, deviceId, 'failed');
    else if (enqueueResult === 'unavailable') this.setCommandStatus(commandId, deviceId, 'unavailable');
    return structuredClone(result);
  }

  commandResults(): readonly CommandResult[] {
    return this.commandResultOrder.flatMap(commandId => {
      const result = this.commandResultsById.get(commandId);
      return result ? [structuredClone(result)] : [];
    });
  }

  sync(registrations: readonly DeviceRegistration[]): Promise<void> {
    const copied = structuredClone(registrations);
    const task = this.syncQueue.then(() => this.reconcile(copied));
    this.syncQueue = task.catch(() => undefined);
    return task;
  }

  discover(): Promise<readonly RuntimeCandidate[]> {
    if (this.scanTask) return this.scanTask;
    if (this.closed) return Promise.reject(new Error('Device runtime is closed'));
    const task = this.runDiscovery();
    this.scanTask = task;
    void task.finally(() => {
      if (this.scanTask === task) this.scanTask = undefined;
      if (this.rescanAfterCurrent) {
        this.rescanAfterCurrent = false;
        if (!this.closed && this.activeNetwork) void this.discover().catch(() => undefined);
      }
    }).catch(() => undefined);
    return task;
  }

  consumeCandidate(candidateId: string): { readonly alias: DeviceAlias; readonly identity: DeviceIdentity } | undefined {
    const candidate = this.candidates.get(candidateId);
    if (!candidate || candidate.expiresAt <= Date.now()) {
      this.candidates.delete(candidateId);
      return undefined;
    }
    return structuredClone(candidate.seed);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.monitorTimer);
    clearInterval(this.discoveryTimer);
    await this.networkCheck?.catch(() => undefined);
    await this.scanTask?.catch(() => undefined);
    await this.syncQueue;
    const states = [...this.states.values()];
    this.states.clear();
    await Promise.all(states.map(state => this.closeState(state)));
    this.candidates.clear();
  }

  private async runDiscovery(): Promise<readonly RuntimeCandidate[]> {
    const snapshot = this.options.store.snapshot;
    const network = this.activeNetwork;
    if (!network) throw new Error('Authorized network is unavailable');
    const networkRevision = this.networkRevision;
    const registered = snapshot.registrations;
    if (registered.length === 0) return [];
    const result = await this.scanner(network.localAddress, network.netmask, expectedIdentities(registered));
    if (this.closed || networkRevision !== this.networkRevision) return [];
    const changed = new Map<string, DiscoveredTuyaDevice>();
    const newCandidates: RuntimeCandidate[] = [];
    this.candidates.clear();

    for (const [aliasValue, announcement] of result.accepted) {
      if (aliasValue !== 'bulb-1' && aliasValue !== 'bulb-2') continue;
      const alias = aliasValue;
      const registration = registered.find(item => item.alias === alias);
      if (!registration || announcement.deviceId !== registration.identity.deviceId || !reportedNetworkState(announcement, network)) continue;
      const id = randomUUID();
      const candidate: RuntimeCandidate = { id, alias, name: names[alias], model: names[alias], protocol: announcement.version };
      const seedIdentity = identityForAnnouncement(registration.identity, announcement);
      this.candidates.set(id, { expiresAt: Date.now() + this.candidateLifetimeMs, seed: { alias, identity: seedIdentity }, candidate });
      newCandidates.push(candidate);
      if (registration.identity.host !== announcement.host || registration.identity.version !== announcement.version ||
          registration.identity.observedProductKey !== announcement.productKey) {
        changed.set(alias, announcement);
      }
    }

    if (changed.size > 0) {
      const updated = await this.options.store.update(current => ({
        ...current,
        registrations: current.registrations.map(registration => {
          const announcement = changed.get(registration.alias);
          if (!announcement || registration.identity.deviceId !== announcement.deviceId) return registration;
          return { ...registration, identity: identityForAnnouncement(registration.identity, announcement) };
        }),
      }));
      await this.sync(updated.registrations);
    }

    this.notify(this.options.onDiscoveryCompleted?.(newCandidates.length));

    return newCandidates;
  }

  private async reconcile(registrations: readonly DeviceRegistration[]): Promise<void> {
    if (!this.started || this.closed) return;
    const desired = new Map(registrations.map(registration => [registration.publicId, registration]));
    for (const [publicId, state] of this.states) {
      const registration = desired.get(publicId);
      if (!registration || signature(registration) !== state.signature) {
        this.states.delete(publicId);
        if (state.state !== null || state.availability !== 'unknown') this.revision += 1;
        await this.closeState(state);
      }
    }
    for (const registration of registrations) {
      if (!this.states.has(registration.publicId)) await this.openState(registration);
      else {
        const state = this.states.get(registration.publicId);
        if (state) state.registration = registration;
      }
    }
  }

  private async openState(registration: DeviceRegistration): Promise<void> {
    const identity = registration.identity;
    const state: RuntimeState = {
      registration,
      signature: signature(registration),
      dataPoints: {},
      pendingConfirmations: new Map(),
      modeMemory: {},
      observationRevision: 0,
      state: null,
      availability: 'unknown',
      attemptedAt: Date.now(),
      connectedOnce: false,
    };
    this.states.set(registration.publicId, state);

    const network = this.activeNetwork;
    if (!identity.host || !identity.version || !identity.deviceId || !this.options.store.snapshot.network) {
      this.setStatus(state, 'offline', 'configuration_incomplete');
      return;
    }
    if (!network) {
      this.setStatus(state, 'offline', 'network_unavailable');
      return;
    }
    if (!isPrivateOnSubnet(identity.host, network.localAddress, network.netmask)) {
      this.setStatus(state, 'offline', 'network_unavailable');
      return;
    }

    let key: Buffer | undefined;
    try {
      key = await this.credentialReader.read(registration.alias);
    } catch {
      this.setStatus(state, 'offline', 'credentials_unavailable');
      return;
    }
    if (key.length !== 16) {
      key.fill(0);
      this.setStatus(state, 'offline', 'credentials_unavailable');
      return;
    }

    if (this.closed || this.activeNetwork !== network || this.states.get(registration.publicId) !== state) {
      key.fill(0);
      return;
    }

    try {
      const clientOptions: RuntimeClientOptions = {
        deviceId: identity.deviceId,
        host: identity.host,
        version: identity.version,
        localKey: key.toString('ascii'),
        localAddress: network.localAddress,
      };
      const client = this.clientFactory(clientOptions);
      state.client = client;
      state.unsubscribe = client.onDataPoints(points => {
        if (this.closed || this.states.get(registration.publicId) !== state) return;
        this.applyDataPoints(state, points);
      });
      state.queue = new DeviceCommandQueue({
        intervalMs: this.commandIntervalMs,
        maximumOutstanding: this.maximumOutstandingCommandCount,
        canSend: () => this.isActiveAndConnected(state),
        execute: command => this.executeCommand(state, command),
        onSuperseded: commandId => this.setCommandStatus(commandId, state.registration.publicId, 'superseded'),
        onUnavailable: commandId => this.setCommandStatus(commandId, state.registration.publicId, 'unavailable'),
      });
      this.refreshStateAvailability(state);
    } catch {
      this.setStatus(state, 'offline', 'device_disconnected');
    } finally {
      key.fill(0);
    }
  }

  private refreshAvailability(): void {
    for (const state of this.states.values()) this.refreshStateAvailability(state);
  }

  private applyDataPoints(state: RuntimeState, points: RuntimeDataPoints): void {
    state.observationRevision += 1;
    const observed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(points)) {
      if (!['20', '21', '22', '23', '24'].includes(key)) continue;
      if (key === '20' && typeof value !== 'boolean') continue;
      if (key === '21' && value !== 'white' && value !== 'colour' && value !== 'scene' && value !== 'music') continue;
      if ((key === '22' && (!Number.isInteger(value) || Number(value) < 10 || Number(value) > 1000)) ||
          (key === '23' && (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 1000))) continue;
      if (key === '24') {
        if (typeof value !== 'string') continue;
        try {
          decodeColor(value);
        } catch {
          continue;
        }
      }
      state.dataPoints[key] = value;
      observed[key] = value;
    }

    const nextState = normalizeDataPoints(state.registration.alias, state.dataPoints);
    if (JSON.stringify(nextState) !== JSON.stringify(state.state)) {
      state.state = nextState;
      this.revision += 1;
    }
    this.rememberModeState(state);
    for (const [commandId, confirmation] of state.pendingConfirmations) {
      for (const key of Object.keys(confirmation.expected)) {
        if (Object.prototype.hasOwnProperty.call(observed, key)) confirmation.observed[key] = observed[key];
      }
      if (expectedPointsMatch(confirmation.observed, confirmation.expected)) this.finishCommand(state, commandId, 'confirmed');
    }
    const lastSeenAt = new Date().toISOString();
    if (state.lastSeenAt !== lastSeenAt) {
      state.lastSeenAt = lastSeenAt;
      this.revision += 1;
    }
    state.connectedOnce = true;
    this.setStatus(state, 'online');
  }

  private refreshStateAvailability(state: RuntimeState): void {
    if (state.diagnostic === 'credentials_unavailable' || state.diagnostic === 'network_unavailable' || state.diagnostic === 'configuration_incomplete') return;
    if (state.client?.connected) {
      const reconnected = state.availability !== 'online';
      state.connectedOnce = true;
      this.setStatus(state, 'online');
      if (reconnected || state.state === null) this.readStateAfterConnection(state, reconnected);
      return;
    }
    if (state.connectedOnce || Date.now() - state.attemptedAt >= this.connectionTimeoutMs) {
      this.setStatus(state, 'offline', 'device_disconnected');
      return;
    }
    this.setStatus(state, 'unknown');
  }

  private readStateAfterConnection(state: RuntimeState, force: boolean): void {
    if (state.connectionReadTask || !state.client || !this.isActiveAndConnected(state)) return;
    const now = Date.now();
    if (!force && state.lastConnectionReadAt !== undefined && now - state.lastConnectionReadAt < initialStateReadRetryMs) return;
    state.lastConnectionReadAt = now;
    const task = this.readCurrentState(state).finally(() => {
      if (state.connectionReadTask === task) state.connectionReadTask = undefined;
    });
    state.connectionReadTask = task;
  }

  private setStatus(state: RuntimeState, availability: Device['availability'], diagnostic?: DeviceRuntimeDiagnostic): void {
    const changed = state.availability !== availability || state.diagnostic !== diagnostic;
    if (state.availability !== availability) this.revision += 1;
    state.availability = availability;
    state.diagnostic = diagnostic;
    if (availability === 'offline') {
      state.queue?.markUnavailable();
      for (const commandId of state.pendingConfirmations.keys()) this.finishCommand(state, commandId, 'unavailable');
    }
    if (!changed || !this.options.onStatusChange) return;
    this.notify(this.options.onStatusChange({ alias: state.registration.alias, availability, ...(diagnostic && { diagnostic }) }));
  }

  private notify(result: void | Promise<void> | undefined): void {
    if (result && typeof result.then === 'function') void result.catch(() => undefined);
  }

  private async closeState(state: RuntimeState): Promise<void> {
    state.queue?.close();
    for (const commandId of this.commandResultOrder) {
      const result = this.commandResultsById.get(commandId);
      const member = result?.results.find(item => item.deviceId === state.registration.publicId);
      if (member && (member.status === 'requested' || member.status === 'pending')) {
        this.setCommandStatus(commandId, state.registration.publicId, 'unavailable');
      }
    }
    for (const commandId of state.pendingConfirmations.keys()) this.finishCommand(state, commandId, 'unavailable');
    state.unsubscribe?.();
    await state.client?.close().catch(() => undefined);
  }

  private supports(alias: DeviceAlias, action: DeviceCommand): boolean {
    const capabilities = verifiedLampCapabilities[alias];
    switch (action.type) {
      case 'power': return capabilities.power;
      case 'color': return capabilities.modes.includes('colour');
      case 'brightness': return capabilities.white.brightness.maximum >= 10 && capabilities.color.brightness.maximum >= 10;
      case 'mode': return capabilities.modes.includes(action.value);
      case 'temperature': return capabilities.modes.includes('white');
      case 'apply-state': {
        if (!capabilities.power) return false;
        if (action.state.mode === 'white') {
          return capabilities.modes.includes('white') &&
            this.supportsRange(capabilities.white.brightness, action.state.brightness) &&
            this.supportsRange(capabilities.white.temperature, action.state.temperature);
        }
        return capabilities.modes.includes('colour') &&
          this.supportsRange(capabilities.color.brightness, action.state.brightness) &&
          this.supportsRange(capabilities.color.red, action.state.color.red) &&
          this.supportsRange(capabilities.color.green, action.state.color.green) &&
          this.supportsRange(capabilities.color.blue, action.state.color.blue);
      }
    }
  }

  private supportsRange(range: { readonly minimum: number; readonly maximum: number; readonly step: number }, value: number): boolean {
    return Number.isInteger(value) && value >= range.minimum && value <= range.maximum &&
      (value - range.minimum) % range.step === 0;
  }

  private recordCommandResult(result: CommandResult): CommandResult {
    const previous = this.commandResultsById.get(result.commandId);
    if (!this.commandResultsById.has(result.commandId)) this.commandResultOrder.push(result.commandId);
    this.commandResultsById.set(result.commandId, structuredClone(result));
    if (JSON.stringify(previous) !== JSON.stringify(result)) this.revision += 1;
    if (this.options.onCommandResult) {
      const detached = structuredClone(result);
      Object.freeze(detached.target);
      for (const member of detached.results) Object.freeze(member);
      Object.freeze(detached.results);
      Object.freeze(detached);
      try {
        this.options.onCommandResult(detached);
      } catch {
        // A result observer cannot change runtime records or queue execution.
      }
    }
    return result;
  }

  private makeRoomForCommandResult(): boolean {
    while (this.commandResultOrder.length >= maximumCommandResults) {
      const removableIndex = this.commandResultOrder.findIndex(commandId => {
        const current = this.commandResultsById.get(commandId);
        return current !== undefined && current.results.length > 0 &&
          current.results.every(result => terminalCommandStatuses.has(result.status));
      });
      if (removableIndex < 0) return false;
      const [removedId] = this.commandResultOrder.splice(removableIndex, 1);
      if (removedId) this.commandResultsById.delete(removedId);
      this.revision += 1;
    }
    return true;
  }

  private setCommandStatus(commandId: string, deviceId: string, status: CommandMemberStatus): void {
    const current = this.commandResultsById.get(commandId);
    if (!current) return;
    const member = current.results.find(result => result.deviceId === deviceId);
    if (!member || member.status === status || terminalCommandStatuses.has(member.status)) return;
    const results = current.results.map(result => result.deviceId === deviceId ? { ...result, status } : result);
    this.recordCommandResult({
      ...current,
      status: aggregateCommandStatus(results),
      results,
    });
  }

  private finishCommand(state: RuntimeState, commandId: string, status: CommandMemberStatus): void {
    const confirmation = state.pendingConfirmations.get(commandId);
    if (confirmation?.timer) clearTimeout(confirmation.timer);
    state.pendingConfirmations.delete(commandId);
    this.setCommandStatus(commandId, state.registration.publicId, status);
    confirmation?.settled?.();
  }

  private waitForConfirmation(state: RuntimeState, commandId: string, expected: RuntimeDataPoints): Promise<void> {
    const confirmation = state.pendingConfirmations.get(commandId);
    if (!confirmation) return Promise.resolve();
    if (expectedPointsMatch(confirmation.observed, expected)) {
      this.finishCommand(state, commandId, 'confirmed');
      return Promise.resolve();
    }
    if (confirmation.timer) clearTimeout(confirmation.timer);
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        void this.readCurrentState(state).then(() => {
          this.finishCommand(state, commandId, this.isConfirmed(state, commandId) ? 'confirmed' : 'failed');
        });
      }, this.commandConfirmationTimeoutMs);
      timer.unref();
      state.pendingConfirmations.set(commandId, { expected, observed: confirmation.observed, timer, settled: resolve });
    });
  }

  private rememberModeState(state: RuntimeState): void {
    const brightness = state.dataPoints['22'];
    const temperature = state.dataPoints['23'];
    if (state.dataPoints['21'] === 'white') {
      state.modeMemory.white = {
        ...(Number.isInteger(brightness) && Number(brightness) >= 10 && Number(brightness) <= 1000 && { brightness: Number(brightness) }),
        ...(Number.isInteger(temperature) && Number(temperature) >= 0 && Number(temperature) <= 1000 && { temperature: Number(temperature) }),
      };
    }
    const color = state.dataPoints['24'];
    if (typeof color === 'string') {
      try {
        state.modeMemory.colour = decodeColor(color);
      } catch {
        // Invalid reports are excluded from the runtime cache before this point.
      }
    }
  }

  private isActiveAndConnected(state: RuntimeState): boolean {
    return !this.closed && this.states.get(state.registration.publicId) === state && state.client?.connected === true;
  }

  private commandPoints(state: RuntimeState, action: DeviceCommand): RuntimeDataPoints | undefined {
    if (action.type === 'apply-state') {
      if (action.state.mode === 'white') {
        return {
          '20': action.state.power,
          '21': 'white',
          '22': action.state.brightness,
          '23': action.state.temperature,
        } as RuntimeDataPoints;
      }
      const color = rgbToHsv(action.state.color);
      return {
        '20': action.state.power,
        '21': 'colour',
        '24': encodeColor({ ...color, value: action.state.brightness }),
      } as RuntimeDataPoints;
    }
    if (action.type === 'power') return { '20': action.value } as RuntimeDataPoints;
    if (action.type === 'color') {
      const requestedColor = rgbToHsv(action.color);
      let currentColor = state.modeMemory.colour;
      const wireColor = state.dataPoints['24'];
      if (typeof wireColor === 'string') {
        try {
          currentColor = decodeColor(wireColor);
        } catch {
          currentColor = state.modeMemory.colour;
        }
      }
      return {
        '21': 'colour',
        '24': encodeColor({ hue: requestedColor.hue, saturation: requestedColor.saturation, value: Math.max(10, currentColor?.value ?? 1000) }),
      } as RuntimeDataPoints;
    }
    if (action.type === 'brightness') {
      const brightness = percentToNativeBrightness(action.percent);
      if (state.dataPoints['21'] === 'white') return { '22': brightness } as RuntimeDataPoints;
      if (state.dataPoints['21'] === 'colour') {
        const color = state.modeMemory.colour;
        if (!color) return undefined;
        return { '24': encodeColor({ ...color, value: brightness }) } as RuntimeDataPoints;
      }
      return undefined;
    }
    if (action.type === 'mode') {
      if (action.value === 'white') {
        const white = state.modeMemory.white;
        return {
          '21': 'white',
          ...(white?.brightness !== undefined && { '22': white.brightness }),
          ...(white?.temperature !== undefined && { '23': white.temperature }),
        } as RuntimeDataPoints;
      }
      const color = state.modeMemory.colour;
      return { '21': 'colour', ...(color && { '24': encodeColor(color) }) } as RuntimeDataPoints;
    }
    return { '21': 'white', '23': action.value } as RuntimeDataPoints;
  }

  private async executeCommand(state: RuntimeState, command: QueuedCommand<DeviceCommand>): Promise<void> {
    if (!this.isActiveAndConnected(state)) {
      this.setCommandStatus(command.commandId, state.registration.publicId, 'unavailable');
      return;
    }
    const points = this.commandPoints(state, command.value);
    if (!points) {
      this.setCommandStatus(command.commandId, state.registration.publicId, 'unsupported');
      return;
    }
    this.setCommandStatus(command.commandId, state.registration.publicId, 'pending');
    state.pendingConfirmations.set(command.commandId, { expected: points, observed: {} });

    try {
      await state.client?.writeDataPoints(points);
    } catch (error) {
      if (!isTimeout(error)) {
        this.finishCommand(state, command.commandId, this.isActiveAndConnected(state) ? 'failed' : 'unavailable');
        return;
      }

      const readSucceeded = await this.readCurrentState(state);
      if (this.isConfirmed(state, command.commandId)) {
        this.finishCommand(state, command.commandId, 'confirmed');
        return;
      }
      if (!readSucceeded || !this.isActiveAndConnected(state)) {
        if (!this.isActiveAndConnected(state)) this.finishCommand(state, command.commandId, 'unavailable');
        else await this.waitForConfirmation(state, command.commandId, points);
        return;
      }

      try {
        await state.client?.writeDataPoints(points);
      } catch (retryError) {
        if (!isTimeout(retryError)) {
          this.finishCommand(state, command.commandId, this.isActiveAndConnected(state) ? 'failed' : 'unavailable');
          return;
        }
        const retryReadSucceeded = await this.readCurrentState(state);
        if (this.isConfirmed(state, command.commandId)) this.finishCommand(state, command.commandId, 'confirmed');
        else if (!this.isActiveAndConnected(state)) this.finishCommand(state, command.commandId, 'unavailable');
        else if (retryReadSucceeded) this.finishCommand(state, command.commandId, 'failed');
        else await this.waitForConfirmation(state, command.commandId, points);
        return;
      }
    }

    await this.readCurrentState(state);
    if (this.isConfirmed(state, command.commandId)) this.finishCommand(state, command.commandId, 'confirmed');
    else await this.waitForConfirmation(state, command.commandId, points);
  }

  private isConfirmed(state: RuntimeState, commandId: string): boolean {
    const confirmation = state.pendingConfirmations.get(commandId);
    return this.commandResultsById.get(commandId)?.status === 'confirmed' ||
      Boolean(confirmation && expectedPointsMatch(confirmation.observed, confirmation.expected));
  }

  private async readCurrentState(state: RuntimeState): Promise<boolean> {
    if (!this.isActiveAndConnected(state) || !state.client) return false;
    const observationRevision = state.observationRevision;
    try {
      const points = await state.client.readDataPoints();
      if (!this.isActiveAndConnected(state)) return false;
      if (state.observationRevision === observationRevision) this.applyDataPoints(state, points);
      return true;
    } catch {
      return false;
    }
  }
}
