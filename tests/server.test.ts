import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildServer } from '../src/server/app.js';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('returns a minimal health response without device or credential data', async () => {
  const server = buildServer({ mode: 'development', port: 4781 });

  try {
    const response = await server.inject({ method: 'GET', url: '/api/v1/health', headers: { host: 'localhost:4781' } });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { service: 'LumaByte', status: 'ok' });
  } finally {
    await server.close();
  }
});

test('serves the production application, assets, and browser route while keeping API misses JSON', async () => {
  const webRoot = await mkdtemp(join(tmpdir(), 'lumabyte-web-'));
  await mkdir(join(webRoot, 'assets'));
  await writeFile(join(webRoot, 'index.html'), '<!doctype html><main id="app">LumaByte test app</main>');
  await writeFile(join(webRoot, 'assets', 'app.css'), 'body{color:white}');
  const server = Reflect.apply(buildServer, undefined, [{ mode: 'production', port: 4780, webRoot }]) as ReturnType<typeof buildServer>;

  try {
    const home = await server.inject({ method: 'GET', url: '/', headers: { host: 'localhost:4780' } });
    assert.equal(home.statusCode, 200);
    assert.match(home.body, /LumaByte test app/);

    const browserRoute = await server.inject({ method: 'GET', url: '/groups', headers: { host: 'localhost:4780', accept: 'text/html' } });
    assert.equal(browserRoute.statusCode, 200);
    assert.match(browserRoute.body, /LumaByte test app/);

    const asset = await server.inject({ method: 'GET', url: '/assets/app.css', headers: { host: 'localhost:4780' } });
    assert.equal(asset.statusCode, 200);
    assert.equal(asset.body, 'body{color:white}');

    const missingApi = await server.inject({ method: 'GET', url: '/api/v1/missing', headers: { host: 'localhost:4780' } });
    assert.equal(missingApi.statusCode, 404);
    assert.deepEqual(missingApi.json(), { error: { code: 'not_found', message: 'Route not found' } });
    assert.equal(missingApi.headers['access-control-allow-origin'], undefined);
  } finally {
    await server.close();
    await rm(webRoot, { recursive: true, force: true });
  }
});
