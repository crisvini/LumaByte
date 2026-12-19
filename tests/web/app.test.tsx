import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { CommandResult, CommandTarget, Device, Group, Preferences } from '../../src/shared/contracts.js';
import type { CommandAcceptance, HealthResponse, LumabyteApi, StateResponse } from '../../src/web/api.js';
import { App } from '../../src/web/App.js';

const deviceId = '1d824d6e-1f9d-42f1-8c56-397ef78f0101';

const device: Device = {
  id: deviceId,
  name: 'Desk lamp',
  model: 'LED BULB W5K',
  availability: 'online',
  capabilities: {
    power: true,
    modes: ['white', 'colour'],
    white: { brightness: { minimum: 10, maximum: 1000, step: 1 }, temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' } },
    color: {
      brightness: { minimum: 0, maximum: 1000, step: 1 },
      red: { minimum: 0, maximum: 255, step: 1 },
      green: { minimum: 0, maximum: 255, step: 1 },
      blue: { minimum: 0, maximum: 255, step: 1 },
    },
  },
  state: { power: true, mode: 'colour', color: { red: 220, green: 40, blue: 32 }, brightness: 720 },
};

function state(devices: readonly Device[], groups: readonly Group[] = [], favorites: readonly string[] = []): StateResponse {
  return {
    bootId: 'boot-a', revision: 1, devices, groups, presets: [], favorites,
    peripherals: [], peripheralSubsystem: { state: 'disabled', writesEnabled: false, boundedContinuousRgb: false, message: 'Keyboard support is disabled.' },
    peripheralCandidates: [], rgbPresets: [], keyboardLighting: [], keyboardLightingPresets: [], activeKeyboardLightingSessions: [], peripheralCommands: [],
    preferences: { favoriteDeviceIds: favorites }, commands: [],
  };
}

const health: HealthResponse = {
  service: 'LumaByte', version: '0.2.0', mode: 'development', host: '127.0.0.1', port: 4781,
  status: 'ok', storage: { status: 'ok' }, devices: { online: 1, offline: 0, unknown: 0 }, diagnostics: [],
};

function api(snapshot: StateResponse): LumabyteApi {
  return {
    getState: vi.fn(async () => snapshot),
    getHealth: vi.fn(async () => health),
  } as unknown as LumabyteApi;
}

test('renders the Reactive Obsidian Aero shell and a confirmed device state', async () => {
  render(<App api={api(state([device], [], [deviceId]))} />);

  expect(screen.getByRole('img', { name: 'LumaByte' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'All Lights' })).toBeVisible();
  expect(screen.getByText('Your lights. Your rules.')).toBeVisible();
  expect(await screen.findByText('Server online')).toBeVisible();
  expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'All Lights' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Devices' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Groups' })).toBeVisible();
  expect(screen.getByRole('button', { name: /^Favorites/ })).toBeVisible();

  const card = screen.getByRole('article', { name: 'Desk lamp' });
  expect(within(card).getByText('Online')).toBeVisible();
  expect(within(card).getByText('Color')).toBeVisible();
  expect(within(card).getByText('72%')).toBeVisible();
  expect(within(card).getByRole('button', { name: 'Open controls for Desk lamp' })).toBeVisible();
  expect(within(card).getByRole('button', { name: 'Remove Desk lamp from favorites' })).toBeVisible();
});

test('shows a color draft on the device bulb as a preview before command dispatch', async () => {
  const currentState = state([device]);
  const sendCommand = vi.fn(async ({ target }: { readonly target: CommandTarget }): Promise<CommandAcceptance> => {
    const result: CommandResult = {
      commandId: 'simulated-preview-command',
      target,
      status: 'requested',
      results: [{ deviceId, status: 'requested' }],
    };
    return { commandId: result.commandId, result };
  });
  const client = { ...api(currentState), sendCommand } as unknown as LumabyteApi;
  render(<App api={client} />);
  await screen.findByRole('article', { name: 'Desk lamp' });
  fireEvent.click(screen.getByRole('button', { name: 'Open controls for Desk lamp' }));
  const controlPanel = within(screen.getByRole('complementary', { name: 'Lighting controls' }));
  const hex = await controlPanel.findByRole('textbox', { name: 'HEX color' });
  await waitFor(() => expect(hex).toBeEnabled());

  fireEvent.change(hex, { target: { value: '#00FF00' } });

  const card = screen.getByRole('article', { name: 'Desk lamp' });
  expect(within(card).getByText('Preview')).toBeVisible();
  expect(within(card).getByRole('img', { name: /preview adjustment/i })).toHaveAttribute('data-preview', 'true');
  expect(sendCommand).not.toHaveBeenCalled();
});

test('serializes favorite toggles while a preference update is pending', async () => {
  const secondDevice: Device = { ...device, id: 'f65354fa-c5a0-4c67-9c96-fb44582047ee', name: 'Corner lamp' };
  const currentState = state([device, secondDevice]);
  let resolvePreferences: ((preferences: Preferences) => void) | undefined;
  const updatePreferences = vi.fn(() => new Promise<Preferences>(resolve => { resolvePreferences = resolve; }));
  const client = { ...api(currentState), updatePreferences } as unknown as LumabyteApi;
  render(<App api={client} />);
  await screen.findByRole('article', { name: 'Corner lamp' });

  const firstToggle = screen.getByRole('button', { name: 'Add Desk lamp to favorites' });
  const secondToggle = screen.getByRole('button', { name: 'Add Corner lamp to favorites' });
  fireEvent.click(firstToggle);

  expect(updatePreferences).toHaveBeenCalledTimes(1);
  expect(updatePreferences).toHaveBeenCalledWith([deviceId]);
  expect(secondToggle).toBeDisabled();
  fireEvent.click(secondToggle);
  expect(updatePreferences).toHaveBeenCalledTimes(1);

  await act(async () => {
    resolvePreferences?.({ favoriteDeviceIds: [deviceId] });
  });
  await waitFor(() => expect(secondToggle).not.toBeDisabled());
});

test('shows an explicit empty state instead of synthetic devices', async () => {
  render(<App api={api(state([]))} />);

  expect(await screen.findByText('No lights are registered yet')).toBeVisible();
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Discover devices' })).toHaveLength(2);
});

test('filters navigation to groups and device favorites without changing lighting', async () => {
  const group: Group = { id: 'd4724b24-74c6-4c29-a49d-f343e3bd8bf0', name: 'Reading corner', members: [{ type: 'lamp', id: deviceId }], deviceIds: [deviceId] };
  render(<App api={api(state([device], [group], [deviceId]))} />);

  await screen.findByRole('article', { name: 'Desk lamp' });
  screen.getByRole('button', { name: 'Groups' }).click();
  expect(await screen.findByText('Reading corner')).toBeVisible();
  expect(screen.queryByRole('article', { name: 'Desk lamp' })).not.toBeInTheDocument();

  screen.getByRole('button', { name: /^Favorites/ }).click();
  expect(await screen.findByRole('article', { name: 'Desk lamp' })).toBeVisible();
});
