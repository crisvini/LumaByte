import { expect, test } from '@playwright/test';
import { installSimulatedApi } from './simulated-api.js';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

async function hasHorizontalOverflow(page: import('@playwright/test').Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

async function hasBackdropBlur(locator: import('@playwright/test').Locator): Promise<boolean> {
  return locator.evaluate(element => /blur\(/.test(getComputedStyle(element).backdropFilter));
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = hex.replace('#', '').match(/.{2}/g)?.map(value => Number.parseInt(value, 16) / 255);
    if (!channels || channels.length !== 3) throw new Error(`Invalid color token: ${hex}`);
    const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test('liquid glass shell uses the LumaByte logo and stays light with a dark system preference', async ({ page }) => {
  await installSimulatedApi(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  await expect(page).toHaveTitle('LumaByte · Local Lighting Control');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', 'Private local lighting control for LumaByte devices.');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#EAF2FA');
  const logoResponse = await page.request.get('/assets/logo.png');
  expect(logoResponse.status()).toBe(200);
  expect(logoResponse.headers()['content-type']).toMatch(/^image\/png/);
  const logo = page.getByRole('img', { name: 'LumaByte' });
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/assets/logo.png?v=fa80fa62');
  await expect.poll(() => page.locator('html').evaluate(element => getComputedStyle(element).colorScheme)).toBe('light');
  await expect.poll(() => page.locator('body').evaluate(element => getComputedStyle(element).getPropertyValue('--canvas').trim())).toBe('#eaf2fa');
  const ambientBackground = await page.locator('body').evaluate(element => getComputedStyle(element).backgroundImage);
  expect(ambientBackground.match(/radial-gradient/g)).toHaveLength(4);
  const ambientStrength = await page.locator('body').evaluate(element => {
    return ['--ambient-cyan', '--ambient-violet', '--ambient-warm'].map(name => {
      const probe = document.createElement('span');
      probe.style.backgroundColor = `var(${name})`;
      element.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return Number.parseFloat(color.match(/,\s*([\d.]+)\)$/)?.[1] ?? '1');
    });
  });
  expect(ambientStrength).toEqual([0.12, 0.08, 0.07]);
  expect(await hasBackdropBlur(page.locator('.app-sidebar'))).toBe(true);

  const glassAlpha = await page.locator('html').evaluate(() => {
    const alpha = (name: string) => {
      const probe = document.createElement('span');
      probe.style.backgroundColor = `var(${name})`;
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return Number.parseFloat(color.match(/,\s*([\d.]+)\)$/)?.[1] ?? '1');
    };
    return {
      primary: alpha('--glass-primary'),
      elevated: alpha('--glass-elevated'),
      interactive: alpha('--glass-interactive'),
    };
  });
  expect(glassAlpha.primary).toBeCloseTo(0.42);
  expect(glassAlpha.elevated).toBeCloseTo(0.58);
  expect(glassAlpha.interactive).toBeCloseTo(0.38);
  await expect(page.locator('.navigation-button.is-active')).toHaveCSS('color', 'rgb(24, 37, 54)');
  await expect(page.getByRole('button', { name: 'Discover devices' })).toHaveCSS('background-color', 'rgb(71, 106, 150)');
});

test('light text and focus tokens meet WCAG contrast thresholds on the canvas', async ({ page }) => {
  await installSimulatedApi(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const tokens = await page.locator('html').evaluate(element => {
    const styles = getComputedStyle(element);
    return {
      canvas: styles.getPropertyValue('--canvas').trim(),
      primary: styles.getPropertyValue('--text-primary').trim(),
      secondary: styles.getPropertyValue('--text-secondary').trim(),
      focus: styles.getPropertyValue('--focus-outline').trim(),
    };
  });
  expect(contrastRatio(tokens.primary, tokens.canvas)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(tokens.secondary, tokens.canvas)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(tokens.focus, tokens.canvas)).toBeGreaterThanOrEqual(3);
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
});

test('discovery drawer uses light glass while a scan is pending', async ({ page }, testInfo) => {
  await installSimulatedApi(page);
  let releaseDiscovery: (() => void) | undefined;
  await page.route('**/api/v1/discover', async route => {
    await new Promise<void>(resolve => { releaseDiscovery = resolve; });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [] }) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Discover devices' }).first().click();
  await expect(page.locator('.glass-drawer-section')).toBeVisible();
  await page.getByRole('button', { name: 'Scan local network' }).click();

  try {
    await expect(page.getByText('Scanning the local network…')).toBeVisible();
    const iconSurface = await page.locator('.discovery-icon').evaluate(element => getComputedStyle(element).backgroundImage);
    const progressSurface = await page.locator('.discovery-progress').evaluate(element => getComputedStyle(element).backgroundImage);
    expect(iconSurface).not.toContain('48, 50, 56');
    expect(progressSurface).not.toContain('41, 43, 48');
    await expect(page.locator('.discovery-progress .ant-typography')).toHaveCSS('color', 'rgb(52, 70, 92)');
    await page.screenshot({ path: testInfo.outputPath('light-discovery-mobile-390x844.png') });
  } finally {
    releaseDiscovery?.();
  }
});

test('contains the sidebar scrollbar in a short desktop viewport', async ({ page }) => {
  await installSimulatedApi(page);
  await page.setViewportSize({ width: 1440, height: 480 });
  await page.goto('/');

  const sidebar = page.locator('.app-sidebar');
  const layout = await sidebar.evaluate(element => {
    const styles = getComputedStyle(element);
    const bounds = element.getBoundingClientRect();
    return {
      overflowX: styles.overflowX,
      overflowY: styles.overflowY,
      scrollbarGutter: styles.scrollbarGutter,
      bottom: bounds.bottom,
      viewportHeight: window.innerHeight,
    };
  });
  expect(layout.overflowX).toBe('hidden');
  expect(layout.overflowY).toBe('auto');
  expect(layout.scrollbarGutter).toBe('stable');
  expect(layout.bottom).toBeLessThanOrEqual(layout.viewportHeight);
});

async function expectInsetControlScroll(surface: import('@playwright/test').Locator) {
  const panel = surface.locator('.control-panel');
  await expect(panel).toHaveCSS('overflow-y', 'hidden');

  const scrollArea = surface.locator('.control-scroll');
  const layout = await scrollArea.evaluate(element => {
    const surface = element.parentElement;
    const panel = element.querySelector('.control-panel');
    if (!(element instanceof HTMLElement) || !surface || !panel) throw new Error('Missing control frame or card.');
    const outer = surface.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    return {
      insetTop: inner.top - outer.top,
      insetBottom: outer.bottom - inner.bottom,
      insetRight: outer.right - inner.right,
      clearanceFromCard: inner.right - panel.getBoundingClientRect().right,
      hasOverflow: element.scrollHeight > element.clientHeight,
      gutterWidth: element.offsetWidth - element.clientWidth,
      scrollbarWidth: getComputedStyle(element).scrollbarWidth,
      scrollbarColor: getComputedStyle(element).scrollbarColor,
      buttonDisplay: getComputedStyle(element, '::-webkit-scrollbar-button').display,
    };
  });

  expect(layout).toMatchObject({ hasOverflow: true, scrollbarWidth: 'auto', scrollbarColor: 'auto', buttonDisplay: 'none' });
  expect(layout.insetTop).toBeGreaterThanOrEqual(8);
  expect(layout.insetBottom).toBeGreaterThanOrEqual(8);
  expect(layout.insetRight).toBeGreaterThanOrEqual(5);
  expect(layout.clearanceFromCard).toBeGreaterThanOrEqual(8);
  expect(layout.gutterWidth).toBeGreaterThan(0);
  await scrollArea.hover();
  await surface.page().mouse.wheel(0, 1500);
  await expect.poll(() => scrollArea.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(panel.locator('.control-panel-footer')).toBeInViewport();
}

test.describe('control scrollbars', () => {
  test('insets the mobile control scrollbar into the drawer frame without arrows', async ({ page }) => {
    await installSimulatedApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Controls', exact: true }).click();
    const drawer = page.locator('.glass-drawer-section');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('combobox', { name: 'Lighting target' }).click();
    await page.getByRole('option', { name: 'Studio lamp' }).click();
    await expect(drawer.getByRole('region', { name: 'Power controls' })).toBeVisible();
    const wrapper = page.locator('.ant-drawer-content-wrapper');
    await expect.poll(() => wrapper.evaluate(element => getComputedStyle(element).transform)).toBe('none');

    await expectInsetControlScroll(drawer);
  });

  test('insets the desktop scrollbar into the outer control frame without arrows', async ({ page }, testInfo) => {
    await installSimulatedApi(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    const frame = page.getByRole('complementary', { name: 'Lighting controls' });
    await frame.getByRole('combobox', { name: 'Lighting target' }).click();
    await page.getByRole('option', { name: 'Studio lamp' }).click();
    await expect(frame.getByRole('region', { name: 'Power controls' })).toBeVisible();
    await expectInsetControlScroll(frame);
    await frame.screenshot({ path: testInfo.outputPath('desktop-control-scrollbar-bottom.png') });
    await frame.locator('.control-scroll').evaluate(element => { element.scrollTop = 0; });
    await frame.screenshot({ path: testInfo.outputPath('desktop-control-scrollbar.png') });
  });
});

test('elevated management dialogs use the glass material', async ({ page }) => {
  await installSimulatedApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  await expect(page.locator('.glass-drawer-section')).toBeVisible();
  await page.getByRole('tab', { name: /Groups/ }).click();
  await page.getByRole('button', { name: 'Create group' }).click();

  const dialogSurface = page.locator('.glass-modal-container');
  await expect(dialogSurface).toBeVisible();
  expect(await hasBackdropBlur(dialogSurface)).toBe(true);
});

test('Liquid Glass controls retain color, HEX, RGB, brightness, and temperature access', async ({ page }) => {
  await installSimulatedApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();

  const controlPanel = page.locator('.control-panel');
  await expect(controlPanel).toBeVisible();
  expect(await hasBackdropBlur(controlPanel)).toBe(true);
  await expect(page.locator('.control-section .ant-slider-rail').first()).toHaveCSS('background-color', 'rgb(245, 249, 255)');
  await expect(page.getByRole('textbox', { name: 'HEX color' })).toBeVisible();
  await expect(page.locator('.rgb-inputs .ant-input-number')).toHaveCount(3);
  await expect(page.getByRole('slider', { name: 'Brightness slider' })).toBeVisible();
  await expect(page.getByLabel('Choose color')).toBeVisible();

  await page.getByRole('button', { name: 'Open controls for Window light' }).click();
  await expect(page.getByRole('slider', { name: 'Relative temperature slider' })).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByRole('button', { name: 'Controls', exact: true }).click();
  const tabletDrawer = page.locator('.glass-drawer-section');
  await expect(tabletDrawer).toBeVisible();
  await expect(page.locator('.ant-drawer-content-wrapper')).not.toHaveClass(/appear-active/);
  expect(await hasBackdropBlur(tabletDrawer)).toBe(true);
  expect(await hasHorizontalOverflow(page)).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.ant-drawer-content-wrapper')).not.toHaveClass(/appear-active/);
  expect(await hasHorizontalOverflow(page)).toBe(false);
  await expect(page.getByRole('textbox', { name: 'HEX color' })).toBeVisible();
});

test('captures the Light Liquid Glass workspace at desktop, tablet, and mobile sizes', async ({ page }, testInfo) => {
  await installSimulatedApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();
  await expect(page.getByRole('textbox', { name: 'HEX color' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('light-desktop-1440x900.png'), fullPage: true });

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await page.screenshot({ path: testInfo.outputPath('light-tablet-1024x768.png'), fullPage: true });
  expect(await hasHorizontalOverflow(page)).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect.poll(() => page.locator('body').evaluate(element => getComputedStyle(element).backgroundAttachment)).not.toContain('fixed');
  await page.screenshot({ path: testInfo.outputPath('light-mobile-390x844.png'), fullPage: true });
  expect(await hasHorizontalOverflow(page)).toBe(false);
});
