import type { Page, Route } from '@playwright/test';
import type { CommandResult, CommandTarget, Device, Group, LightingState, Preset } from '../../src/shared/contracts.js';
import type { DiscoveryCandidate, HealthResponse, StateResponse } from '../../src/web/api.js';

const SIMULATED_DEVICE_IDS = ['simulated-device-studio', 'simulated-device-window'] as const;
const SIMULATED_GROUP_ID = 'simulated-group-reading';

const SIMULATED_COLOR_STATE: LightingState = {
  power: true, mode: 'colour', color: { red: 91, green: 157, blue: 225 }, brightness: 680,
};
const SIMULATED_WHITE_STATE: LightingState = {
  power: true, mode: 'white', temperature: 540, brightness: 430,
};

function capabilities(): Device['capabilities'] {
  return {
    power: true,
    modes: ['white', 'colour'],
    white: {
      brightness: { minimum: 10, maximum: 1000, step: 1 },
      temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' },
    },
    color: {
      brightness: { minimum: 0, maximum: 1000, step: 1 },
      red: { minimum: 0, maximum: 255, step: 1 },
      green: { minimum: 0, maximum: 255, step: 1 },
      blue: { minimum: 0, maximum: 255, step: 1 },
    },
  };
}

function simulatedDevice(index: number, offline = false): Device {
  return {
    id: SIMULATED_DEVICE_IDS[index]!,
    name: index === 0 ? 'Studio lamp' : 'Window light',
    model: 'SIMULATED · LED light',
    availability: offline ? 'offline' : 'online',
    capabilities: capabilities(),
    state: offline ? null : index === 0 ? SIMULATED_COLOR_STATE : SIMULATED_WHITE_STATE,
  };
}

export function simulatedSnapshot(options: { readonly secondOffline?: boolean } = {}): StateResponse {
  const devices = [simulatedDevice(0), simulatedDevice(1, options.secondOffline)];
  const groups: readonly Group[] = [{
    id: SIMULATED_GROUP_ID,
    name: 'Reading corner',
    members: SIMULATED_DEVICE_IDS.map(id => ({ type: 'lamp' as const, id })),
    deviceIds: [...SIMULATED_DEVICE_IDS],
  }];
  const presets: readonly Preset[] = [{
    id: 'simulated-preset-evening',
    name: 'Evening light',
    category: 'preset',
    state: { power: true, mode: 'white', brightness: 360, temperature: 260 },
  }];
  return {
    bootId: 'simulated-boot', revision: 1, devices, groups, presets,
    favorites: [], preferences: { favoriteDeviceIds: [] }, commands: [],
    peripherals: [], peripheralCandidates: [], rgbPresets: [], peripheralCommands: [],
  };
}

export const SIMULATED_DISCOVERY_CANDIDATE: DiscoveryCandidate = {
  id: 'simulated-candidate-record', alias: 'bulb-2', name: 'SIMULATED candidate', model: 'SIMULATED · LED light', protocol: '3.4',
};

export interface SimulatedApiState {
  snapshot: StateResponse;
  readonly commands: CommandTarget[];
  readonly registrations: Array<{ readonly candidateId: string; readonly name: string }>;
  discoveries: number;
}

