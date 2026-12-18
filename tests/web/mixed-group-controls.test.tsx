import { App as AntApp, ConfigProvider } from 'antd';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { Device, Group, MixedCommandResult, PeripheralRegistration, RgbColor, RgbPreset } from '../../src/shared/contracts.js';
import { MixedGroupControls } from '../../src/web/components/MixedGroupControls.js';
import { themeConfig } from '../../src/web/theme.js';
import type { MixedCommandAcceptance } from '../../src/web/api.js';

const lampId = '1d824d6e-1f9d-42f1-8c56-397ef78f0101';
const keyboardId = 'ab5cf648-5f43-4b26-9a4a-684e073f8c01';
const groupId = 'd4724b24-74c6-4c29-a49d-f343e3bd8bf0';
const presetId = '68467a84-6ea8-4e1f-a8b2-1049b99e2101';
const red: RgbColor = { red: 254, green: 0, blue: 0 };
const green: RgbColor = { red: 0, green: 255, blue: 0 };
const lamp: Device = {
  id: lampId, name: 'Desk lamp', model: 'LED BULB W5K', availability: 'online',
  state: { power: true, mode: 'colour', color: red, brightness: 700 },
  capabilities: {
    power: true, modes: ['white', 'colour'],
    white: { brightness: { minimum: 10, maximum: 1000, step: 1 }, temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' } },
    color: { brightness: { minimum: 0, maximum: 1000, step: 1 }, red: { minimum: 0, maximum: 255, step: 1 }, green: { minimum: 0, maximum: 255, step: 1 }, blue: { minimum: 0, maximum: 255, step: 1 } },
  },
};
const keyboard: PeripheralRegistration = {
  id: keyboardId, name: 'Studio keyboard', model: 'Mancer Ghoul MK2', availability: 'online', connectionState: 'connected',
  capabilities: { rgb: { supportedColors: [red], temporary: true }, effects: false, brightness: false,
    speed: false, direction: false, lightingPower: false },
};
const group: Group = {
  id: groupId, name: 'Studio',
  members: [{ type: 'lamp', id: lampId }, { type: 'keyboard', id: keyboardId }], deviceIds: [lampId],
};
const preset: RgbPreset = { id: presetId, name: 'Qualified red', color: red };

function operation(status: 'acknowledged' | 'partial', keyboardStatus: 'acknowledged' | 'unsupported'): MixedCommandResult {
  const keyboardMember: MixedCommandResult['members'][number] = {
    member: { type: 'keyboard', id: keyboardId },
    status: keyboardStatus,
    ...(keyboardStatus === 'acknowledged' && { keyboardAcknowledgedReports: 7 }),
    ...(keyboardStatus === 'acknowledged' && { keyboardFramesAcknowledged: 1 }),
    requestedColor: green,
    ...(keyboardStatus === 'unsupported' && { message: 'The keyboard does not support the requested RGB value.' }),
    observation: { status: 'unknown' },
  };
  return {
    operationId: 'operation-id',
    target: { type: 'group', groupId },
    action: { type: 'color', color: green },
    status,
    members: [
      { member: { type: 'lamp', id: lampId }, status: 'confirmed', requestedColor: green, observation: { status: 'unknown' } },
      keyboardMember,
    ],
    acceptedAt: '2026-12-17T12:00:00.000Z',
  };
}

function renderControls({ operations = [], onCommand = vi.fn(async () => ({ commandId: 'new-operation', result: operation('acknowledged', 'acknowledged') } as MixedCommandAcceptance)) }: {
  readonly operations?: readonly MixedCommandResult[];
  readonly onCommand?: (target: { readonly type: 'group'; readonly groupId: string }, action: { readonly type: 'color'; readonly color: RgbColor } | { readonly type: 'rgb-preset'; readonly presetId: string }) => Promise<MixedCommandAcceptance>;
}) {
  return render(<ConfigProvider theme={themeConfig}><AntApp><MixedGroupControls
    group={group} devices={[lamp]} keyboards={[keyboard]} presets={[preset]} operations={operations} stale={false} onCommand={onCommand}
  /></AntApp></ConfigProvider>);
}

test('shows mixed RGB state and distinguishes keyboard protocol acknowledgement from observation', () => {
  renderControls({ operations: [operation('acknowledged', 'acknowledged')] });

  expect(screen.getByText('Unknown', { selector: '.mixed-rgb-state-value' })).toBeInTheDocument();
  expect(screen.getByText(/temporary whole-board RGB is sent/i)).toBeInTheDocument();
  expect(screen.getByText('Protocol acknowledged; current keyboard color remains unobserved.')).toBeInTheDocument();
  expect(screen.getByText('Protocol acknowledgements: 7 across 1 frame.')).toBeInTheDocument();
  expect(screen.getAllByText('Requested #00FF00')).toHaveLength(2);
  expect(screen.getAllByText('Acknowledged')).toHaveLength(2);
});

test('applies one shared RGB preset request and keeps unsupported keyboard colors independent', async () => {
  const onCommand = vi.fn(async () => ({ commandId: 'new-operation', result: operation('partial', 'unsupported') } as MixedCommandAcceptance));
  renderControls({ operations: [operation('partial', 'unsupported')], onCommand });

  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'RGB preset' }));
  fireEvent.click(screen.getByRole('option', { name: /Qualified red/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply RGB preset' }));
  expect(onCommand).toHaveBeenCalledWith({ type: 'group', groupId }, { type: 'rgb-preset', presetId });
  expect(screen.getByText('Partial')).toBeInTheDocument();
  expect(screen.getByText('The keyboard does not support the requested RGB value.')).toBeInTheDocument();
});

test('applies the requested HEX value once without changing keyboard effects', async () => {
  const onCommand = vi.fn(async () => ({ commandId: 'new-operation', result: operation('partial', 'unsupported') } as MixedCommandAcceptance));
  renderControls({ onCommand });

  fireEvent.change(screen.getByRole('textbox', { name: 'Shared HEX color' }), { target: { value: '#00FF00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply shared color' }));
  expect(onCommand).toHaveBeenCalledWith({ type: 'group', groupId }, { type: 'color', color: green });
  expect(onCommand.mock.calls).toHaveLength(1);
});

test('prefers refreshed terminal results over the immediate acceptance for the same operation', async () => {
  const terminal = operation('acknowledged', 'acknowledged');
  const pending: MixedCommandResult = {
    ...terminal,
    status: 'pending',
    members: terminal.members.map(member => ({ ...member, status: 'pending' })),
  };
  const onCommand = vi.fn(async () => ({ commandId: pending.operationId, result: pending } as MixedCommandAcceptance));
  const view = renderControls({ onCommand });

  fireEvent.click(screen.getByRole('button', { name: 'Apply shared color' }));
  await waitFor(() => expect(screen.getByText('Pending', { selector: '.mixed-group-section-heading .ant-tag' })).toBeInTheDocument());
  view.rerender(<ConfigProvider theme={themeConfig}><AntApp><MixedGroupControls
    group={group} devices={[lamp]} keyboards={[keyboard]} presets={[preset]} operations={[terminal]} stale={false} onCommand={onCommand}
  /></AntApp></ConfigProvider>);

  expect(screen.getByText('Acknowledged', { selector: '.mixed-group-section-heading .ant-tag' })).toBeInTheDocument();
  expect(screen.getByRole('listitem', { name: 'Studio keyboard, keyboard, acknowledged' })).toBeInTheDocument();
});
