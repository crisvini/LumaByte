import { expect, test } from '@playwright/test';
import { installSimulatedApi } from './simulated-api.js';

test('renders the simulated local lighting workspace and selects targets without sending commands', async ({ page }, testInfo) => {
  const simulated = await installSimulatedApi(page);
  const externalRequests: string[] = [];
  const fontResponses: string[] = [];
  page.on('request', request => {
    const requestUrl = new URL(request.url());
    if (requestUrl.origin !== 'http://127.0.0.1:4173') externalRequests.push(request.url());
  });
  page.on('response', response => {
    if (response.url().endsWith('.woff2')) fontResponses.push(response.url());
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page).toHaveTitle('LumaByte · Local Lighting Control');
  await expect(page.getByRole('heading', { level: 1, name: 'All Lights' })).toBeVisible();
  await expect(page.getByText('Your lights. Your rules.')).toBeVisible();
  await expect(page.getByText('Server online')).toBeVisible();
  await expect(page.getByRole('article', { name: 'Studio lamp' })).toBeVisible();
  await expect(page.getByText('SIMULATED · LED light').first()).toBeVisible();
  await expect.poll(() => fontResponses.length).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();
  await expect(page.locator('.target-select')).toContainText('Studio lamp');
  expect(simulated.commands).toHaveLength(0);

  await page.getByRole('combobox', { name: 'Lighting target' }).click();
  await page.getByRole('option', { name: 'All Lights' }).click();
  await expect(page.getByRole('heading', { name: 'All Lights', level: 3 })).toBeVisible();
  await expect(page.getByText('Target ready', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { level: 1, name: 'All Lights' }).click();
  await expect(page.locator('.ant-select-dropdown')).toBeHidden();
  expect(simulated.commands).toHaveLength(0);

  await page.screenshot({ path: testInfo.outputPath('simulated-desktop-1440x900.png'), fullPage: true });
  expect(externalRequests).toEqual([]);

  await page.getByRole('button', { name: 'Select lights' }).click();
  await page.getByRole('checkbox', { name: 'Add Studio lamp to temporary selection' }).check();
  await page.getByRole('checkbox', { name: 'Add Window light to temporary selection' }).check();
  await page.getByRole('combobox', { name: 'Lighting target' }).click();
  await page.getByRole('option', { name: 'Temporary selection · 2' }).click();
  await expect(page.locator('.target-select')).toContainText('Temporary selection · 2');
  await expect(page.getByText('Target ready', { exact: true })).toBeVisible();
  expect(simulated.snapshot.groups).toHaveLength(1);
  expect(simulated.commands).toHaveLength(0);
});

test('sends collective commands through the API and labels HTTP 202 as requested', async ({ page }) => {
  const simulated = await installSimulatedApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();

  await page.getByRole('combobox', { name: 'Lighting target' }).click();
  await page.getByRole('option', { name: 'All Lights' }).click();
  await expect(page.getByRole('button', { name: 'Power on' })).toBeEnabled();
  expect(simulated.commands).toHaveLength(0);

  const commandResponse = page.waitForResponse(response => response.url().endsWith('/api/v1/commands') && response.status() === 202);
  await page.getByRole('button', { name: 'Power on' }).click();
  await commandResponse;
  await expect.poll(() => simulated.commands.length).toBe(1);
  await expect(page.getByText('Requested', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/waiting for device confirmation/i)).toBeVisible();
});

test('sends a temporary selection command without creating a group', async ({ page }) => {
  const simulated = await installSimulatedApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Select lights' }).click();
  await page.getByRole('checkbox', { name: 'Add Studio lamp to temporary selection' }).check();
  await page.getByRole('checkbox', { name: 'Add Window light to temporary selection' }).check();
  await page.getByRole('combobox', { name: 'Lighting target' }).click();
  await page.getByRole('option', { name: 'Temporary selection · 2' }).click();

  const response = page.waitForResponse(result => result.url().endsWith('/api/v1/commands') && result.status() === 202);
  await page.getByRole('button', { name: 'Power on' }).click();
  await response;

  expect(simulated.commands).toEqual([{ type: 'selection', deviceIds: ['simulated-device-studio', 'simulated-device-window'] }]);
  expect(simulated.snapshot.groups).toHaveLength(1);
});

test('manages simulated devices, groups, favorites, and saved lighting without lighting commands', async ({ page }) => {
  const simulated = await installSimulatedApi(page);
  await page.goto('/');

  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('tab', { name: /Groups/ }).click();
  await page.getByRole('button', { name: 'Create group' }).click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Simulated pair');
  await page.getByRole('combobox', { name: 'Add group member' }).click();
  await page.getByRole('option', { name: /Studio lamp.*Lamp.*online/ }).click();
  await page.getByRole('combobox', { name: 'Add group member' }).click();
  await page.getByRole('option', { name: /Window light.*Lamp.*online/ }).click();
  await page.getByRole('button', { name: 'Save group' }).click();
  await expect.poll(() => simulated.snapshot.groups.some(group => group.name === 'Simulated pair')).toBe(true);

  await page.getByRole('tab', { name: /Devices/ }).click();
  await page.getByRole('button', { name: 'Mark Studio lamp as favorite' }).click();
  await expect(page.getByRole('button', { name: 'Remove Studio lamp as favorite' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('tab', { name: /Saved lighting/ }).click();
  await page.getByRole('button', { name: 'New saved lighting' }).click();
  const presetDialog = page.getByRole('dialog', { name: 'Create saved lighting' });
  await presetDialog.getByRole('textbox', { name: /Saved lighting name/ }).fill('Simulated green');
  const favoriteRadio = presetDialog.getByRole('radio', { name: 'Lighting favorite' });
  await presetDialog.getByText('Lighting favorite', { exact: true }).click();
  await expect(favoriteRadio).toBeChecked();
  await presetDialog.getByRole('textbox', { name: /HEX color/ }).fill('#00FF00');
  await presetDialog.getByRole('spinbutton', { name: /Brightness percent/ }).fill('55');
  await presetDialog.getByRole('button', { name: 'Save lighting' }).click();
  await expect.poll(() => simulated.snapshot.presets.some(preset => preset.name === 'Simulated green')).toBe(true);
  expect(simulated.commands).toHaveLength(0);
});

test('registers a discovered simulated candidate without displaying its internal candidate id', async ({ page }) => {
  const simulated = await installSimulatedApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Discover devices' }).first().click();

  await page.getByRole('button', { name: 'Scan local network' }).click();
  await expect(page.getByRole('heading', { name: 'SIMULATED candidate' })).toBeVisible();
  await expect(page.getByText('bulb-2', { exact: true })).toHaveCount(0);
  await expect.poll(() => simulated.discoveries).toBe(1);
  await expect(page.getByText('simulated-candidate-record')).toHaveCount(0);
  await page.getByRole('button', { name: 'Register SIMULATED candidate' }).click();
  await page.getByRole('textbox', { name: 'Device name' }).fill('Added simulated light');
  await page.getByRole('button', { name: 'Register device' }).click();

  await expect.poll(() => simulated.registrations).toHaveLength(1);
  expect(simulated.registrations[0]).toEqual({ candidateId: 'simulated-candidate-record', name: 'Added simulated light' });
  expect(simulated.commands).toHaveLength(0);
});

test('shows partial outcomes when an offline simulated member shares a collective target', async ({ page }) => {
  const simulated = await installSimulatedApi(page, { secondOffline: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Groups' }).click();
  await page.getByRole('button', { name: 'Open controls for Reading corner' }).click();

  await expect(page.getByText(/Values below reflect 1 online member/)).toBeVisible();
  await page.getByRole('button', { name: 'Power on' }).click();
  await expect(page.getByText('Partial', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Studio lamp').locator('..').getByText('Confirmed')).toBeVisible();
  await expect(page.getByText('Window light').locator('..').getByText('Unavailable')).toBeVisible();
  expect(simulated.commands).toEqual([{ type: 'group', groupId: 'simulated-group-reading' }]);
});

test('keeps narrow and zoomed simulated layouts free of horizontal overflow', async ({ page }, testInfo) => {
  const simulated = await installSimulatedApi(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await expect(page.getByRole('article', { name: 'Studio lamp' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('simulated-tablet-1024x768.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('simulated-mobile-390x844.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await page.setViewportSize({ width: 512, height: 384 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Discover devices' }).first()).toBeVisible();
  expect(simulated.commands).toHaveLength(0);
});
