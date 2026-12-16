import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import type { DeviceAvailability, LightingState } from '../../src/shared/contracts.js';
import { BulbVisual } from '../../src/web/components/BulbVisual.js';

function visual(state: LightingState | null, availability: DeviceAvailability) {
  return render(<BulbVisual state={state} availability={availability} />);
}

test('uses confirmed RGB color and intensity for an online powered bulb', () => {
  visual({ power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 500 }, 'online');

  const bulb = screen.getByRole('img', { name: 'Confirmed light visual' });
  expect(bulb).toHaveAttribute('data-lighting', 'confirmed');
  expect(bulb).toHaveStyle({ '--bulb-color': 'rgb(255 0 0)', '--bulb-intensity': '0.5' });
});

test.each([
  ['powered off', { power: false, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 1000 } as LightingState, 'online'],
  ['offline', { power: true, mode: 'colour', color: { red: 255, green: 0, blue: 0 }, brightness: 1000 } as LightingState, 'offline'],
  ['unknown', null, 'unknown'],
] as const)('uses a neutral bulb visual when %s', (_name, state, availability) => {
  visual(state, availability);

  const bulb = screen.getByRole('img', { name: 'Neutral light visual' });
  expect(bulb).toHaveAttribute('data-lighting', 'neutral');
  expect(bulb).toHaveStyle({ '--bulb-color': '#303238', '--bulb-intensity': '0' });
});
