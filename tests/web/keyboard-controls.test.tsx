import { act, fireEvent, render, screen, within } from '@testing-library/react';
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
  capabilities: { ...rangedKeyboard.capabilities, softwareEffects: ['rainbow', 'breathing', 'pulse', 'color-cycle', 'sequence', 'shimmer', 'fire', 'sparkle'], softwareBrightness: true, softwareSpeed: true },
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

test('keeps previews passive and coalesces explicit effect selections', async () => {
  vi.useFakeTimers();
  const onApplyLighting = vi.fn(async () => {});
  render(<KeyboardControls keyboard={softwareKeyboard} activity={undefined} presets={[]} sending={false} stale={false}
    writesEnabled sustainedRgb {...callbacks} onApplyLighting={onApplyLighting} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Effects' }));
  expect(screen.getByRole('img', { name: /passive whole-board color preview; no device command sent/i })).toBeVisible();
  expect(screen.getByText(/Custom effects change the whole board/)).toBeVisible();
  expect(onApplyLighting).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Pulse' }));
  fireEvent.click(screen.getByRole('button', { name: 'Shimmer' }));
  expect(onApplyLighting).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(onApplyLighting).toHaveBeenCalledWith(keyboard.id, {
    mode: 'effect', effect: { effect: 'shimmer', colors: [color], brightnessPercent: 100, speed: 5 },
  });
  expect(onApplyLighting).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

test.each(['Fire', 'Sparkle'] as const)('selects and applies %s with a single chosen color', async label => {
  vi.useFakeTimers();
  const onApplyLighting = vi.fn(async () => {});
  render(<KeyboardControls keyboard={softwareKeyboard} presets={[]} sending={false} stale={false}
    writesEnabled sustainedRgb {...callbacks} onApplyLighting={onApplyLighting} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Effects' }));
  fireEvent.click(screen.getByRole('button', { name: label }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(onApplyLighting).toHaveBeenCalledWith(keyboard.id, {
    mode: 'effect', effect: { effect: label.toLowerCase(), colors: [color], brightnessPercent: 100, speed: 5 },
  });
  vi.useRealTimers();
});

test('sends only the latest queued effect after an in-flight request settles', async () => {
  vi.useFakeTimers();
  let finishFirst: (() => void) | undefined;
  const onApplyLighting = vi.fn()
    .mockImplementationOnce(() => new Promise<void>(resolve => { finishFirst = resolve; }))
    .mockResolvedValue(undefined);
  render(<KeyboardControls keyboard={softwareKeyboard} activity={undefined} presets={[]} sending={false} stale={false}
    writesEnabled sustainedRgb {...callbacks} onApplyLighting={onApplyLighting} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Effects' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pulse' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  fireEvent.click(screen.getByRole('button', { name: 'Breathing' }));
  fireEvent.click(screen.getByRole('button', { name: 'Shimmer' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(onApplyLighting).toHaveBeenCalledTimes(1);
  await act(async () => { finishFirst?.(); });
  expect(onApplyLighting).toHaveBeenCalledTimes(2);
  expect(onApplyLighting.mock.calls[1]?.[1].effect.effect).toBe('shimmer');
  vi.useRealTimers();
});

test('stopping cancels an effect change still waiting for debounce', async () => {
  vi.useFakeTimers();
  const onApplyLighting = vi.fn(async () => {});
  const onCancel = vi.fn(async () => {});
  const configuration = { mode: 'effect' as const, effect: { effect: 'rainbow' as const, colors: [color], brightnessPercent: 100, speed: 5 } };
  render(<KeyboardControls keyboard={softwareKeyboard} lightingSelection={{ keyboardId: keyboard.id, configuration }}
    activeSession={{ keyboardId: keyboard.id, operationId: 'active-effect', configuration, status: 'active',
      startedAt: '2026-12-18T12:00:00.000Z', currentColor: color, framesAcknowledged: 3, reportsAcknowledged: 21 }}
    activity={undefined} presets={[]} sending={false} stale={false} writesEnabled sustainedRgb {...callbacks}
    onApplyLighting={onApplyLighting} onCancel={onCancel} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pulse' }));
  fireEvent.click(screen.getByRole('button', { name: 'Stop lighting' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(onApplyLighting).not.toHaveBeenCalled();
  expect(onCancel).toHaveBeenCalledWith(keyboard.id);
  vi.useRealTimers();
});

test('shows persisted effect settings without treating them as a hardware observation', () => {
  const configuration = { mode: 'effect' as const, effect: { effect: 'breathing' as const, colors: [color], brightnessPercent: 60, speed: 3 } };
  render(<KeyboardControls keyboard={softwareKeyboard} lightingSelection={{ keyboardId: keyboard.id, configuration }}
    activity={undefined} presets={[]} sending={false} stale={false} writesEnabled sustainedRgb {...callbacks} />);
  expect(screen.getByText('LumaByte software effects')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Breathing' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText(/Saved configuration is available/)).toBeVisible();
  expect(screen.getByText('Current color unknown')).toBeVisible();
  expect(callbacks.onApplyLighting).not.toHaveBeenCalled();
});

test('does not apply an effect while a custom color field is invalid', async () => {
  vi.useFakeTimers();
  const onApplyLighting = vi.fn(async () => {});
  const lightingSelection = { keyboardId: keyboard.id, configuration: {
    mode: 'effect' as const, effect: { effect: 'breathing' as const, colors: [color], brightnessPercent: 100, speed: 5 },
  } };
  render(<KeyboardControls keyboard={softwareKeyboard} lightingSelection={lightingSelection} activity={undefined} presets={[]} sending={false} stale={false}
    writesEnabled sustainedRgb {...callbacks} onApplyLighting={onApplyLighting} />);
  fireEvent.change(screen.getByLabelText('Effect color HEX'), { target: { value: '#12' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(onApplyLighting).not.toHaveBeenCalled();
  vi.useRealTimers();
});

test('can stop a running software effect from the Effects view', () => {
  const onCancel = vi.fn(async () => {});
  const configuration = { mode: 'effect' as const, effect: { effect: 'rainbow' as const, colors: [color], brightnessPercent: 100, speed: 5 } };
  render(<KeyboardControls keyboard={softwareKeyboard} lightingSelection={{ keyboardId: keyboard.id, configuration }}
    activeSession={{ keyboardId: keyboard.id, operationId: 'active-effect', configuration, status: 'active',
      startedAt: '2026-12-18T12:00:00.000Z', currentColor: color, framesAcknowledged: 3, reportsAcknowledged: 21 }}
    activity={undefined} presets={[]} sending={false} stale={false} writesEnabled sustainedRgb {...callbacks} onCancel={onCancel} />);
  fireEvent.click(screen.getByRole('button', { name: 'Stop lighting' }));
  expect(onCancel).toHaveBeenCalledWith(keyboard.id);
});
