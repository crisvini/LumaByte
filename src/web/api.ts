import type {
  CommandResult,
  CommandTarget,
  Device,
  DeviceCommand,
  Group,
  GroupMember,
  ActiveKeyboardLightingSession,
  KeyboardLightingConfiguration,
  KeyboardLightingPreset,
  KeyboardLightingSelection,
  LightingCommandRequest,
  MixedCommandResult,
  PeripheralDiscoveryCandidate,
  PeripheralRegistration,
  PeripheralSubsystemStatus,
  Preferences,
  Preset,
  RgbColor,
  RgbPreset,
} from '../shared/contracts.js';

export interface StateResponse {
  readonly bootId: string;
  readonly revision: number;
  readonly devices: readonly Device[];
  readonly groups: readonly Group[];
  readonly presets: readonly Preset[];
  readonly favorites: readonly string[];
  readonly preferences: Preferences;
  readonly commands: readonly CommandResult[];
  readonly peripherals: readonly PeripheralRegistration[];
  readonly peripheralSubsystem: PeripheralSubsystemStatus;
  readonly peripheralCandidates: readonly PeripheralDiscoveryCandidate[];
  readonly rgbPresets: readonly RgbPreset[];
  readonly keyboardLighting: readonly KeyboardLightingSelection[];
  readonly keyboardLightingPresets: readonly KeyboardLightingPreset[];
  readonly activeKeyboardLightingSessions: readonly ActiveKeyboardLightingSession[];
  readonly peripheralCommands: readonly MixedCommandResult[];
}

export interface HealthResponse {
  readonly service: 'LumaByte';
  readonly version: string;
  readonly mode: 'development' | 'production';
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly status: 'ok' | 'degraded';
  readonly storage: { readonly status: 'ok' | 'recovered' | 'degraded' };
  readonly devices: { readonly online: number; readonly offline: number; readonly unknown: number };
  readonly diagnostics: readonly { readonly code: string; readonly message: string; readonly alias?: string }[];
}

export interface DiscoveryCandidate {
  readonly id: string;
  readonly alias: 'bulb-1' | 'bulb-2';
  readonly name: string;
  readonly model: string;
  readonly protocol?: '3.1' | '3.2' | '3.3' | '3.4' | '3.5';
}

export interface CommandRequest {
  readonly target: CommandTarget;
  readonly action: LightingCommandRequest;
}

export interface CommandAcceptance {
  readonly commandId: string;
  readonly result: CommandResult;
}

export interface MixedCommandAcceptance {
  readonly commandId: string;
  readonly result: MixedCommandResult;
}

export type MixedGroupCommandAction = Extract<LightingCommandRequest, { readonly type: 'color' | 'rgb-preset' }>;

export interface KeyboardCommandAcceptance {
  readonly commandId: string;
  readonly result: MixedCommandResult;
}

export type RgbPresetCreateRequest = Omit<RgbPreset, 'id'>;
export type KeyboardLightingPresetCreateRequest = Omit<KeyboardLightingPreset, 'id'>;

export interface DeviceCreateRequest {
  readonly candidateId: string;
  readonly name: string;
}

export interface GroupCreateRequest {
  readonly name: string;
  readonly members: readonly GroupMember[];
}

export interface PresetCreateRequest {
  readonly name: string;
  readonly category: 'preset' | 'favorite';
  readonly state: import('../shared/contracts.js').LightingState;
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

interface ApiErrorBody {
  readonly error?: { readonly code?: unknown; readonly message?: unknown };
}

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

function safeApiError(status: number, body: unknown): ApiRequestError {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = (body as ApiErrorBody).error;
    if (error && typeof error.code === 'string' && /^[a-z0-9_]{1,64}$/.test(error.code) &&
        typeof error.message === 'string' && error.message.length <= 240) {
      return new ApiRequestError(status, error.code, error.message);
    }
  }
  return new ApiRequestError(status, 'request_failed', 'The local server could not complete the request.');
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  try {
    return await response.json() as unknown;
  } catch {
    return undefined;
  }
}

export class LumabyteApi {
  constructor(private readonly fetcher: Fetcher = (input, init) => fetch(input, init)) {}

  async getState(signal?: AbortSignal): Promise<StateResponse> {
    return this.request<StateResponse>('/api/v1/state', { signal });
  }

  async getHealth(signal?: AbortSignal): Promise<HealthResponse> {
    const response = await this.fetch('/api/v1/health', { signal });
    const body = await readBody(response);
    if (!response.ok && !(response.status === 503 && this.isDegradedHealth(body))) {
      throw safeApiError(response.status, body);
    }
    return body as HealthResponse;
  }

  async discover(): Promise<readonly DiscoveryCandidate[]> {
    const result = await this.jsonRequest<{ readonly candidates: readonly DiscoveryCandidate[] }>('/api/v1/discover', 'POST', {});
    return result.candidates;
  }

  createDevice(body: DeviceCreateRequest): Promise<Device> {
    return this.jsonRequest('/api/v1/devices', 'POST', body);
  }

  renameDevice(id: string, name: string): Promise<Device> {
    return this.jsonRequest(`/api/v1/devices/${encodeURIComponent(id)}`, 'PATCH', { name });
  }

  deleteDevice(id: string): Promise<void> {
    return this.jsonRequest(`/api/v1/devices/${encodeURIComponent(id)}`, 'DELETE', {});
  }

  createPeripheral(body: DeviceCreateRequest): Promise<PeripheralRegistration> {
    return this.jsonRequest('/api/v1/peripherals', 'POST', body);
  }

