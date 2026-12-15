import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildServer } from '../src/server/app.js';

const server = buildServer({ mode: 'development', port: 4780 });
server.post('/test/mutation', async () => ({ saved: true }));

test('rejects hosts outside localhost and the active port', async () => {
  try {
    for (const host of ['192.0.2.20:4780', 'localhost:4781', '127.0.0.1:9999']) {
      const response = await server.inject({ method: 'GET', url: '/api/v1/health', headers: { host } });
      assert.equal(response.statusCode, 403, `expected ${host} to be rejected`);
    }
  } finally {
    await server.close();
  }
});

test('rejects external origins and cross-site fetches', async () => {
  const isolatedServer = buildServer({ mode: 'development', port: 4780 });
  try {
    const externalOrigin = await isolatedServer.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { host: 'localhost:4780', origin: 'http://example.invalid' },
    });
    assert.equal(externalOrigin.statusCode, 403);

    const crossSite = await isolatedServer.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { host: 'localhost:4780', 'sec-fetch-site': 'cross-site' },
    });
    assert.equal(crossSite.statusCode, 403);

    const externalCommand = await isolatedServer.inject({
      method: 'POST',
      url: '/api/v1/commands',
      headers: { host: 'localhost:4780', origin: 'http://example.invalid', 'content-type': 'application/json' },
      payload: { target: { type: 'device', deviceId: '00000000-0000-4000-8000-000000000001' }, action: { type: 'power', value: true } },
    });
    assert.equal(externalCommand.statusCode, 403);
  } finally {
    await isolatedServer.close();
  }
});

test('requires the exact local origin and JSON for mutations', async () => {
  const isolatedServer = buildServer({ mode: 'development', port: 4780 });
  isolatedServer.post('/test/mutation', async () => ({ saved: true }));
  try {
    const local = await isolatedServer.inject({
      method: 'POST',
      url: '/test/mutation',
      headers: { host: '127.0.0.1:4780', origin: 'http://127.0.0.1:4780', 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(local.statusCode, 200);

    const missingOrigin = await isolatedServer.inject({
      method: 'POST',
      url: '/test/mutation',
      headers: { host: 'localhost:4780', 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(missingOrigin.statusCode, 403);

    const wrongContentType = await isolatedServer.inject({
      method: 'POST',
      url: '/test/mutation',
      headers: { host: 'localhost:4780', origin: 'http://localhost:4780', 'content-type': 'text/plain' },
      payload: '{}',
    });
    assert.equal(wrongContentType.statusCode, 415);

    const malformedJson = await isolatedServer.inject({
      method: 'POST',
      url: '/test/mutation',
      headers: { host: 'localhost:4780', origin: 'http://localhost:4780', 'content-type': 'application/json' },
      payload: '{',
    });
    assert.equal(malformedJson.statusCode, 400);
    assert.deepEqual(malformedJson.json(), { error: { code: 'invalid_request', message: 'Request body is invalid' } });
  } finally {
    await isolatedServer.close();
  }
});
