import { theme } from 'antd';
import type { ThemeConfig } from 'antd';

export const aeroTokens = {
  obsidian: '#08090B',
  carbon: '#121316',
  smokedGlass: '#202226',
  elevatedSurface: '#292B30',
  graphite: '#303238',
  crystal: '#E4E4E7',
  primaryText: '#FAFAFA',
  secondaryText: '#A1A1AA',
  success: '#30D158',
  warning: '#FFD60A',
  error: '#FF453A',
  information: '#64D2FF',
  focus: '#8E929E',
} as const;

export const themeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: aeroTokens.crystal,
    colorBgBase: aeroTokens.obsidian,
    colorBgContainer: aeroTokens.carbon,
    colorBgElevated: aeroTokens.smokedGlass,
    colorText: aeroTokens.primaryText,
    colorTextSecondary: aeroTokens.secondaryText,
    colorTextDescription: aeroTokens.secondaryText,
    colorTextDisabled: aeroTokens.secondaryText,
    colorBorder: aeroTokens.graphite,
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
    Button: { controlHeight: 44, borderRadius: 14, primaryColor: aeroTokens.carbon },
    Card: { colorBgContainer: aeroTokens.smokedGlass, borderRadiusLG: 22 },
    Input: { controlHeight: 44, colorBgContainer: aeroTokens.carbon },
    Select: { controlHeight: 44, colorBgContainer: aeroTokens.carbon },
  },
} satisfies ThemeConfig;