  renamePeripheral(id: string, name: string): Promise<PeripheralRegistration> {
    return this.jsonRequest(`/api/v1/peripherals/${encodeURIComponent(id)}`, 'PATCH', { name });
  }

  deletePeripheral(id: string): Promise<void> {
    return this.jsonRequest(`/api/v1/peripherals/${encodeURIComponent(id)}`, 'DELETE', {});
  }

  createGroup(body: GroupCreateRequest): Promise<Group> {
    return this.jsonRequest('/api/v1/groups', 'POST', body);
  }

  updateGroup(id: string, body: Partial<GroupCreateRequest>): Promise<Group> {
    return this.jsonRequest(`/api/v1/groups/${encodeURIComponent(id)}`, 'PATCH', body);
  }

  deleteGroup(id: string): Promise<void> {
    return this.jsonRequest(`/api/v1/groups/${encodeURIComponent(id)}`, 'DELETE', {});
  }

  createPreset(body: PresetCreateRequest): Promise<Preset> {
    return this.jsonRequest('/api/v1/presets', 'POST', body);
  }

  updatePreset(id: string, body: Partial<PresetCreateRequest>): Promise<Preset> {
    return this.jsonRequest(`/api/v1/presets/${encodeURIComponent(id)}`, 'PATCH', body);
  }

  deletePreset(id: string): Promise<void> {
    return this.jsonRequest(`/api/v1/presets/${encodeURIComponent(id)}`, 'DELETE', {});
  }

  createRgbPreset(body: RgbPresetCreateRequest): Promise<RgbPreset> {
    return this.jsonRequest('/api/v1/rgb-presets', 'POST', body);
  }

  updateRgbPreset(id: string, body: Partial<RgbPresetCreateRequest>): Promise<RgbPreset> {
    return this.jsonRequest(`/api/v1/rgb-presets/${encodeURIComponent(id)}`, 'PATCH', body);
  }

  deleteRgbPreset(id: string): Promise<void> {
    return this.jsonRequest(`/api/v1/rgb-presets/${encodeURIComponent(id)}`, 'DELETE', {});
  }

  applyKeyboardLighting(id: string, configuration: KeyboardLightingConfiguration): Promise<KeyboardCommandAcceptance> {
    return this.jsonRequest(`/api/v1/peripherals/${encodeURIComponent(id)}/lighting`, 'POST', { configuration }, AbortSignal.timeout(10_000));
  }

  createKeyboardLightingPreset(body: KeyboardLightingPresetCreateRequest): Promise<KeyboardLightingPreset> {
    return this.jsonRequest('/api/v1/keyboard-lighting-presets', 'POST', body);
  }

  updateKeyboardLightingPreset(id: string, body: Partial<KeyboardLightingPresetCreateRequest>): Promise<KeyboardLightingPreset> {
    return this.jsonRequest(`/api/v1/keyboard-lighting-presets/${encodeURIComponent(id)}`, 'PATCH', body);
  }

  deleteKeyboardLightingPreset(id: string): Promise<void> {
    return this.jsonRequest(`/api/v1/keyboard-lighting-presets/${encodeURIComponent(id)}`, 'DELETE', {});
  }

  updatePreferences(favoriteDeviceIds: readonly string[]): Promise<Preferences> {
    return this.jsonRequest('/api/v1/preferences', 'PATCH', { favoriteDeviceIds });
  }

  sendCommand(request: CommandRequest): Promise<CommandAcceptance> {
    return this.jsonRequest('/api/v1/commands', 'POST', request);
  }

  sendMixedGroupCommand(request: { readonly target: Extract<CommandTarget, { readonly type: 'group' }>; readonly action: MixedGroupCommandAction }): Promise<MixedCommandAcceptance> {
    return this.jsonRequest('/api/v1/commands', 'POST', request);
  }

  async sendKeyboardColor(keyboardId: string, color: RgbColor): Promise<KeyboardCommandAcceptance> {
    const signal = AbortSignal.timeout(10_000);
    try {
      const acceptance = await this.jsonRequest<KeyboardCommandAcceptance>('/api/v1/commands', 'POST', {
        target: { type: 'keyboard', keyboardId },
        action: { type: 'color', color },
      }, signal);
      signal.throwIfAborted();
      return acceptance;
    } catch (error) {
      if (signal.aborted) throw new ApiRequestError(0, 'request_timeout', 'The command request timed out. Check the latest result before trying again.');
      throw error;
    }
  }

  cancelKeyboardCommand(operationId: string): Promise<{ readonly cancelled: true }> {
    return this.jsonRequest(`/api/v1/keyboard-commands/${encodeURIComponent(operationId)}/cancel`, 'POST', {});
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetch(path, init);
    const body = await readBody(response);
    if (!response.ok) throw safeApiError(response.status, body);
    return body as T;
  }

  private async jsonRequest<T>(path: string, method: string, body: unknown, signal?: AbortSignal): Promise<T> {
    return this.request<T>(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...(signal && { signal }),
    });
  }

  private async fetch(path: string, init?: RequestInit): Promise<Response> {
    try {
      return await this.fetcher(path, init);
    } catch {
      throw new ApiRequestError(0, 'server_unavailable', 'The local server is unavailable.');
    }
  }

  private isDegradedHealth(body: unknown): body is HealthResponse {
    return typeof body === 'object' && body !== null && 'status' in body && (body as HealthResponse).status === 'degraded';
  }
}

export const lumabyteApi = new LumabyteApi();

export type ApiLightingAction = DeviceCommand;
