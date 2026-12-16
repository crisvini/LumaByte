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

test('opens the color picker on first use and loads its code on demand', async ({ page }) => {
  await installSimulatedApi(page);
  const scripts: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('.js')) scripts.push(request.url());
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();
  const initialScripts = scripts.length;
  const trigger = page.getByRole('button', { name: 'Choose RGB color' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ant-color-picker-panel')).toBeVisible();
  expect(scripts.length).toBeGreaterThan(initialScripts);
  await page.keyboard.press('Escape');
  await expect(page.locator('.ant-color-picker-panel')).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('keeps the discovery label inside its mobile button', async ({ page }) => {
  await installSimulatedApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Discover devices' }).first();
  await expect(button).toBeVisible();
  const overflow = await button.evaluate(element => {
    const text = Array.from(element.querySelectorAll('span')).find(span => span.textContent?.trim() === 'Discover devices');
    if (!text) throw new Error('Discovery label element is missing');
    return text.getBoundingClientRect().right > element.getBoundingClientRect().right - 4;
  });
  expect(overflow).toBe(false);
});

test('keeps the workspace usable when a management chunk fails to load', async ({ page }) => {
  await installSimulatedApi(page);
  await page.route('**/assets/ManagementDialogs-*.js', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'could not be loaded' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'All Lights', level: 1 })).toBeVisible();
});

test('does not reopen the color picker after the target reconnects', async ({ page }) => {
  const simulated = await installSimulatedApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();
  await page.getByRole('button', { name: 'Choose RGB color' }).click();
  await expect(page.locator('.ant-color-picker-panel')).toBeVisible();
  const original = simulated.snapshot.devices[0]!;
  simulated.snapshot = { ...simulated.snapshot, revision: simulated.snapshot.revision + 1, devices: [{ ...original, availability: 'offline' }, ...simulated.snapshot.devices.slice(1)] };
  await expect(page.getByRole('button', { name: 'Color mode' })).toBeDisabled();
  await expect(page.locator('.ant-color-picker-panel')).toBeHidden();
  simulated.snapshot = { ...simulated.snapshot, revision: simulated.snapshot.revision + 1, devices: [original, ...simulated.snapshot.devices.slice(1)] };
  await expect(page.getByRole('button', { name: 'Color mode' })).toBeEnabled();
  await expect(page.locator('.ant-color-picker-panel')).toBeHidden();
});
