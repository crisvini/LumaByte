import type { KeyboardEffectConfiguration } from '../../shared/contracts.js';
import { renderRainbowColumn } from '../../shared/keyboard-lighting.js';
import type { GhoulMk2Rgb } from './ghoul-mk2-protocol.js';

// Revision 0103, manufacturer startup capture. The 119 active slots have
// 23 distinct blue intensity traces over 1,006 frames. Pairs with rounded
// RMS difference 34 form one path. These are phase positions, not key IDs.
// -1 marks the nine inactive slots in the independent WholeRed mask.
export const positions = [
   2,  1,  1,  1,  1,  1, 19,  0,
   3,  2,  2,  2,  2,  2, 20,  0,
   4,  3,  3,  3,  3,  4, 21,  0,
   5,  4,  4,  4,  4, 16, 22,  0,
   6,  5,  5,  5,  5, 16, 19,  0,
   8,  6,  6,  6,  6,  7, 20, -1,
   9,  7,  7,  7,  7, 15, 21, -1,
  10,  8,  8,  8,  8, 17, 19, -1,
  11,  9,  9,  9,  9, 18, 20, -1,
  12, 10, 10, 10, 10, 10, 21, -1,
  13, 11, 11, 11, 11, 12, 22, -1,
  14, 12, 12, 12, 12, 13, 20, -1,
  15, 13, 13, 13, 13, 15, 21, -1,
  16, 14, 14, 14, 15, 16, 19, -1,
  17, 16, 16, 18, 17, 17, 21, 15,
  18, 17, 17, 18, 19, 18, 22, 15,
] as const;

export class GhoulMk2RainbowFrame {
  readonly columns: readonly GhoulMk2Rgb[];

  constructor(settings: KeyboardEffectConfiguration, elapsedMs: number) {
    this.columns = Array.from({ length: 23 }, (_, position) => {
      const { red, green, blue } = renderRainbowColumn(settings, elapsedMs, position - 1);
      return { r: red, g: green, b: blue };
    });
  }

  colorAt(slot: number): GhoulMk2Rgb {
    return this.columns[positions[slot]!]!;
  }
}
