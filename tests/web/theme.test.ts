import { describe, expect, it } from 'vitest';
import { theme } from 'antd';
import { aeroTokens, themeConfig } from '../../src/web/theme.js';

describe('Light Liquid Glass theme tokens', () => {
  it('centralizes the crystal canvas, graphite text, and white glass material levels', () => {
    expect(aeroTokens.canvas).toBe('#EAF2FA');
    expect(aeroTokens.primaryText).toBe('#182536');
    expect(aeroTokens.secondaryText).toBe('#34465C');
    expect(aeroTokens.glassPrimary).toBe('rgba(255, 255, 255, 0.42)');
    expect(aeroTokens.glassElevated).toBe('rgba(255, 255, 255, 0.58)');
    expect(aeroTokens.glassInteractive).toBe('rgba(235, 245, 255, 0.38)');
    expect(aeroTokens.glassBorder).toBe('rgba(112, 153, 196, 0.22)');
    expect(aeroTokens.glassHighlight).toBe('rgba(255, 255, 255, 0.86)');
    expect(aeroTokens.glassReflection).toBe('rgba(255, 255, 255, 0.48)');
    expect(aeroTokens.glassBlur).toBe(24);
  });

  it('uses Ant Design light algorithm with an accessible focus token', () => {
    expect(themeConfig.algorithm).toBe(theme.defaultAlgorithm);
    expect(aeroTokens.focus).toBe('#426A92');
  });
});
