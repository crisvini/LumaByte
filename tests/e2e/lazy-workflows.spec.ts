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

test('loads lighting controls only after the user chooses a target', async ({ page }) => {
  await installSimulatedApi(page);
  const scripts: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('.js')) scripts.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'All Lights', level: 1 })).toBeVisible();
  const initialScripts = scripts.length;
  const target = page.getByRole('combobox', { name: 'Lighting target' });
  const targetPopup = page.locator('.control-target-popup');
  await expect(target).toHaveAttribute('aria-expanded', 'false');
  await target.click();
  await expect(target).toHaveAttribute('aria-expanded', 'true');
  await expect(targetPopup).toBeVisible();
  const popupStyle = await targetPopup.evaluate(element => getComputedStyle(element));
  expect(popupStyle.backgroundImage).not.toBe('none');
  expect(popupStyle.borderTopStyle).toBe('solid');
  expect(popupStyle.borderTopWidth).toBe('1px');
  expect(popupStyle.borderTopLeftRadius).toBe('14px');
  expect(popupStyle.backdropFilter).toContain('blur');
  await page.keyboard.press('Escape');
  await expect(target).toHaveAttribute('aria-expanded', 'false');
  await expect(targetPopup).toBeHidden();
  await target.click();
  await page.getByRole('option', { name: 'Studio lamp' }).click();
  await expect(targetPopup).toBeHidden();
  await expect(page.getByLabel('Choose color')).toBeVisible();
  expect(scripts.length).toBeGreaterThan(initialScripts);
  const selectedTarget = page.getByRole('combobox', { name: 'Lighting target' });
  await selectedTarget.click();
  await expect(targetPopup).toBeVisible();
  const selectedPopupStyle = await targetPopup.evaluate(element => getComputedStyle(element));
  expect(selectedPopupStyle.backgroundImage).toBe(popupStyle.backgroundImage);
  expect(selectedPopupStyle.borderTopStyle).toBe(popupStyle.borderTopStyle);
  expect(selectedPopupStyle.borderTopWidth).toBe(popupStyle.borderTopWidth);
  expect(selectedPopupStyle.borderTopLeftRadius).toBe(popupStyle.borderTopLeftRadius);
  expect(selectedPopupStyle.backdropFilter).toBe(popupStyle.backdropFilter);
  await page.keyboard.press('Escape');
  const chooser = page.getByLabel('Choose color');
  await chooser.focus();
  await expect(chooser).toBeFocused();
  await expect(chooser).toHaveAttribute('type', 'color');
  await expect(page.locator('.native-color-trigger')).toHaveCSS('min-height', '44px');
  await expect(page.locator('.native-color-trigger')).toHaveCSS('outline-width', '2px');
  await expect(page.locator('.native-color-trigger')).toHaveCSS('outline-style', 'solid');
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

test('disables color selection when the target disconnects and restores it on reconnect', async ({ page }) => {
  const simulated = await installSimulatedApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();
  await expect(page.getByLabel('Choose color')).toBeEnabled();
  const original = simulated.snapshot.devices[0]!;
  simulated.snapshot = { ...simulated.snapshot, revision: simulated.snapshot.revision + 1, devices: [{ ...original, availability: 'offline' }, ...simulated.snapshot.devices.slice(1)] };
  await expect(page.getByRole('button', { name: 'Color mode' })).toBeDisabled();
  await expect(page.getByLabel('Choose color')).toBeDisabled();
  simulated.snapshot = { ...simulated.snapshot, revision: simulated.snapshot.revision + 1, devices: [original, ...simulated.snapshot.devices.slice(1)] };
  await expect(page.getByRole('button', { name: 'Color mode' })).toBeEnabled();
  await expect(page.getByLabel('Choose color')).toBeEnabled();
});
