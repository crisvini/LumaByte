import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { PeripheralSubsystemStatus } from '../../src/shared/contracts.js';
import { PeripheralGrid } from '../../src/web/components/PeripheralGrid.js';

const callbacks = {
  selectedId: null,
  activity: new Map(),
  onOpenControls: vi.fn(),
  onRegister: vi.fn(async () => undefined),
  onRename: vi.fn(async () => undefined),
  onRemove: vi.fn(async () => undefined),
};

test.each([
  [{ state: 'disabled', writesEnabled: false, boundedContinuousRgb: false, message: 'Keyboard support is disabled.' }, 'Keyboard support is disabled.'],
  [{ state: 'discovery-in-progress', writesEnabled: false, boundedContinuousRgb: false, message: 'Searching for compatible USB keyboards.' }, 'Searching for compatible USB keyboards.'],
  [{ state: 'no-compatible-keyboard', writesEnabled: false, boundedContinuousRgb: false, message: 'No compatible keyboard is connected.' }, 'No compatible keyboard is connected.'],
  [{ state: 'hid-access-unavailable', writesEnabled: false, boundedContinuousRgb: false, message: 'Windows could not open the keyboard lighting interface.' }, 'Windows could not open the keyboard lighting interface.'],
  [{ state: 'hardware-communication-failure', writesEnabled: false, boundedContinuousRgb: false, message: 'Keyboard communication failed.' }, 'Keyboard communication failed.'],
] as const)('explains the %s subsystem state instead of showing unexplained empty lists', (peripheralSubsystem, message) => {
  render(<PeripheralGrid loading={false} ready status={peripheralSubsystem as PeripheralSubsystemStatus}
    blocked={undefined} keyboards={[]} candidates={[]} {...callbacks} />);
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(screen.getByRole('heading', { name: 'Registered keyboards' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Discovered keyboards' })).toBeVisible();
});
