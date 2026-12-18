import { ConfigProvider } from 'antd';
import { render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { Device, Group, PeripheralRegistration } from '../../src/shared/contracts.js';
import { GroupGrid } from '../../src/web/components/GroupGrid.js';
import { themeConfig } from '../../src/web/theme.js';

const lampId = '1d824d6e-1f9d-42f1-8c56-397ef78f0101';
const keyboardId = 'ab5cf648-5f43-4b26-9a4a-684e073f8c01';
const lamp: Device = {
  id: lampId, name: 'Desk lamp', model: 'LED BULB W5K', availability: 'offline', state: null,
  capabilities: {
    power: true, modes: ['white', 'colour'],
    white: { brightness: { minimum: 10, maximum: 1000, step: 1 }, temperature: { minimum: 0, maximum: 1000, step: 1, unit: 'relative' } },
    color: { brightness: { minimum: 0, maximum: 1000, step: 1 }, red: { minimum: 0, maximum: 255, step: 1 }, green: { minimum: 0, maximum: 255, step: 1 }, blue: { minimum: 0, maximum: 255, step: 1 } },
  },
};
const keyboard: PeripheralRegistration = {
  id: keyboardId, name: 'Studio keyboard', model: 'Mancer Ghoul MK2', availability: 'online', connectionState: 'connected',
  capabilities: { rgb: { supportedColors: [{ red: 254, green: 0, blue: 0 }], temporary: true }, effects: false,
    brightness: false, speed: false, direction: false, lightingPower: false },
};
const group: Group = {
  id: 'd4724b24-74c6-4c29-a49d-f343e3bd8bf0', name: 'Studio',
  members: [{ type: 'keyboard', id: keyboardId }, { type: 'lamp', id: lampId }], deviceIds: [lampId],
};

test('shows ordered lamp and keyboard members with individual types and connection states', () => {
  render(<ConfigProvider theme={themeConfig}><GroupGrid groups={[group]} devices={[lamp]} keyboards={[keyboard]} onOpenControls={vi.fn()} /></ConfigProvider>);

  const card = screen.getByRole('article', { name: 'Studio' });
  expect(within(card).getByText('2 members')).toBeInTheDocument();
  expect(within(card).getByRole('listitem', { name: 'Studio keyboard, keyboard, connected' })).toBeInTheDocument();
  expect(within(card).getByRole('listitem', { name: 'Desk lamp, lamp, offline' })).toBeInTheDocument();
});
