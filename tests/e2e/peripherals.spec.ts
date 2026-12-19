import { expect, test, type Page, type Route } from '@playwright/test';
import type { MixedCommandResult, MixedMemberStatus, PeripheralDiscoveryCandidate, PeripheralRegistration, RgbColor, RgbPreset } from '../../src/shared/contracts.js';
import type { StateResponse } from '../../src/web/api.js';
import { installSimulatedApi } from './simulated-api.js';

const qualifiedRed = { red: 254, green: 0, blue: 0 };
const model = 'Mancer Ghoul MK2';
const capabilities = { rgb: { temporary: true, supportedColors: [], supportedRange: { minimum: 0, maximum: 255, blackSupported: false } }, effects: false, brightness: false, speed: false,
  direction: false, lightingPower: false } as const;
const candidate = { id: 'fixture-opaque-candidate', model, capabilities } satisfies PeripheralDiscoveryCandidate;
const keyboard = {
  id: 'fixture-keyboard', name: 'Studio keyboard', model, capabilities, availability: 'online', connectionState: 'connected',
} satisfies PeripheralRegistration;
const redPreset = { id: 'fixture-red', name: 'Qualified red', color: qualifiedRed } satisfies RgbPreset;
const bluePreset = { id: 'fixture-blue', name: 'Soft blue', color: { red: 50, green: 90, blue: 160 } } satisfies RgbPreset;

function reply(route: Route, status: number, data: unknown): Promise<void> {
  return status === 204 ? route.fulfill({ status }) : route.fulfill({ status, json: data });
}

async function fixture(page: Page, initial: Partial<StateResponse> = {}) {
  const { snapshot } = await installSimulatedApi(page);
  let state = { ...snapshot, peripherals: [keyboard], rgbPresets: [redPreset, bluePreset], ...initial } satisfies StateResponse;
  const update = (patch: Partial<StateResponse>) => { state = { ...state, revision: state.revision + 1, ...patch }; };
  const commands: unknown[] = [];
  const metadata: unknown[] = [];
  const controls = { disconnected: false, registrationError: '', beforeAcceptance: Promise.resolve() };

  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (path === '/api/v1/state') return controls.disconnected ? route.abort() : reply(route, 200, state);
    if (path === '/api/v1/peripherals' && method === 'POST') {
      const body = request.postDataJSON() as { candidateId: string; name: string };
      metadata.push(body);
      if (controls.registrationError) return reply(route, 409, { error: { code: controls.registrationError, message: 'Fixture conflict' } });
      const created = { ...keyboard, name: body.name };
      update({ peripherals: [created], peripheralCandidates: [] });
      return reply(route, 201, created);
    }
    if (path === `/api/v1/peripherals/${keyboard.id}`) {
      metadata.push({ method, body: request.postDataJSON() });
      if (method === 'DELETE') {
        update({ peripherals: [] });
        return reply(route, 204, null);
      }
      const body = request.postDataJSON() as { name: string };
      const renamed = { ...keyboard, name: body.name };
      update({ peripherals: [renamed] });
      return reply(route, 200, renamed);
    }
    if (path === '/api/v1/rgb-presets' && method === 'POST') {
      const body = request.postDataJSON() as { name: string; color: RgbColor };
      metadata.push(body);
      const preset = { id: 'fixture-saved', ...body };
      update({ rgbPresets: [...state.rgbPresets, preset] });
      return reply(route, 201, preset);
    }
    if (path.startsWith('/api/v1/rgb-presets/')) {
      const id = path.split('/').at(-1);
      if (method === 'DELETE') {
        update({ rgbPresets: state.rgbPresets.filter(item => item.id !== id) });
        return reply(route, 204, null);
      }
      const body = request.postDataJSON() as { name: string };
      update({ rgbPresets: state.rgbPresets.map(item => item.id === id ? { ...item, name: body.name } : item) });
      return reply(route, 200, state.rgbPresets.find(item => item.id === id));
    }
    if (path === `/api/v1/peripherals/${keyboard.id}/lighting` && method === 'POST') {
      const configuration = request.postDataJSON();
      commands.push(configuration);
      const result: MixedCommandResult = {
        operationId: `fixture-lighting-${commands.length}`, status: 'requested', acceptedAt: '2026-12-17T09:00:00Z',
        target: { type: 'keyboard', keyboardId: keyboard.id }, action: { type: 'keyboard-lighting', configuration },
        members: [{ member: { type: 'keyboard', id: keyboard.id }, status: 'requested', observation: { status: 'unknown' } }],
      };
      update({ peripheralCommands: [...state.peripheralCommands, result] });
      return reply(route, 202, { commandId: result.operationId, result });
    }
    if (path === '/api/v1/commands') {
      const body = request.postDataJSON() as Pick<MixedCommandResult, 'target' | 'action'>;
      commands.push(body);
      await controls.beforeAcceptance;
      const operationId = `fixture-operation-${commands.length}`;
      const result: MixedCommandResult = {
        ...body, operationId, status: 'requested', acceptedAt: '2026-12-17T09:00:00Z',
        members: [{ member: { type: 'keyboard', id: keyboard.id }, status: 'requested', observation: { status: 'unknown' } }],
      };
      update({ peripheralCommands: [...state.peripheralCommands, result] });
      return reply(route, 202, { commandId: operationId, result });
    }
    return route.fallback();
  });
  return {
    commands, controls, metadata, update,
    setCommandStatus(status: MixedMemberStatus, message?: string) {
      update({ peripheralCommands: state.peripheralCommands.map(result => ({
        ...result, status, members: result.members.map(member => ({ ...member, status, message })),
      })) });
    },
  };
}