function jsonResponse(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

function targetDevices(target: CommandTarget, snapshot: StateResponse): readonly Device[] {
  if (target.type === 'all') return snapshot.devices;
  if (target.type === 'device') return snapshot.devices.filter(device => device.id === target.deviceId);
  const ids = target.type === 'group'
    ? snapshot.groups.find(group => group.id === target.groupId)?.deviceIds ?? []
    : target.deviceIds;
  return snapshot.devices.filter(device => ids.includes(device.id));
}

export async function installSimulatedApi(page: Page, options: { readonly secondOffline?: boolean } = {}): Promise<SimulatedApiState> {
  const state: SimulatedApiState = {
    snapshot: simulatedSnapshot(options),
    commands: [],
    registrations: [],
    discoveries: 0,
  };
  let nextGroupId = 0;
  let nextPresetId = 0;
  let nextDeviceId = 0;
  let nextCommandId = 0;
  const health: HealthResponse = {
    service: 'LumaByte', version: '0.2.0', mode: 'development', host: '127.0.0.1', port: 4781,
    status: 'ok', storage: { status: 'ok' }, devices: { online: 2, offline: 0, unknown: 0 }, diagnostics: [],
  };

  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();

    if (method === 'GET' && path === '/api/v1/state') return jsonResponse(route, 200, state.snapshot);
    if (method === 'GET' && path === '/api/v1/health') {
      const offline = state.snapshot.devices.filter(device => device.availability === 'offline').length;
      return jsonResponse(route, 200, { ...health, devices: { online: state.snapshot.devices.length - offline, offline, unknown: 0 } });
    }
    if (method === 'POST' && path === '/api/v1/discover') {
      state.discoveries += 1;
      return jsonResponse(route, 200, { candidates: [SIMULATED_DISCOVERY_CANDIDATE] });
    }
    if (method === 'POST' && path === '/api/v1/devices') {
      const requestBody = request.postDataJSON() as { readonly candidateId: string; readonly name: string };
      state.registrations.push(requestBody);
      const newDevice: Device = { ...simulatedDevice(0), id: `simulated-device-new-${++nextDeviceId}`, name: requestBody.name };
      state.snapshot = { ...state.snapshot, revision: state.snapshot.revision + 1, devices: [...state.snapshot.devices, newDevice] };
      return jsonResponse(route, 201, newDevice);
    }
    if (method === 'PATCH' && path === '/api/v1/preferences') {
      const body = request.postDataJSON() as { readonly favoriteDeviceIds: readonly string[] };
      state.snapshot = { ...state.snapshot, revision: state.snapshot.revision + 1, favorites: body.favoriteDeviceIds, preferences: { favoriteDeviceIds: body.favoriteDeviceIds } };
      return jsonResponse(route, 200, state.snapshot.preferences);
    }
    if (method === 'POST' && path === '/api/v1/groups') {
      const body = request.postDataJSON() as { readonly name: string; readonly deviceIds: readonly string[] };
      const group: Group = {
        id: `simulated-group-new-${++nextGroupId}`,
        name: body.name,
        members: body.deviceIds.map(id => ({ type: 'lamp' as const, id })),
        deviceIds: body.deviceIds,
      };
      state.snapshot = { ...state.snapshot, revision: state.snapshot.revision + 1, groups: [...state.snapshot.groups, group] };
      return jsonResponse(route, 201, group);
    }
    if (method === 'PATCH' && path.startsWith('/api/v1/devices/')) {
      const deviceId = decodeURIComponent(path.slice('/api/v1/devices/'.length));
      const body = request.postDataJSON() as { readonly name: string };
      let renamed: Device | undefined;
      const devices = state.snapshot.devices.map(device => {
        if (device.id !== deviceId) return device;
        renamed = { ...device, name: body.name };
        return renamed;
      });
      state.snapshot = { ...state.snapshot, revision: state.snapshot.revision + 1, devices };
      return jsonResponse(route, 200, renamed);
    }
    if (method === 'POST' && path === '/api/v1/presets') {
      const body = request.postDataJSON() as Omit<Preset, 'id'>;
      const preset: Preset = { ...body, id: `simulated-preset-new-${++nextPresetId}` };
      state.snapshot = { ...state.snapshot, revision: state.snapshot.revision + 1, presets: [...state.snapshot.presets, preset] };
      return jsonResponse(route, 201, preset);
    }
    if (method === 'POST' && path === '/api/v1/commands') {
      const body = request.postDataJSON() as { readonly target: CommandTarget };
      state.commands.push(body.target);
      const members = targetDevices(body.target, state.snapshot);
      const hasOffline = members.some(device => device.availability !== 'online');
      const result: CommandResult = {
        commandId: `simulated-command-${++nextCommandId}`,
        target: body.target,
        status: members.length === 0 ? 'unavailable' : hasOffline ? 'partial' : 'requested',
        results: members.map(device => ({ deviceId: device.id, status: device.availability === 'online' ? (hasOffline ? 'confirmed' : 'requested') : 'unavailable' })),
      };
      state.snapshot = { ...state.snapshot, revision: state.snapshot.revision + 1, commands: [result, ...state.snapshot.commands] };
      return jsonResponse(route, 202, { commandId: result.commandId, result });
    }
    return jsonResponse(route, 404, { error: { code: 'not_found', message: 'Simulated route not found.' } });
  });
  return state;
}
