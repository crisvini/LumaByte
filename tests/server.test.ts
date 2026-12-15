import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildServer } from '../src/server/app.js';

test('returns a minimal health response without device or credential data', async () => {
  const server = buildServer();

  try {
    const response = await server.inject({ method: 'GET', url: '/api/v1/health' });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { service: 'LumaByte', status: 'ok' });
  } finally {
    await server.close();
  }
});
