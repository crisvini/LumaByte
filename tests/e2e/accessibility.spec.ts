import { expect, test } from '@playwright/test';
import { installSimulatedApi } from './simulated-api.js';

test('drawers and dialogs keep keyboard focus and report form errors', async ({ page }) => {
  await installSimulatedApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const manageButton = page.getByRole('button', { name: 'Manage', exact: true });
  await manageButton.click();
  const drawer = page.getByRole('dialog', { name: 'Manage lights' });
  await expect(drawer).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.closest('.ant-drawer-open') !== null)).toBe(true);
  await page.keyboard.press('Tab');
  const closeButton = drawer.getByRole('button', { name: 'Close' });
  await expect(closeButton).toBeFocused();
  await expect(closeButton).toHaveCSS('outline-width', '3px');
  await expect(closeButton).toHaveCSS('outline-style', 'solid');
  for (let tab = 0; tab < 8; tab += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('.ant-drawer-open') !== null)).toBe(true);
  }
  await page.keyboard.press('Tab');
  await expect(closeButton).toBeFocused();

  await page.getByRole('tab', { name: /Groups/ }).click();
  await page.getByRole('button', { name: 'Create group' }).click();
  const editor = page.getByRole('dialog', { name: 'Create group' });
  await expect(editor).toBeVisible();
  await expect(editor.getByLabel('Group name')).toBeFocused();
  const submit = editor.getByRole('button', { name: 'Save group' });
  await submit.focus();
  await page.keyboard.press('Tab');
  await expect(editor.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(editor.getByLabel('Group name')).toBeFocused();
  await editor.getByLabel('Group name').fill('Empty group');
  await submit.click();
  await expect(editor.getByText('Choose at least one lamp or keyboard for this group.')).toBeVisible();
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await expect(editor).not.toBeVisible();

  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();
  await expect(manageButton).toBeFocused();
});

test('responsive control panels use unique IDs and accessible touch targets', async ({ page }) => {
  await installSimulatedApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();
  await expect(page.getByLabel('Choose color')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Controls', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Lighting controls' })).toBeVisible();
  const duplicateIds = await page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll('[id]'), element => element.id);
    return ids.filter((id, index) => ids.indexOf(id) !== index);
  });
  expect(duplicateIds).toEqual([]);

  const favoriteButton = page.getByRole('button', { name: 'Add Studio lamp to favorites' });
  await expect(favoriteButton).toHaveCSS('width', '44px');
  await expect(favoriteButton).toHaveCSS('height', '44px');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  const reducedTransition = await page.locator('.device-card').first().evaluate(element => Number.parseFloat(getComputedStyle(element).transitionDuration));
  expect(reducedTransition).toBeLessThanOrEqual(0.001);
});
