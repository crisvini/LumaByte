import { expect, test } from '@playwright/test';

test('serves the foundation page with local fonts and no external requests', async ({ page }) => {
  const externalRequests: string[] = [];
  const fontResponses: string[] = [];

  page.on('request', (request) => {
    const requestUrl = new URL(request.url());
    if (requestUrl.origin !== 'http://127.0.0.1:4173') externalRequests.push(request.url());
  });
  page.on('response', (response) => {
    if (response.url().endsWith('.woff2')) fontResponses.push(response.url());
  });

  await page.goto('/');
  await expect(page).toHaveTitle('LumaByte');
  await expect(page.getByRole('heading', { level: 1, name: 'LumaByte' })).toBeVisible();
  await expect(page.getByText('Foundation ready')).toBeVisible();
  await expect(page.locator('.app-footer')).toHaveCSS('color', 'rgb(161, 161, 170)');
  await expect.poll(() => fontResponses.length).toBeGreaterThan(0);
  expect(externalRequests).toEqual([]);
});
