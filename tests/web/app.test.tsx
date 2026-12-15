import { ConfigProvider } from 'antd';
import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from '../../src/web/App.js';
import { themeConfig } from '../../src/web/theme.js';

test('renders the minimal LumaByte foundation page', () => {
  render(
    <ConfigProvider theme={themeConfig}>
      <App />
    </ConfigProvider>,
  );

  expect(screen.getByRole('heading', { level: 1, name: 'LumaByte' })).toBeVisible();
  expect(screen.getByText('Foundation ready')).toBeVisible();
});
