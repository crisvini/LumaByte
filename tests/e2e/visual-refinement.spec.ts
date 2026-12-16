import { expect, test } from '@playwright/test';
import { installSimulatedApi } from './simulated-api.js';

async function hasHorizontalOverflow(page: import('@playwright/test').Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

async function hasBackdropBlur(locator: import('@playwright/test').Locator): Promise<boolean> {
  return locator.evaluate(element => /blur\(/.test(getComputedStyle(element).backdropFilter));
}

test('liquid glass shell uses the LumaByte logo and layered material', async ({ page }) => {
  await installSimulatedApi(page);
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

test('discovery drawer uses light glass while a scan is pending', async ({ page }) => {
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
    await page.screenshot({ path: 'docs/screenshots/liquid-glass/refined-discovery-mobile-390x844.png' });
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
  await expect(page.locator('.control-section .ant-slider-rail').first()).toHaveCSS('background-color', 'rgba(112, 153, 196, 0.18)');
  await expect(page.getByRole('textbox', { name: 'HEX color' })).toBeVisible();
  await expect(page.locator('.rgb-inputs .ant-input-number')).toHaveCount(3);
  await expect(page.getByRole('slider', { name: 'Brightness slider' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose RGB color' })).toBeVisible();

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

test('captures the Liquid Glass workspace at desktop, tablet, and mobile sizes', async ({ page }) => {
  await installSimulatedApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open controls for Studio lamp' }).click();
  await expect(page.getByRole('textbox', { name: 'HEX color' })).toBeEnabled();
  await page.screenshot({ path: 'docs/screenshots/liquid-glass/refined-desktop-1440x900.png', fullPage: true });

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await page.screenshot({ path: 'docs/screenshots/liquid-glass/refined-tablet-1024x768.png', fullPage: true });
  expect(await hasHorizontalOverflow(page)).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect.poll(() => page.locator('body').evaluate(element => getComputedStyle(element).backgroundAttachment)).not.toContain('fixed');
  await page.screenshot({ path: 'docs/screenshots/liquid-glass/refined-mobile-390x844.png', fullPage: true });
  expect(await hasHorizontalOverflow(page)).toBe(false);
});
