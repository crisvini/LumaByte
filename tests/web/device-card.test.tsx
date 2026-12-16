import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import type { Device, LightingState } from '../../src/shared/contracts.js';
import { DeviceCard } from '../../src/web/components/DeviceCard.js';

const capabilities: Device['capabilities'] = {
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

function renderCard(availability: Device['availability'], state: LightingState | null) {
  const device: Device = {
    id: 'device-a',
    name: 'Studio lamp',
    model: 'SIMULATED light',
    availability,
    capabilities,
    state,
  };

  render(
    <DeviceCard
      device={device}
      favorite={false}
      pending={availability === 'online'}
      preview={availability === 'online'}
      onOpenControls={() => undefined}
      onToggleFavorite={() => undefined}
    />,
  );
  return screen.getByRole('article', { name: 'Studio lamp' });
}

test('sets the lamp-card ambient color from its confirmed normalized state', () => {
  const card = renderCard('online', {
    power: true,
    mode: 'colour',
    color: { red: 91, green: 157, blue: 225 },
    brightness: 680,
  });

  expect(card).toHaveStyle({ '--lamp-ambient': 'rgb(91 157 225)' });
  expect(card).toHaveClass('is-pending', 'is-preview');
});

test.each([
  ['powered off', 'online', { power: false, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 1000 } as LightingState],
  ['offline', 'offline', { power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 1000 } as LightingState],
  ['unknown', 'unknown', null],
] as const)('does not create an active color halo when the light is %s', (_name, availability, state) => {
  const card = renderCard(availability, state);

  expect(card).toHaveStyle({ '--lamp-ambient': 'transparent' });
  if (availability === 'offline') expect(card).toHaveClass('is-offline');
});
