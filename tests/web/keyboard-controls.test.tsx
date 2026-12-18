import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { MixedMemberStatus, PeripheralRegistration, PhysicalObservation, RgbColor } from '../../src/shared/contracts.js';
import { KeyboardControls } from '../../src/web/components/KeyboardControls.js';
import { keyboardActivity } from '../../src/web/keyboard.js';

const color = { red: 254, green: 0, blue: 0 };
const keyboard: PeripheralRegistration = {
  id: 'fixture-keyboard', name: 'Desk keyboard', model: 'Mancer Ghoul MK2', connectionState: 'connected', availability: 'online',
  capabilities: { rgb: { temporary: true, supportedColors: [color] }, effects: false, brightness: false,
    speed: false, direction: false, lightingPower: false },
};
const rangedKeyboard: PeripheralRegistration = {
  ...keyboard,
  capabilities: {
    ...keyboard.capabilities,
    rgb: {
      ...keyboard.capabilities.rgb,
      supportedRange: { minimum: 0, maximum: 255, blackSupported: false },
    },
  },
};
const action = { type: 'color', color } as const;
const target = { type: 'keyboard', keyboardId: keyboard.id } as const;
const member = { type: 'keyboard', id: keyboard.id } as const;

function operation(status: MixedMemberStatus, observation: PhysicalObservation<RgbColor> = { status: 'unknown' }) {
  return {
    operationId: `fixture-${status}`, acceptedAt: '2026-12-17T09:00:00Z', status, target, action,
    members: [{ member, status, observation, ...(status === 'failed' && { message: 'Keyboard RGB request failed' }) }],
  };
}

const callbacks = {
  onApply: vi.fn(async () => {}), onSavePreset: vi.fn(async () => {}),
  onRenamePreset: vi.fn(async () => {}), onDeletePreset: vi.fn(async () => {}),
};

test.each([
  ['requested', 'Requested', true], ['pending', 'Pending', true], ['transmitting', 'Transmitting', true],
  ['acknowledged', 'Acknowledged', false], ['failed', 'Failed', false], ['superseded', 'Superseded', false],
  ['unavailable', 'Unavailable', false], ['unsupported', 'Unsupported', false],
] as const)('presents %s independently of observed color', (status, label, active) => {
  const activity = keyboardActivity([operation(status)]).get(keyboard.id);
  render(<KeyboardControls keyboard={keyboard} activity={activity} presets={[]} sending={false} stale={false} {...callbacks} />);
  const result = within(screen.getByRole('region', { name: 'Last keyboard command' }));
  expect(result.getAllByText(label, { exact: true })).toHaveLength(status === 'acknowledged' ? 2 : 1);
  expect(result.getByText('#FE0000')).toBeVisible();
  expect(result.getByText('Current color unknown')).toBeVisible();
  if (status === 'failed') expect(result.getByText('Keyboard RGB request failed')).toBeVisible();
  const apply = screen.getByRole('button', { name: 'Apply temporary color' });
  if (active) expect(apply).toBeDisabled();
  else expect(apply).toBeEnabled();
});

test('renders actual observation independently of the requested RGB', () => {
  const activity = keyboardActivity([operation('acknowledged', {
    status: 'observed', value: { red: 1, green: 2, blue: 3 }, observedAt: '2026-12-17T09:00:01Z', source: 'owner-visual',
  })]).get(keyboard.id);
  render(<KeyboardControls keyboard={keyboard} activity={activity} presets={[]} sending={false} stale={false} {...callbacks} />);
  const result = within(screen.getByRole('region', { name: 'Last keyboard command' }));
  expect(result.getByText('#FE0000')).toBeVisible();
  expect(result.getByText('#010203')).toBeVisible();
});

test('keeps Apply locked while an earlier operation is still active', () => {
  const activity = keyboardActivity([operation('pending'), operation('unsupported')]).get(keyboard.id);
  expect(activity?.result.status).toBe('unsupported');
  expect(activity?.active).toBe(true);
});

test('keeps Apply unavailable while the subsystem is in read-only qualification mode', () => {
  render(<KeyboardControls keyboard={keyboard} activity={undefined} presets={[]} sending={false} stale={false}
    writesEnabled={false} {...callbacks} />);
  expect(screen.getByText('Keyboard lighting writes are disabled during read-only qualification.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Apply temporary color' })).toBeDisabled();
});

test('shows the bounded run profile and cancels the active operation from keyboard controls', () => {
  const onCancel = vi.fn(async () => {});
  const activity = keyboardActivity([operation('transmitting')]).get(keyboard.id);
  render(<KeyboardControls keyboard={keyboard} activity={activity} presets={[]} sending={false} stale={false}
    writesEnabled boundedContinuousRgb onCancel={onCancel} {...callbacks} />);
  expect(screen.getByText(/up to two frames for no more than 3 seconds/i)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel temporary color' }));
  expect(onCancel).toHaveBeenCalledWith(keyboard.id);
});

test('uses the advertised RGB range, keeps preview passive, and excludes unqualified black', () => {
  const onApply = vi.fn(async () => {});
  render(<KeyboardControls keyboard={rangedKeyboard} activity={undefined} presets={[]} sending={false} stale={false} {...callbacks} onApply={onApply} />);
  const hex = screen.getByLabelText('HEX color');
  const apply = screen.getByRole('button', { name: 'Apply temporary color' });

  fireEvent.change(hex, { target: { value: '#FFFFFF' } });
  expect(screen.getByText('#FFFFFF is supported for temporary RGB.')).toBeVisible();
  expect(apply).toBeEnabled();
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith(keyboard.id, { red: 255, green: 255, blue: 255 });

  fireEvent.change(hex, { target: { value: '#000000' } });
  expect(apply).toBeDisabled();
  expect(screen.getByText(/black is unavailable/)).toBeVisible();
  expect(screen.queryByLabelText('Lighting effect')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Effect speed')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Brightness')).not.toBeInTheDocument();
});
