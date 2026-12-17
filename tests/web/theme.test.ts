import { describe, expect, it } from 'vitest';
import { theme } from 'antd';
import { aeroTokens, themeConfig } from '../../src/web/theme.js';

describe('Dark Liquid Glass theme tokens', () => {
  it('restores the approved Obsidian, Carbon, Smoked Glass, Graphite, and Crystal palette', () => {
    expect(aeroTokens).toMatchObject({
      obsidian: '#08090B', carbon: '#121316', smokedGlass: '#202226', elevatedSurface: '#292B30',
      graphite: '#303238', crystal: '#E4E4E7', primaryText: '#FAFAFA', secondaryText: '#A1A1AA',
      success: '#30D158', warning: '#FFD60A', error: '#FF453A', information: '#64D2FF', focus: '#8E929E',
    });
  });

  it('uses only the dark algorithm with the shared focus and surface tokens', () => {
    expect(themeConfig.algorithm).toBe(theme.darkAlgorithm);
    expect(themeConfig.token.controlOutline).toBe(aeroTokens.focus);
    expect(themeConfig.token.colorBgElevated).toBe(aeroTokens.smokedGlass);
  });
});
