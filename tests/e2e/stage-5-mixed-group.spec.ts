import { expect, test } from '@playwright/test';
import { installSimulatedApi } from './simulated-api.js';

test('creates and controls a simulated mixed group responsively with independent RGB outcomes', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const simulated = await installSimulatedApi(page, { mixedGroup: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('tab', { name: /Groups/ }).click();
  await page.getByRole('button', { name: 'Create group' }).click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('SIMULATED Mixed setup');
  await page.getByRole('combobox', { name: 'Add group member' }).click();
  await page.getByRole('option', { name: /Studio lamp.*Lamp.*online/ }).click();
  await page.getByRole('combobox', { name: 'Add group member' }).click();
  await page.getByRole('option', { name: /SIMULATED Studio keyboard.*Keyboard.*online/ }).click();
  await page.getByRole('button', { name: 'Move SIMULATED Studio keyboard up' }).click();
  await expect(page.getByRole('list', { name: 'Ordered group members' }).locator('[role="listitem"]').first())
    .toHaveAccessibleName('SIMULATED Studio keyboard, keyboard, connected');
  await page.getByRole('button', { name: 'Save group' }).click();
  await expect.poll(() => simulated.snapshot.groups.find(group => group.name === 'SIMULATED Mixed setup')?.members).toEqual([
    { type: 'keyboard', id: 'simulated-keyboard-ghoul' },
    { type: 'lamp', id: 'simulated-device-studio' },
  ]);

  for (const [viewportIndex, viewport] of [
    { width: 1440, height: 900, name: 'desktop' },
    { width: 1024, height: 768, name: 'tablet' },
    { width: 390, height: 844, name: 'mobile' },
  ].entries()) {
    await page.keyboard.press('Escape');
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.getByRole('button', { name: 'Groups' }).click();
    const groupCard = page.getByRole('article', { name: 'SIMULATED Mixed setup' });
    await expect(groupCard.getByRole('listitem', { name: /SIMULATED Studio keyboard, keyboard, connected/ })).toBeVisible();
    await expect(groupCard.getByRole('listitem', { name: /Studio lamp, lamp, online/ })).toBeVisible();
    await groupCard.getByRole('button', { name: 'Open controls for SIMULATED Mixed setup' }).click();

    await expect(page.getByRole('heading', { level: 2, name: 'SIMULATED Mixed setup' })).toBeVisible();
    const temporaryNotice = page.getByRole('alert').first();
    await expect(temporaryNotice).toContainText('Temporary whole-board RGB is sent');
    await expect(temporaryNotice).toContainText('A qualified request uses at most two frames within 3,000 ms');
    await expect(temporaryNotice).toContainText('indefinite RGB is not supported');
    await expect(page.locator('.mixed-rgb-state-value:visible')).toHaveText('Unknown');
    await expect(page.locator('.mixed-rgb-state:visible')).toContainText(/protocol acknowledgements do not establish a keyboard.s visible color/i);

    await page.getByRole('combobox', { name: 'RGB preset' }).click();
    await page.getByRole('option', { name: /SIMULATED qualified red/ }).click();
    const presetResponse = page.waitForResponse(response => response.url().endsWith('/api/v1/commands') && response.status() === 202);
    await page.getByRole('button', { name: 'Apply RGB preset' }).click();
    await presetResponse;
    const results = page.getByRole('list', { name: 'Individual operation results' }).first();
    await expect(results.getByRole('listitem', { name: /SIMULATED Studio keyboard, keyboard, acknowledged/ })).toBeVisible();
    await expect(results.getByText('Protocol acknowledgements: 7.')).toBeVisible();
    await expect(results.getByText(/Protocol acknowledged; current keyboard color remains unobserved/)).toBeVisible();
    await expect(results.getByRole('listitem', { name: /Studio lamp, lamp, confirmed/ })).toBeVisible();

    await page.getByRole('textbox', { name: 'Shared HEX color' }).fill('#00FF00');
    const unsupportedResponse = page.waitForResponse(response => response.url().endsWith('/api/v1/commands') && response.status() === 202);
    await page.getByRole('button', { name: 'Apply shared color' }).click();
    await unsupportedResponse;
    await expect(results.getByRole('listitem', { name: /SIMULATED Studio keyboard, keyboard, unsupported/ })).toBeVisible();
    await expect(results.getByText(/does not support the requested RGB value/i)).toBeVisible();
    await expect(results.getByRole('listitem', { name: /Studio lamp, lamp, confirmed/ })).toBeVisible();

    expect(simulated.actions.every(action => action.type === 'color' || action.type === 'rgb-preset')).toBe(true);
    expect(simulated.commands).toHaveLength((viewportIndex + 1) * 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`stage-5-mixed-${viewport.name}.png`), fullPage: true });
  }
});