async function openPeripherals(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Peripherals', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Peripherals', exact: true })).toBeVisible();
}

test('presents discovery candidates and explicitly registers, renames and removes a keyboard', async ({ page }) => {
  const api = await fixture(page, { peripherals: [], peripheralCandidates: [candidate] });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPeripherals(page);
  await expect(page.getByText('No keyboards registered yet')).toBeVisible();
  const discovered = page.getByRole('region', { name: 'Discovered keyboards' });
  await expect(discovered.getByText(model)).toBeVisible();
  await expect(discovered.getByText(/0.*255 per channel; black unavailable/)).toBeVisible();
  await expect(page.getByText(candidate.id, { exact: true })).toHaveCount(0);
  await discovered.getByRole('button', { name: 'Register keyboard' }).click();
  const register = page.getByRole('dialog', { name: 'Register keyboard' });
  await expect(register.getByLabel('Device name')).toBeFocused();
  await register.getByLabel('Device name').fill('Desk keyboard');
  await register.getByRole('button', { name: 'Register keyboard' }).click();
  const card = page.getByRole('article', { name: 'Desk keyboard', exact: true });
  await expect(card.getByText('Connected')).toBeVisible();
  await expect(card.getByText('Temporary RGB')).toBeVisible();
  await expect(card.getByText(/0–255 per channel; black unavailable/)).toBeVisible();
  await expect(card.getByText('No commands yet')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Registered keyboards' })).toBeFocused();
  expect(api.metadata).toEqual([{ candidateId: candidate.id, name: 'Desk keyboard' }]);

  await card.getByRole('button', { name: 'Rename Desk keyboard' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename keyboard' });
  await rename.getByLabel('Device name').fill('Evening keyboard');
  await rename.getByRole('button', { name: 'Save name' }).click();
  const remove = page.getByRole('button', { name: 'Remove Evening keyboard' });
  await remove.click();
  const confirm = page.getByRole('dialog', { name: 'Remove keyboard' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(remove).toBeFocused();
  await remove.click();
  await confirm.getByRole('button', { name: 'Remove keyboard' }).click();
  await expect(page.getByText('No keyboards registered yet')).toBeVisible();
  expect(api.commands).toEqual([]);
});

test('labels development keyboard capability as sustained RGB when qualified', async ({ page }) => {
  const sustainedKeyboard = {
    ...keyboard,
    capabilities: { ...capabilities, rgb: { ...capabilities.rgb, sustained: true } },
  } satisfies PeripheralRegistration;
  await fixture(page, { peripherals: [sustainedKeyboard] });
  await openPeripherals(page);
  const card = page.getByRole('article', { name: keyboard.name, exact: true });
  await expect(card.getByText('Sustained RGB')).toBeVisible();
  await expect(card.getByText('Temporary RGB')).toHaveCount(0);
});

test('keeps Stage 8 effect previews passive and exposes the complete responsive software controls', async ({ page }) => {
  const lightingKeyboard = {
    ...keyboard,
    capabilities: {
      ...capabilities,
      rgb: { ...capabilities.rgb, sustained: true },
      softwareEffects: ['rainbow', 'breathing', 'pulse', 'color-cycle', 'sequence', 'shimmer'],
      softwareBrightness: true,
      softwareSpeed: true,
    },
  } satisfies PeripheralRegistration;
  const api = await fixture(page, {
    peripherals: [lightingKeyboard],
    peripheralSubsystem: {
      state: 'keyboard-registered-connected', writesEnabled: true, boundedContinuousRgb: true,
      sustainedRgb: true, message: 'Sustained lighting is available.',
    },
    keyboardLighting: [],
    keyboardLightingPresets: [],
  });
  await openPeripherals(page);
  await page.getByRole('button', { name: 'Open controls for Studio keyboard' }).click();
  const panel = page.getByRole('complementary', { name: 'Keyboard controls' });
  await expect(panel).toBeVisible();
  await panel.getByText('Effects', { exact: true }).click();
  await expect(panel.getByText('LumaByte software effects')).toBeVisible();
  await expect(panel.getByRole('img', { name: /passive whole-board color preview; no device command sent/ })).toBeVisible();
  const sliders = panel.getByRole('slider');
  await expect(sliders).toHaveCount(2);
  await expect(sliders.nth(0)).toHaveAttribute('aria-valuemin', '1');
  await expect(sliders.nth(0)).toHaveAttribute('aria-valuemax', '100');
  await expect(sliders.nth(1)).toHaveAttribute('aria-valuemin', '1');
  await expect(sliders.nth(1)).toHaveAttribute('aria-valuemax', '10');

  const gallery = panel.getByRole('group', { name: 'Software effects' });
  for (const effect of ['Hue Cycle', 'Breathing', 'Pulse', 'Color Cycle', 'Custom Sequence', 'Shimmer']) {
    await expect(gallery.getByRole('button', { name: effect })).toBeVisible();
  }
  await gallery.getByRole('button', { name: 'Custom Sequence' }).click();
  const colors = panel.locator('[aria-label="Effect colors"] .keyboard-effect-color');
  await expect(colors).toHaveCount(2);
  for (let count = 2; count < 8; count += 1) await panel.getByRole('button', { name: 'Add current color' }).click();
  await expect(colors).toHaveCount(8);
  await expect(panel.getByRole('button', { name: 'Add current color' })).toHaveCount(0);
  for (let count = 8; count > 2; count -= 1) await panel.getByRole('button', { name: 'Remove color 1' }).click();
  await expect(colors).toHaveCount(2);
  await expect(panel.getByRole('button', { name: 'Remove color 1' })).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 600 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Controls', exact: true }).click();
  const mobilePanel = page.getByRole('dialog', { name: 'Keyboard controls' });
  await mobilePanel.getByText('Effects', { exact: true }).click();
  await expect(mobilePanel.getByRole('group', { name: 'Software effects' })).toBeVisible();
  expect(api.metadata).toEqual([]);
});

test('reports registration conflicts and disables an expired candidate', async ({ page }) => {
  const api = await fixture(page, { peripherals: [], peripheralCandidates: [candidate] });
  await openPeripherals(page);
  await page.getByRole('button', { name: 'Register keyboard' }).click();
  const dialog = page.getByRole('dialog', { name: 'Register keyboard' });
  const register = dialog.getByRole('button', { name: 'Register keyboard' });
  api.controls.registrationError = 'peripheral_already_registered';
  await register.click();
  await expect(dialog.getByText('This keyboard is already registered.')).toBeVisible();
  api.controls.registrationError = 'candidate_stale';
  await register.click();
  await expect(dialog.getByText(/discovery candidate has expired/)).toBeVisible();
  api.update({ peripheralCandidates: [] });
  await expect(register).toBeDisabled();
  expect(api.commands).toEqual([]);
});

test('edits picker, HEX and integer RGB, saves color only, and sends one explicit range-supported command', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const api = await fixture(page);
  await openPeripherals(page);
  await page.getByRole('button', { name: 'Open controls for Studio keyboard' }).click();
  const panel = page.getByRole('complementary', { name: 'Keyboard controls' });
  const hex = panel.getByLabel('HEX color');
  const red = panel.getByRole('spinbutton', { name: 'Red' });
  const apply = panel.getByRole('button', { name: 'Apply temporary color' });
  await expect(hex).toHaveValue('#FE0000');
  await panel.getByRole('button', { name: 'Choose color' }).click();
  const picker = page.locator('.ant-color-picker');
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('slider', { name: 'Hue' })).toBeVisible();
  await expect(picker.getByRole('textbox')).toHaveCount(0);
  await expect(picker.locator('.ant-color-picker-alpha')).toHaveCount(0);
  await expect(picker).toHaveCSS('opacity', '1');
  await picker.locator('.ant-color-picker-saturation').click({ position: { x: 80, y: 70 } });
  await expect(hex).not.toHaveValue('#FE0000');
  await expect(apply).toBeEnabled();
  expect(api.commands).toEqual([]);
  await panel.getByRole('button', { name: 'Choose color' }).press('Escape');
  await expect(picker).not.toBeVisible();
  await hex.fill('#xyz');
  await expect(panel.getByText('Enter a six-digit HEX color.')).toBeVisible();
  await hex.fill('FE0000');
  await expect(red).toHaveValue('254');
  for (const invalid of ['256', '-1', '1.5', '25x']) {
    await red.fill(invalid);
    await red.blur();
    await expect(red).toHaveValue(invalid);
    await expect(panel.getByText('Enter whole RGB numbers from 0 to 255.')).toBeVisible();
    await expect(apply).toBeDisabled();
  }
  await red.fill('255');
  await expect(hex).toHaveValue('#FF0000');
  await expect(panel.getByText('#FF0000 is supported for temporary RGB.')).toBeVisible();
  await expect(apply).toBeEnabled();
  await red.press('ArrowUp');
  await expect(red).toHaveValue('255');
  await red.press('ArrowDown');
  await expect(hex).toHaveValue('#FE0000');

  await panel.getByRole('button', { name: 'Preview Soft blue' }).click();
  await expect(hex).toHaveValue('#325AA0');
  await expect(apply).toBeEnabled();
  await panel.getByRole('button', { name: 'Save preview color' }).click();
  const save = page.getByRole('dialog', { name: 'Save color' });
  await save.getByLabel('Color name').fill('Blue preview');
  await save.getByRole('button', { name: 'Save color' }).click();
  await expect(panel.getByText('Blue preview', { exact: true })).toBeVisible();
  expect(api.metadata).toEqual([{ name: 'Blue preview', color: bluePreset.color }]);
  await panel.getByRole('button', { name: 'Rename saved color Blue preview' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename saved color' });
  await rename.getByLabel('Color name').fill('Renamed color');
  await rename.getByRole('button', { name: 'Save name' }).click();
  await panel.getByRole('button', { name: 'Delete saved color Renamed color' }).click();
  await page.getByRole('dialog', { name: 'Delete saved color' }).getByRole('button', { name: 'Delete color' }).click();
  await expect(panel.getByText('Renamed color')).toHaveCount(0);

  await panel.getByRole('button', { name: 'Preview Soft blue' }).click();
  await expect(hex).toHaveValue('#325AA0');
  expect(api.commands).toEqual([]);
  let accept: (() => void) | undefined;
  api.controls.beforeAcceptance = new Promise<void>(resolve => { accept = resolve; });
  await apply.click();
  await expect(apply).toBeDisabled();
  await apply.evaluate((button: HTMLButtonElement) => button.click());
  accept?.();
  const results = panel.getByRole('region', { name: 'Last keyboard command' });
  await expect(results.getByText('Requested', { exact: true })).toBeVisible();
  await expect(apply).toBeDisabled();
  expect(api.commands).toEqual([{ target: { type: 'keyboard', keyboardId: keyboard.id }, action: { type: 'color', color: bluePreset.color } }]);
  api.setCommandStatus('transmitting');
  await expect(results.getByText('Transmitting')).toBeVisible();
  api.setCommandStatus('acknowledged');
  await expect(results.getByText('Acknowledged', { exact: true })).toHaveCount(2);
  await expect(results.getByText('Current color unknown')).toBeVisible();
  await expect(apply).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('peripherals-light-desktop.png'), fullPage: true });
});

test('blocks stale, disconnected, and unsupported keyboards and recovers on a new boot', async ({ page }) => {
  const api = await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPeripherals(page);
  await page.getByRole('button', { name: 'Open controls for Studio keyboard' }).click();
  const refresh = page.getByRole('button', { name: 'Refresh keyboards' });
  const apply = page.getByRole('button', { name: 'Apply temporary color' });
  const card = page.getByRole('article', { name: 'Studio keyboard' });
  await expect(apply).toBeEnabled();
  api.update({ peripherals: [{ ...keyboard, availability: 'offline', connectionState: 'disconnected' }] });
  await refresh.click();
  await expect(card.getByText('Disconnected', { exact: true })).toBeVisible();
  await expect(apply).toBeDisabled();
  api.update({ revision: 0, peripherals: [keyboard] });
  await refresh.click();
  await expect(apply).toBeDisabled();
  api.update({ revision: 4, peripherals: [{ ...keyboard, availability: 'offline', connectionState: 'unsupported' }] });
  await refresh.click();
  await expect(card.getByText('Unsupported', { exact: true })).toBeVisible();
  api.controls.disconnected = true;
  await refresh.click();
  await expect(page.getByText('Waiting for fresh keyboard state')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Rename Studio keyboard' })).toBeDisabled();
  api.update({ bootId: 'restarted-fixture', revision: 1, peripherals: [keyboard] });
  api.controls.disconnected = false;
  await refresh.click();
  await expect(apply).toBeEnabled();
  expect(api.commands).toEqual([]);
});

test('keeps keyboard controls accessible in the compact drawer and zoomed mobile layout', async ({ page }, testInfo) => {
  const api = await fixture(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1024, height: 768 });
  await openPeripherals(page);
  const trigger = page.getByRole('button', { name: 'Open controls for Studio keyboard' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Keyboard controls' });
  await expect(drawer.getByLabel('HEX color')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(drawer.getByRole('button', { name: 'Close' })).toBeFocused();
  const pickerTrigger = drawer.getByRole('button', { name: 'Choose color' });
  await pickerTrigger.focus();
  await page.keyboard.press('Enter');
  const hue = drawer.getByRole('slider', { name: 'Hue' });
  await expect(hue).toBeVisible();
  await expect(hue).toBeInViewport({ ratio: 1 });
  await hue.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(hue).not.toBeVisible();
  await expect(pickerTrigger).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();
  await expect(trigger).toBeFocused();

  for (const viewport of [{ width: 512, height: 384 }, { width: 390, height: 844 }, { width: 320, height: 600 }]) {
    await page.setViewportSize(viewport);
    await trigger.click();
    await expect(drawer.getByRole('spinbutton', { name: 'Green' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await drawer.locator('.control-scroll').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await expect(drawer.getByRole('button', { name: 'Apply temporary color' })).toHaveCSS('height', '44px');
    if (viewport.width === 390) {
      await page.screenshot({ path: testInfo.outputPath('peripherals-light-mobile.png') });
      await pickerTrigger.click();
      const saturation = drawer.locator('.ant-color-picker-saturation');
      await expect(saturation).toBeInViewport({ ratio: 1 });
      await saturation.click({ position: { x: 90, y: 80 } });
      await expect(drawer.getByText(/is supported for temporary RGB/)).toBeVisible();
      expect(api.commands).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath('peripherals-light-mobile-picker.png') });
      await pickerTrigger.press('Escape');
    }
    await drawer.getByRole('button', { name: 'Close' }).click();
    await expect(drawer).not.toBeVisible();
  }
  await expect(page.locator('.peripheral-card').first()).toHaveCSS('transition-duration', '1e-05s');
});

test('keeps every application section in Light Mode across desktop, tablet, and mobile', async ({ page }, testInfo) => {
  await fixture(page);
  const viewports = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'tablet', width: 1024, height: 768 },
    { name: 'mobile', width: 390, height: 844 },
  ] as const;
  const sections = ['All Lights', 'Devices', 'Groups', 'Favorites', 'Peripherals'] as const;

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    await expect(page.getByRole('article', { name: 'Studio lamp' })).toBeVisible();

    for (const section of sections) {
      await page.locator('.primary-navigation').getByRole('button', { name: section, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: section, exact: true })).toBeVisible();
      if (section === 'All Lights' || section === 'Devices') await expect(page.getByRole('article', { name: 'Studio lamp' })).toBeVisible();
      if (section === 'Groups') await expect(page.getByText('Reading corner', { exact: true })).toBeVisible();
      if (section === 'Favorites') await expect(page.getByText('No favorite lights yet', { exact: true })).toBeVisible();
      if (section === 'Peripherals') await expect(page.getByRole('article', { name: 'Studio keyboard' })).toBeVisible();
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
      await expect.poll(() => page.locator('body').evaluate(element => getComputedStyle(element).getPropertyValue('--canvas').trim())).toBe('#eaf2fa');
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
      const slug = section.toLowerCase().replaceAll(' ', '-');
      await page.screenshot({ path: testInfo.outputPath(`light-${slug}-${viewport.name}.png`), fullPage: true });
    }
  }
});
