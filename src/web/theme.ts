import { theme } from 'antd';
import type { ThemeConfig } from 'antd';

export const aeroTokens = {
  canvas: '#EAF2FA',
  carbon: '#DFEAF5',
  smokedGlass: '#F5F9FF',
  elevatedSurface: '#FFFFFF',
  graphite: '#C5D5E7',
  crystal: '#70B9F0',
  primaryText: '#182536',
  secondaryText: '#34465C',
  success: '#19734A',
  warning: '#805A10',
  error: '#B42318',
  information: '#286A8A',
  focus: '#426A92',
  glassPrimary: 'rgba(255, 255, 255, 0.42)',
  glassElevated: 'rgba(255, 255, 255, 0.58)',
  glassInteractive: 'rgba(235, 245, 255, 0.38)',
  glassBorder: 'rgba(112, 153, 196, 0.22)',
  glassHighlight: 'rgba(255, 255, 255, 0.86)',
  glassReflection: 'rgba(255, 255, 255, 0.48)',
  glassBlur: 24,
} as const;

export const themeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    colorPrimary: aeroTokens.crystal,
    colorBgBase: aeroTokens.canvas,
    colorBgContainer: aeroTokens.glassPrimary,
    colorBgElevated: aeroTokens.glassElevated,
    colorText: aeroTokens.primaryText,
    colorTextSecondary: aeroTokens.secondaryText,
    colorTextDisabled: '#738196',
    colorBorder: aeroTokens.glassBorder,
    controlOutline: aeroTokens.focus,
    colorSuccess: aeroTokens.success,
    colorWarning: aeroTokens.warning,
    colorError: aeroTokens.error,
    colorInfo: aeroTokens.information,
    fontFamily: 'Geist Variable, Geist, sans-serif',
    fontFamilyCode: 'Geist Mono Variable, Geist Mono, monospace',
    borderRadius: 16,
    controlHeight: 44,
  },
  components: {
    Button: { controlHeight: 44, borderRadius: 14, defaultBg: aeroTokens.glassInteractive, defaultBorderColor: aeroTokens.glassBorder },
    Card: { colorBgContainer: aeroTokens.glassElevated, borderRadiusLG: 22 },
    Input: { controlHeight: 44, colorBgContainer: aeroTokens.glassInteractive },
    Select: { controlHeight: 44, colorBgContainer: aeroTokens.glassInteractive },
  },
} satisfies ThemeConfig;
