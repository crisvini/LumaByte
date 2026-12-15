import { randomUUID } from 'node:crypto';
import { createLocalTuyaClient, type CreateLocalTuyaClientOptions, type LocalTuyaClient } from '@open-tuya/local';
import type { DiscoveredTuyaDevice } from '@open-tuya/local';
import { networkInterfaces } from 'node:os';
import { setInterval } from 'node:timers';
import type { Device, LightingState } from '../shared/contracts.js';
import { verifiedLampCapabilities, type DeviceAlias } from '../shared/capabilities.js';
import { discoverOnInterface } from './discovery.js';
import { isPrivateOnSubnet } from './network.js';
import { StateStore } from './state-store.js';
import type { AuthorizedNetwork, DeviceIdentity, DeviceRegistration, TuyaProtocolVersion } from './state-schema.js';
import { normalizeDataPoints } from './state-adapter.js';
import { decodeColor } from './profiles.js';
import { DpapiCredentialReader, type CredentialReader } from './credential-reader.js';

export type RuntimeDataPoints = Parameters<Parameters<LocalTuyaClient['onDataPoints']>[0]>[0];
export type RuntimeClient = Pick<LocalTuyaClient, 'connected' | 'onDataPoints' | 'close'>;
export type RuntimeClientOptions = Pick<CreateLocalTuyaClientOptions, 'deviceId' | 'host' | 'version' | 'localKey'>;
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
  readonly monitorIntervalMs?: number;
  readonly scanIntervalMs?: number;
  readonly connectionTimeoutMs?: number;
  readonly candidateLifetimeMs?: number;
  readonly onStatusChange?: (event: { readonly alias: DeviceAlias; readonly availability: Device['availability']; readonly diagnostic?: DeviceRuntimeDiagnostic }) => void | Promise<void>;
  readonly onDiscoveryCompleted?: (count: number) => void | Promise<void>;
}

interface RuntimeState {
  registration: DeviceRegistration;
  readonly signature: string;
  client?: RuntimeClient;
  unsubscribe?: () => void;
  readonly dataPoints: Record<string, unknown>;
  state: LightingState | null;
  availability: Device['availability'];
  lastSeenAt?: string;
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

function signature(registration: DeviceRegistration): string {
  const { deviceId, host, version } = registration.identity;
  return JSON.stringify([registration.alias, deviceId, host ?? null, version ?? null]);
}

function defaultNetworkActive(network: AuthorizedNetwork): boolean {
  return Object.values(networkInterfaces()).flatMap(addresses => addresses ?? [])
    .some(address => address.family === 'IPv4' && !address.internal && address.address === network.localAddress && address.netmask === network.netmask);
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
  private readonly networkActive: (network: AuthorizedNetwork) => boolean;
  private readonly monitorIntervalMs: number;
  private readonly scanIntervalMs: number;
  private readonly connectionTimeoutMs: number;
  private readonly candidateLifetimeMs: number;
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
    this.networkActive = options.isAuthorizedNetworkActive ?? defaultNetworkActive;
    this.monitorIntervalMs = options.monitorIntervalMs ?? 2_500;
    this.scanIntervalMs = options.scanIntervalMs ?? 120_000;
    this.connectionTimeoutMs = options.connectionTimeoutMs ?? 15_000;
    this.candidateLifetimeMs = options.candidateLifetimeMs ?? 300_000;
  }

  async start(): Promise<void> {
    if (this.started || this.closed) return;
    this.started = true;
    await this.sync(this.options.store.snapshot.registrations);
    this.monitorTimer = setInterval(() => this.refreshAvailability(), this.monitorIntervalMs);
    this.discoveryTimer = setInterval(() => { void this.discover().catch(() => undefined); }, this.scanIntervalMs);
    this.monitorTimer.unref();
    this.discoveryTimer.unref();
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
    await this.scanTask?.catch(() => undefined);
    await this.syncQueue;
    const states = [...this.states.values()];
    this.states.clear();
    await Promise.all(states.map(state => this.closeState(state)));
    this.candidates.clear();
  }

  private async runDiscovery(): Promise<readonly RuntimeCandidate[]> {
    const snapshot = this.options.store.snapshot;
    const network = snapshot.network;
    if (!network || !this.networkActive(network)) throw new Error('Authorized network is unavailable');
    const registered = snapshot.registrations;
    if (registered.length === 0) return [];
    const result = await this.scanner(network.localAddress, network.netmask, expectedIdentities(registered));
    if (this.closed) return [];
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
      state: null,
      availability: 'unknown',
      attemptedAt: Date.now(),
      connectedOnce: false,
    };
    this.states.set(registration.publicId, state);

    const network = this.options.store.snapshot.network;
    if (!network || !identity.host || !identity.version || !identity.deviceId) {
      this.setStatus(state, 'offline', 'configuration_incomplete');
      return;
    }
    if (!this.networkActive(network) || !isPrivateOnSubnet(identity.host, network.localAddress, network.netmask)) {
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

    try {
      const clientOptions: RuntimeClientOptions = {
        deviceId: identity.deviceId,
        host: identity.host,
        version: identity.version,
        localKey: key.toString('ascii'),
      };
      const client = this.clientFactory(clientOptions);
      state.client = client;
      state.unsubscribe = client.onDataPoints(points => {
        if (this.closed || this.states.get(registration.publicId) !== state) return;
        this.applyDataPoints(state, points);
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
    }

    const nextState = normalizeDataPoints(state.registration.alias, state.dataPoints);
    if (JSON.stringify(nextState) !== JSON.stringify(state.state)) {
      state.state = nextState;
      this.revision += 1;
    }
    state.lastSeenAt = new Date().toISOString();
    state.connectedOnce = true;
    this.setStatus(state, 'online');
  }

  private refreshStateAvailability(state: RuntimeState): void {
    if (state.diagnostic === 'credentials_unavailable' || state.diagnostic === 'network_unavailable' || state.diagnostic === 'configuration_incomplete') return;
    if (state.client?.connected) {
      state.connectedOnce = true;
      this.setStatus(state, 'online');
      return;
    }
    if (state.connectedOnce || Date.now() - state.attemptedAt >= this.connectionTimeoutMs) {
      this.setStatus(state, 'offline', 'device_disconnected');
      return;
    }
    this.setStatus(state, 'unknown');
  }

  private setStatus(state: RuntimeState, availability: Device['availability'], diagnostic?: DeviceRuntimeDiagnostic): void {
    const changed = state.availability !== availability || state.diagnostic !== diagnostic;
    if (state.availability !== availability) this.revision += 1;
    state.availability = availability;
    state.diagnostic = diagnostic;
    if (!changed || !this.options.onStatusChange) return;
    this.notify(this.options.onStatusChange({ alias: state.registration.alias, availability, ...(diagnostic && { diagnostic }) }));
  }

  private notify(result: void | Promise<void> | undefined): void {
    if (result && typeof result.then === 'function') void result.catch(() => undefined);
  }

  private async closeState(state: RuntimeState): Promise<void> {
    state.unsubscribe?.();
    await state.client?.close().catch(() => undefined);
  }
}
