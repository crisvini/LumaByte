import { theme } from 'antd';
import type { ThemeConfig } from 'antd';

export const themeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: '#E4E4E7',
    colorBgBase: '#08090B',
    colorBgContainer: '#121316',
    colorText: '#FAFAFA',
    colorTextSecondary: '#A1A1AA',
    colorTextDisabled: '#71717A',
    colorBorder: '#303238',
    controlOutline: '#8E929E',
    colorSuccess: '#30D158',
    colorWarning: '#FFD60A',
    colorError: '#FF453A',
    colorInfo: '#64D2FF',
    fontFamily: 'Geist Variable, Geist, sans-serif',
    fontFamilyCode: 'Geist Mono Variable, Geist Mono, monospace',
    borderRadius: 12,
  },
} satisfies ThemeConfig;
