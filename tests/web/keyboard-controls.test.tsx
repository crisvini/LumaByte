import { act, fireEvent, render, screen } from '@testing-library/react';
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
const softwareKeyboard: PeripheralRegistration = {
  ...rangedKeyboard,
  capabilities: { ...rangedKeyboard.capabilities, softwareEffects: ['rainbow', 'corrugated', 'normal', 'breathing', 'pulse', 'color-cycle', 'sequence', 'shimmer', 'fire', 'sparkle'], softwareBrightness: true, softwareSpeed: true },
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
  lightingPresets: [],
  onApplyLighting: vi.fn(async () => {}),
  onSaveLightingPreset: vi.fn(async () => {}),
  onRenameLightingPreset: vi.fn(async () => {}),
  onDeleteLightingPreset: vi.fn(async () => {}),
};

test('keeps diagnostics in activity data and out of the controls', () => {
  const activity = keyboardActivity([operation('acknowledged')]).get(keyboard.id);
  render(<KeyboardControls keyboard={keyboard} activity={activity} presets={[]} sending={false} stale={false} {...callbacks} />);
  expect(activity?.result.status).toBe('acknowledged');
  expect(screen.queryByText('Last command')).not.toBeInTheDocument();
  expect(screen.queryByText('Current color unknown')).not.toBeInTheDocument();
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

test('starts only on interaction, reverses Rainbow and switches back to static', async () => {
  const send = vi.fn(async () => {});
  render(<KeyboardControls keyboard={softwareKeyboard} activity={undefined} presets={[]} sending={false} stale={false}
    sustainedRgb {...callbacks} onApplyLighting={send} />);
  expect(send).not.toHaveBeenCalled();
  expect(screen.queryByText('Apply color')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Effects'));
  expect(screen.getByRole('combobox', { name: 'Lighting effect' })).toBeInTheDocument();
  expect(screen.queryByText('Stop lighting')).not.toBeInTheDocument();
  expect(screen.queryByText('Fire')).not.toBeInTheDocument();
  expect(screen.getAllByRole('slider')[1]).toHaveAttribute('aria-valuemin', '0.25');
  expect(screen.getAllByRole('slider')[1]).toHaveAttribute('aria-valuemax', '5');
  await act(async () => fireEvent.click(screen.getByText('Right to left')));
  expect(send).toHaveBeenLastCalledWith(keyboard.id, expect.objectContaining({ effect: expect.objectContaining({ direction: 'reverse' }) }));
  await act(async () => fireEvent.click(screen.getByText('Static')));
  expect(send).toHaveBeenLastCalledWith(keyboard.id, expect.objectContaining({ mode: 'static' }));
});

test('restores Normal without a speed slider or passive writes', () => {
  const effect = { effect: 'normal' as const, colors: [color], brightnessPercent: 65, speed: 5 };
  const send = vi.fn(async () => {});
  render(<KeyboardControls keyboard={softwareKeyboard} activity={undefined} presets={[]} sending={false} stale={false}
    lightingSelection={{ keyboardId: keyboard.id, configuration: { mode: 'effect', effect } }}
    sustainedRgb {...callbacks} onApplyLighting={send} />);
  expect(screen.getAllByRole('slider')).toHaveLength(1);
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '65');
  expect(screen.queryByText('Left to right')).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

test('coalesces pending settings and drops them on disconnect', async () => {
  vi.useFakeTimers();
  try {
    const send = vi.fn(async () => {});
    const props = { ...callbacks, keyboard: softwareKeyboard, activity: undefined, presets: [], sending: false,
      stale: false, sustainedRgb: true, onApplyLighting: send };
    const view = render(<KeyboardControls {...props} />);
    await act(async () => fireEvent.click(screen.getByText('Effects')));
    for (let i = 0; i < 3; i++) fireEvent.keyDown(screen.getAllByRole('slider')[1]!, { key: 'ArrowRight', keyCode: 39 });
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(send).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getAllByRole('slider')[1]!, { key: 'ArrowRight', keyCode: 39 });
    view.rerender(<KeyboardControls {...props} stale />);
    view.rerender(<KeyboardControls {...props} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(send).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});
