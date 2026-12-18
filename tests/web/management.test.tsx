import { App as AntApp, ConfigProvider } from 'antd';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { Device, Group, LightingState, PeripheralRegistration, Preset } from '../../src/shared/contracts.js';
import type { DeviceCreateRequest, DiscoveryCandidate, GroupCreateRequest, PresetCreateRequest } from '../../src/web/api.js';
import { DiscoveryDrawer } from '../../src/web/components/DiscoveryDrawer.js';
import { ManagementDialogs, type ManagementTab } from '../../src/web/components/ManagementDialogs.js';
import { themeConfig } from '../../src/web/theme.js';

const deviceId = '1d824d6e-1f9d-42f1-8c56-397ef78f0101';
const groupId = 'd4724b24-74c6-4c29-a49d-f343e3bd8bf0';
const presetId = '68467a84-6ea8-4e1f-a8b2-1049b99e2101';
const candidateId = 'simulated-candidate-secret-shaped-id';

const state: LightingState = { power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 700 };
const lamp: Device = {
  id: deviceId, name: 'Desk lamp', model: 'LED BULB W5K', availability: 'online', state,
  capabilities: {
    power: true, modes: ['white', 'colour'],
    white: { brightness: { minimum: 10, maximum: 1000, step: 1 }, temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' } },
    color: { brightness: { minimum: 0, maximum: 1000, step: 1 }, red: { minimum: 0, maximum: 255, step: 1 }, green: { minimum: 0, maximum: 255, step: 1 }, blue: { minimum: 0, maximum: 255, step: 1 } },
  },
};
const group: Group = { id: groupId, name: 'Reading corner', members: [{ type: 'lamp', id: deviceId }], deviceIds: [deviceId] };
const preset: Preset = { id: presetId, name: 'Warm evening', category: 'preset', state: { power: true, mode: 'white', brightness: 360, temperature: 220 } };
const candidate: DiscoveryCandidate = { id: candidateId, alias: 'bulb-1', name: 'LED BULB W5K', model: 'LED BULB W5K', protocol: '3.4' };
const keyboardId = 'ab5cf648-5f43-4b26-9a4a-684e073f8c01';
const keyboard: PeripheralRegistration = {
  id: keyboardId, name: 'Studio keyboard', model: 'Mancer Ghoul MK2', availability: 'online', connectionState: 'connected',
  capabilities: { rgb: { supportedColors: [{ red: 254, green: 0, blue: 0 }], temporary: true }, effects: false,
    brightness: false, speed: false, direction: false, lightingPower: false },
};

function renderManagement({ initialTab = 'devices', devices = [lamp], keyboards = [], groups = [], presets = [], favoriteDeviceIds = [], ...callbacks }: {
  readonly initialTab?: ManagementTab;
  readonly devices?: readonly Device[];
  readonly keyboards?: readonly PeripheralRegistration[];
  readonly groups?: readonly Group[];
  readonly presets?: readonly Preset[];
  readonly favoriteDeviceIds?: readonly string[];
  readonly onRenameDevice?: (id: string, name: string) => Promise<void>;
  readonly onDeleteDevice?: (id: string) => Promise<void>;
  readonly onSaveGroup?: (id: string | undefined, body: GroupCreateRequest) => Promise<void>;
  readonly onDeleteGroup?: (id: string) => Promise<void>;
  readonly onSavePreset?: (id: string | undefined, body: PresetCreateRequest) => Promise<void>;
  readonly onDeletePreset?: (id: string) => Promise<void>;
  readonly onToggleFavorite?: (id: string) => Promise<void>;
}) {
  return {
    ...render(<ConfigProvider theme={themeConfig}><AntApp><ManagementDialogs
      open
      onClose={vi.fn()}
      initialTab={initialTab}
      devices={devices}
      keyboards={keyboards}
      groups={groups}
      presets={presets}
      favoriteDeviceIds={favoriteDeviceIds}
      onRenameDevice={callbacks.onRenameDevice ?? vi.fn(async () => undefined)}
      onDeleteDevice={callbacks.onDeleteDevice ?? vi.fn(async () => undefined)}
      onSaveGroup={callbacks.onSaveGroup ?? vi.fn(async () => undefined)}
      onDeleteGroup={callbacks.onDeleteGroup ?? vi.fn(async () => undefined)}
      onSavePreset={callbacks.onSavePreset ?? vi.fn(async () => undefined)}
      onDeletePreset={callbacks.onDeletePreset ?? vi.fn(async () => undefined)}
      onToggleFavorite={callbacks.onToggleFavorite ?? vi.fn(async () => undefined)}
    /></AntApp></ConfigProvider>),
  };
}

test('scans on request and registers an authorized candidate without rendering its API identifier', async () => {
  const onDiscover = vi.fn(async () => [candidate]);
  const onRegister = vi.fn(async (request: DeviceCreateRequest) => { expect(request.candidateId).toBe(candidateId); });
  render(<ConfigProvider theme={themeConfig}><AntApp><DiscoveryDrawer
    open onClose={vi.fn()} candidates={[]} loading={false} error={null}
    onDiscover={onDiscover} onRegister={onRegister}
  /></AntApp></ConfigProvider>);

  expect(onDiscover).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Scan local network' }));
  expect((await screen.findAllByText('LED BULB W5K')).length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toContain(candidateId);
  expect(document.body.textContent).not.toMatch(/local key|\b192\.168\./i);
  fireEvent.click(screen.getByRole('button', { name: 'Register LED BULB W5K' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Device name' }), { target: { value: 'Office light' } });
  fireEvent.click(screen.getByRole('button', { name: 'Register device' }));

  await waitFor(() => expect(onRegister).toHaveBeenCalledWith({ candidateId, name: 'Office light' }));
});
test('renames a device and toggles its favorite status', async () => {
  const onRenameDevice = vi.fn(async () => undefined);
  const onDeleteDevice = vi.fn(async () => undefined);
  const onToggleFavorite = vi.fn(async () => undefined);
  renderManagement({ onRenameDevice, onDeleteDevice, onToggleFavorite });

  fireEvent.click(screen.getByRole('button', { name: 'Rename Desk lamp' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Device name' }), { target: { value: 'Reading light' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save device name' }));
  await waitFor(() => expect(onRenameDevice).toHaveBeenCalledWith(deviceId, 'Reading light'));

  fireEvent.click(screen.getByRole('button', { name: 'Mark Desk lamp as favorite' }));
  await waitFor(() => expect(onToggleFavorite).toHaveBeenCalledWith(deviceId));

  fireEvent.click(screen.getByRole('button', { name: 'Remove Desk lamp' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Remove$/ }));
  await waitFor(() => expect(onDeleteDevice).toHaveBeenCalledWith(deviceId));
});

test('creates and edits groups without issuing lighting commands', async () => {
  const onSaveGroup = vi.fn(async () => undefined);
  renderManagement({ initialTab: 'groups', onSaveGroup });

  fireEvent.click(screen.getByRole('button', { name: 'Create group' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Group name' }), { target: { value: 'Desk pair' } });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Add group member' }));
  fireEvent.click(screen.getByRole('option', { name: /Desk lamp.*Lamp.*online/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Save group' }));
  await waitFor(() => expect(onSaveGroup).toHaveBeenCalledWith(undefined, { name: 'Desk pair', members: [{ type: 'lamp', id: deviceId }] }));

  expect(screen.queryByRole('button', { name: 'Power on' })).not.toBeInTheDocument();
});

test('edits and deletes an existing group', async () => {
  const onSaveGroup = vi.fn(async () => undefined);
  const onDeleteGroup = vi.fn(async () => undefined);
  renderManagement({ initialTab: 'groups', groups: [group], onSaveGroup, onDeleteGroup });

  fireEvent.click(screen.getByRole('button', { name: 'Edit Reading corner' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Group name' }), { target: { value: 'Reading lights' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save group' }));
  await waitFor(() => expect(onSaveGroup).toHaveBeenCalledWith(groupId, { name: 'Reading lights', members: [{ type: 'lamp', id: deviceId }] }));

  fireEvent.click(screen.getByRole('button', { name: 'Delete Reading corner' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Delete$/ }));
  await waitFor(() => expect(onDeleteGroup).toHaveBeenCalledWith(groupId));
});

test('creates a mixed group with typed members and preserves explicit member order', async () => {
  const onSaveGroup = vi.fn(async () => undefined);
  renderManagement({ initialTab: 'groups', keyboards: [keyboard], onSaveGroup });

  fireEvent.click(screen.getByRole('button', { name: 'Create group' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Group name' }), { target: { value: 'Studio setup' } });
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Add group member' }));
  fireEvent.click(screen.getByRole('option', { name: /Desk lamp.*Lamp.*online/ }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Add group member' }));
  fireEvent.click(screen.getByRole('option', { name: /Studio keyboard.*Keyboard.*online/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Move Studio keyboard up' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save group' }));

  await waitFor(() => expect(onSaveGroup).toHaveBeenCalledWith(undefined, {
    name: 'Studio setup',
    members: [{ type: 'keyboard', id: keyboardId }, { type: 'lamp', id: deviceId }],
  }));
});

test('removes a keyboard from a mixed group without dropping its lamp member', async () => {
  const onSaveGroup = vi.fn(async () => undefined);
  const mixedGroup: Group = {
    id: groupId, name: 'Studio setup',
    members: [{ type: 'lamp', id: deviceId }, { type: 'keyboard', id: keyboardId }], deviceIds: [deviceId],
  };
  renderManagement({ initialTab: 'groups', groups: [mixedGroup], keyboards: [keyboard], onSaveGroup });

  fireEvent.click(screen.getByRole('button', { name: 'Edit Studio setup' }));
  const orderedMembers = screen.getByRole('list', { name: 'Ordered group members' });
  const keyboardRow = within(orderedMembers).getByRole('listitem', { name: 'Studio keyboard, keyboard, connected' });
  expect(within(keyboardRow).getByText('Keyboard', { selector: '.group-member-type' })).toBeInTheDocument();
  expect(within(keyboardRow).getByText('connected', { selector: '.group-member-availability' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Studio keyboard from group' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save group' }));

  await waitFor(() => expect(onSaveGroup).toHaveBeenCalledWith(groupId, {
    name: 'Studio setup', members: [{ type: 'lamp', id: deviceId }],
  }));
});

test('creates a lighting favorite with independent RGB and brightness state', async () => {
  const onSavePreset = vi.fn(async () => undefined);
  renderManagement({ initialTab: 'presets', onSavePreset });

  fireEvent.click(screen.getByRole('button', { name: 'New saved lighting' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Saved lighting name' }), { target: { value: 'Green desk' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Lighting favorite' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'HEX color' }), { target: { value: '#00FF00' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Brightness percent' }), { target: { value: '55' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save lighting' }));

  await waitFor(() => expect(onSavePreset).toHaveBeenCalledWith(undefined, {
    name: 'Green desk', category: 'favorite',
    state: { power: true, mode: 'colour', color: { red: 0, green: 255, blue: 0 }, brightness: 550 },
  }));
});

test('edits a saved white preset and deletes it', async () => {
  const onSavePreset = vi.fn(async () => undefined);
  const onDeletePreset = vi.fn(async () => undefined);
  renderManagement({ initialTab: 'presets', presets: [preset], onSavePreset, onDeletePreset });

  fireEvent.click(screen.getByRole('button', { name: 'Edit Warm evening' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Saved lighting name' }), { target: { value: 'Late reading' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save lighting' }));
  await waitFor(() => expect(onSavePreset).toHaveBeenCalledWith(presetId, {
    name: 'Late reading', category: 'preset',
    state: { power: true, mode: 'white', brightness: 360, temperature: 220 },
  }));

  fireEvent.click(screen.getByRole('button', { name: 'Delete Warm evening' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Delete$/ }));
  await waitFor(() => expect(onDeletePreset).toHaveBeenCalledWith(presetId));
});

test('shows sanitized API failures and keeps the edit available for correction', async () => {
  const onRenameDevice = vi.fn(async () => { throw new Error('The local server could not complete the request.'); });
  renderManagement({ onRenameDevice });

  fireEvent.click(screen.getByRole('button', { name: 'Rename Desk lamp' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Device name' }), { target: { value: 'Desk lamp' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save device name' }));
  await waitFor(() => expect(onRenameDevice).toHaveBeenCalledWith(deviceId, 'Desk lamp'));
  const dialogs = screen.getAllByRole('dialog');
  const dialog = dialogs[dialogs.length - 1]!;
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('The local server could not complete this change.');
  expect(within(dialog).getByRole('textbox', { name: 'Device name' })).toHaveValue('Desk lamp');
});
