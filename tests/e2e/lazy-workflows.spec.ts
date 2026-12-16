import { expect, test } from '@playwright/test';
import { installSimulatedApi } from './simulated-api.js';

test('loads management code only when the management workflow opens', async ({ page }) => {
  await installSimulatedApi(page);
  const scripts: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('.js')) scripts.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'All Lights', level: 1 })).toBeVisible();
  const initialScripts = scripts.length;
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(scripts.length).toBeGreaterThan(initialScripts);
});

test('loads discovery code only when the discovery workflow opens', async ({ page }) => {
  await installSimulatedApi(page);
  const scripts: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('.js')) scripts.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'All Lights', level: 1 })).toBeVisible();
  const initialScripts = scripts.length;
  await page.getByRole('button', { name: 'Discover devices' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Discover devices' })).toBeVisible();
  expect(scripts.length).toBeGreaterThan(initialScripts);
});
