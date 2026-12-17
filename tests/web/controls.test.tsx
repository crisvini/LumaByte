import { App as AntApp, ConfigProvider } from 'antd';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { CommandResult, CommandTarget, Device, Group, LightingCommandRequest, LightingState, Preset } from '../../src/shared/contracts.js';
import type { CommandAcceptance } from '../../src/web/api.js';
import { ControlPanel } from '../../src/web/components/ControlPanel.js';
import { TargetSummary } from '../../src/web/components/TargetSummary.js';
import { themeConfig } from '../../src/web/theme.js';

const firstId = '1d824d6e-1f9d-42f1-8c56-397ef78f0101';
const secondId = 'f65354fa-c5a0-4c67-9c96-fb44582047ee';
const groupId = 'd4724b24-74c6-4c29-a49d-f343e3bd8bf0';
const commandId = '68467a84-6ea8-4e1f-a8b2-1049b99e2101';

function device(id: string, name: string, state: LightingState | null, availability: Device['availability'] = 'online'): Device {
  return {
    id, name, model: 'LED BULB W5K', availability,
    capabilities: {
      power: true, modes: ['white', 'colour'],
      white: { brightness: { minimum: 10, maximum: 1000, step: 1 }, temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' } },
      color: {
        brightness: { minimum: 0, maximum: 1000, step: 1 },
        red: { minimum: 0, maximum: 255, step: 1 }, green: { minimum: 0, maximum: 255, step: 1 }, blue: { minimum: 0, maximum: 255, step: 1 },
      },
    },
    state,
  };
}

const redState: LightingState = { power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 720 };
const redDevice = device(firstId, 'Desk lamp', redState);

function accepted(target: CommandTarget, status: CommandResult['status'] = 'requested', results?: CommandResult['results']): CommandAcceptance {
  return {
    commandId,
    result: {
      commandId, target, status,
      results: results ?? [{ deviceId: firstId, status: status === 'partial' ? 'confirmed' : status as CommandResult['results'][number]['status'] }],
    },
  };
}

function renderSummary(target: CommandTarget, devices: readonly Device[], groups: readonly Group[] = []) {
  return render(<ConfigProvider theme={themeConfig}><AntApp><TargetSummary target={target} devices={devices} groups={groups} /></AntApp></ConfigProvider>);
}

function renderControls({
  target,
  devices = [redDevice],
  groups = [],
  presets = [],
  selectedIds = [],
  onTargetChange = vi.fn(),
  onCommand = vi.fn(async (commandTarget: CommandTarget) => accepted(commandTarget)),
  onPreviewChange = vi.fn(),
}: {
  readonly target: CommandTarget | null;
  readonly devices?: readonly Device[];
  readonly groups?: readonly Group[];
  readonly presets?: readonly Preset[];
  readonly selectedIds?: readonly string[];
  readonly onTargetChange?: (target: CommandTarget | null) => void;
  readonly onCommand?: (target: CommandTarget, action: LightingCommandRequest) => Promise<CommandAcceptance>;
  readonly onPreviewChange?: (target: CommandTarget, active: boolean) => void;
}) {
  return {
    onTargetChange,
    onCommand,
    ...render(<ConfigProvider theme={themeConfig}><AntApp>
      <ControlPanel target={target} devices={devices} groups={groups} presets={presets} selectedIds={selectedIds} onTargetChange={onTargetChange} onCommand={onCommand} onPreviewChange={onPreviewChange} />
    </AntApp></ConfigProvider>),
  };
}

test('shows mixed power, color, and brightness as separate attributes without averaging', () => {
  const greenDevice = device(secondId, 'Corner lamp', {
    power: false, mode: 'colour', color: { red: 0, green: 255, blue: 0 }, brightness: 280,
  });
  renderSummary({ type: 'all' }, [redDevice, greenDevice]);

  const summary = screen.getByRole('group', { name: 'Target state summary' });
  expect(within(summary).getAllByText('Mixed')).toHaveLength(3);
  expect(within(summary).getByText('Color')).toBeVisible();
  expect(within(summary).queryByText(/RGB 128/)).not.toBeInTheDocument();
});

test('keeps controls disabled until a target is explicitly selected', () => {
  const onCommand = vi.fn(async (target: CommandTarget) => accepted(target));
  renderControls({ target: null, onCommand });

  expect(screen.getByRole('button', { name: 'Power on' })).toBeDisabled();
  expect(onCommand).not.toHaveBeenCalled();
});

test('disables controls when no online target member supports the operation', () => {
  const limited: Device = { ...redDevice, capabilities: { ...redDevice.capabilities, power: false, modes: ['white'] } };
  renderControls({ target: { type: 'device', deviceId: firstId }, devices: [limited] });

  expect(screen.getByRole('button', { name: 'Power on' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Color mode' })).toBeDisabled();
  expect(screen.getByRole('textbox', { name: 'HEX color' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'White mode' })).toBeEnabled();
});

test('keeps collective controls available when an online member supports them', () => {
  const limited: Device = { ...redDevice, capabilities: { ...redDevice.capabilities, power: false, modes: ['white'] } };
  const supported = device(secondId, 'Corner lamp', redState);
  renderControls({ target: { type: 'all' }, devices: [limited, supported] });

  expect(screen.getByRole('button', { name: 'Power on' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Color mode' })).toBeEnabled();
  expect(screen.getByRole('textbox', { name: 'HEX color' })).toBeEnabled();
});

test('disables white mode and temperature when unsupported', () => {
  const colorOnly: Device = { ...redDevice, capabilities: { ...redDevice.capabilities, modes: ['colour'] } };
  renderControls({ target: { type: 'device', deviceId: firstId }, devices: [colorOnly] });

  expect(screen.getByRole('button', { name: 'White mode' })).toBeDisabled();
  expect(screen.getByRole('spinbutton', { name: 'Relative temperature value' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Color mode' })).toBeEnabled();
});

test('sends explicit power actions and labels HTTP acceptance as requested', async () => {
  const target: CommandTarget = { type: 'device', deviceId: firstId };
  const onCommand = vi.fn(async (commandTarget: CommandTarget) => accepted(commandTarget, 'requested'));
  renderControls({ target, onCommand });

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Power on' })); });

  expect(onCommand).toHaveBeenCalledWith(target, { type: 'power', value: true });
  expect((await screen.findAllByText('Requested')).length).toBeGreaterThan(0);
  expect(screen.getByText(/waiting for device confirmation/i)).toBeVisible();
});

test('synchronizes HEX and RGB drafts and sends full-value color independently', async () => {
  const target: CommandTarget = { type: 'device', deviceId: firstId };
  const onCommand = vi.fn(async (commandTarget: CommandTarget) => accepted(commandTarget, 'requested'));
  renderControls({ target, onCommand });

  const hex = screen.getByRole('textbox', { name: 'HEX color' });
  expect(hex).toHaveValue('#FF0000');
  fireEvent.change(hex, { target: { value: '#00ff00' } });
  expect(screen.getByRole('spinbutton', { name: 'Red channel' })).toHaveValue('0');
  expect(screen.getByRole('spinbutton', { name: 'Green channel' })).toHaveValue('255');
  expect(screen.getByRole('spinbutton', { name: 'Blue channel' })).toHaveValue('0');
  fireEvent.blur(hex);

  await waitFor(() => expect(onCommand).toHaveBeenCalledWith(target, { type: 'color', color: { red: 0, green: 255, blue: 0 } }));
});

test('keeps the color draft unchanged when brightness is adjusted', async () => {
  const target: CommandTarget = { type: 'device', deviceId: firstId };
  const onCommand = vi.fn(async (commandTarget: CommandTarget) => accepted(commandTarget, 'requested'));
  renderControls({ target, onCommand });

  const hex = screen.getByRole('textbox', { name: 'HEX color' });
  fireEvent.change(hex, { target: { value: '#00FF00' } });
  fireEvent.blur(hex);
  const brightness = screen.getByRole('spinbutton', { name: 'Brightness percent' });
  fireEvent.change(brightness, { target: { value: '35' } });
  fireEvent.keyDown(brightness, { key: 'Enter', code: 'Enter' });

  await waitFor(() => expect(onCommand).toHaveBeenCalledWith(target, { type: 'brightness', percent: 35 }));
  expect(screen.getByRole('textbox', { name: 'HEX color' })).toHaveValue('#00FF00');
});

test('discarding color keeps the preview active for another dirty attribute', () => {
  const target: CommandTarget = { type: 'device', deviceId: firstId };
  const onPreviewChange = vi.fn();
  renderControls({ target, onPreviewChange });

  fireEvent.change(screen.getByRole('textbox', { name: 'HEX color' }), { target: { value: '#00FF00' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Brightness percent' }), { target: { value: '35' } });
  fireEvent.click(screen.getByRole('button', { name: 'Discard color preview' }));

  expect(screen.getAllByText('Preview')).toHaveLength(1);
  expect(onPreviewChange).toHaveBeenLastCalledWith(target, true);
});

test('preserves a color draft when a periodic snapshot arrives', () => {
  const target: CommandTarget = { type: 'device', deviceId: firstId };
  const onCommand = vi.fn(async (commandTarget: CommandTarget) => accepted(commandTarget, 'requested'));
  const view = renderControls({ target, onCommand });
  const hex = screen.getByRole('textbox', { name: 'HEX color' });
  fireEvent.change(hex, { target: { value: '#00FF00' } });

  const refreshedDevice = device(firstId, 'Desk lamp', {
    power: true, mode: 'colour', color: { red: 0, green: 0, blue: 255 }, brightness: 840,
  });
  view.rerender(<ConfigProvider theme={themeConfig}><AntApp><ControlPanel
    target={target}
    devices={[refreshedDevice]}
    groups={[]}
    presets={[]}
    selectedIds={[]}
    onTargetChange={view.onTargetChange}
    onCommand={onCommand}
  /></AntApp></ConfigProvider>);

  expect(screen.getByRole('textbox', { name: 'HEX color' })).toHaveValue('#00FF00');
  expect(screen.getByText('Preview')).toBeVisible();
  expect(onCommand).not.toHaveBeenCalled();
});

test('keeps debounced color commands separate when the target changes', async () => {
  const firstTarget: CommandTarget = { type: 'device', deviceId: firstId };
  const secondTarget: CommandTarget = { type: 'device', deviceId: secondId };
  const greenDevice = device(secondId, 'Corner lamp', {
    power: true, mode: 'colour', color: { red: 0, green: 255, blue: 0 }, brightness: 500,
  });
  const onCommand = vi.fn(async (commandTarget: CommandTarget) => accepted(commandTarget));
  const view = renderControls({ target: firstTarget, devices: [redDevice, greenDevice], onCommand });
  fireEvent.change(screen.getByRole('textbox', { name: 'HEX color' }), { target: { value: '#00FF00' } });

  view.rerender(<ConfigProvider theme={themeConfig}><AntApp><ControlPanel
    target={secondTarget}
    devices={[redDevice, greenDevice]}
    groups={[]}
    presets={[]}
    selectedIds={[]}
    onTargetChange={view.onTargetChange}
    onCommand={onCommand}
  /></AntApp></ConfigProvider>);
  fireEvent.change(screen.getByRole('textbox', { name: 'HEX color' }), { target: { value: '#0000FF' } });

  await waitFor(() => expect(onCommand).toHaveBeenCalledTimes(2));
  expect(onCommand).toHaveBeenCalledWith(firstTarget, { type: 'color', color: { red: 0, green: 255, blue: 0 } });
  expect(onCommand).toHaveBeenCalledWith(secondTarget, { type: 'color', color: { red: 0, green: 0, blue: 255 } });
});

test('continues to allow a collective command with an offline member and shows independent outcomes', async () => {
  const offlineDevice = device(secondId, 'Corner lamp', null, 'offline');
  const target: CommandTarget = { type: 'group', groupId };
  const result = accepted(target, 'partial', [
    { deviceId: firstId, status: 'confirmed' },
    { deviceId: secondId, status: 'unavailable' },
  ]);
  const onCommand = vi.fn(async () => result);
  renderControls({ target, devices: [redDevice, offlineDevice], groups: [{
    id: groupId, name: 'Both lamps', members: [{ type: 'lamp', id: firstId }, { type: 'lamp', id: secondId }], deviceIds: [firstId, secondId],
  }], onCommand });

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Power on' })); });

  expect(onCommand).toHaveBeenCalledWith(target, { type: 'power', value: true });
  expect(await screen.findByText('Partial')).toBeVisible();
  expect(within(screen.getByText('Desk lamp').parentElement!).getByText('Confirmed')).toBeVisible();
  expect(within(screen.getByText('Corner lamp').parentElement!).getByText('Unavailable')).toBeVisible();
});
