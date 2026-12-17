import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildServer } from '../src/server/app.js';
import { StateStore } from '../src/server/state-store.js';
import { verifiedLampCapabilities } from '../src/shared/capabilities.js';

const headers = { host: 'localhost:4781', origin: 'http://localhost:4781', 'content-type': 'application/json' };

async function createApiContext() {
  const directory = await mkdtemp(join(tmpdir(), 'lumabyte-api-validation-'));
  const store = await StateStore.open({ directory, server: { mode: 'development', host: '127.0.0.1', port: 4781 } });
  const services = {
    store,
    bootId: 'synthetic-boot-id',
    devices: {
      listDevices(registrations: typeof store.snapshot.registrations) {
        return registrations.map(registration => ({
          id: registration.publicId, name: registration.name, model: registration.alias,
          availability: 'unknown' as const, capabilities: verifiedLampCapabilities[registration.alias], state: null,
        }));
      },
      async discover() { return []; },
      consumeCandidate(candidateId: string) {
        return candidateId === 'candidate-1' ? { alias: 'bulb-1' as const, identity: { deviceId: 'synthetic-device-1' } } : undefined;
      },
      sync() {},
    },
  };
  const server = Reflect.apply(buildServer, undefined, [{ mode: 'development', port: 4781, apiServices: services }]) as ReturnType<typeof buildServer>;
  return {
    server,
    store,
    async close() {
      await server.close();
      await store.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test('rejects malformed groups, dangling and duplicate device references, and empty patches', async () => {
  const context = await createApiContext();
  try {
    const device = await context.server.inject({ method: 'POST', url: '/api/v1/devices', headers, payload: { candidateId: 'candidate-1', name: 'Lamp' } });
    const id = (device.json() as { id: string }).id;

    for (const payload of [
      { name: 'Empty', deviceIds: [] },
      { name: 'Missing device', deviceIds: ['00000000-0000-4000-8000-000000000002'] },
      { name: 'Duplicate device', deviceIds: [id, id] },
      { name: 'Unknown field', deviceIds: [id], host: '192.0.2.8' },
      { name: 'Invalid typed member', members: [{ type: 'monitor', id }] },
    ]) {
      const response = await context.server.inject({ method: 'POST', url: '/api/v1/groups', headers, payload });
      assert.equal(response.statusCode, 400);
      assert.deepEqual(response.json(), { error: { code: 'invalid_request', message: 'Request validation failed' } });
    }

    const created = await context.server.inject({ method: 'POST', url: '/api/v1/groups', headers, payload: { name: 'Valid', deviceIds: [id] } });
    const groupId = (created.json() as { id: string }).id;
    const emptyPatch = await context.server.inject({ method: 'PATCH', url: `/api/v1/groups/${groupId}`, headers, payload: {} });
    assert.equal(emptyPatch.statusCode, 400);
  } finally {
    await context.close();
  }
});

test('keeps peripheral and RGB preset mutations behind the local request guard', async () => {
  const context = await createApiContext();
  try {
    const noOriginHeaders = { host: 'localhost:4781', 'content-type': 'application/json' };
    const peripheral = await context.server.inject({
      method: 'POST', url: '/api/v1/peripherals', headers: noOriginHeaders,
      payload: { candidateId: 'candidate-1', name: 'Keyboard' },
    });
    assert.equal(peripheral.statusCode, 403);
    const preset = await context.server.inject({
      method: 'POST', url: '/api/v1/rgb-presets', headers: noOriginHeaders,
      payload: { name: 'Red', color: { red: 254, green: 0, blue: 0 } },
    });
    assert.equal(preset.statusCode, 403);
    assert.equal(context.store.snapshot.revision, 0);
  } finally {
    await context.close();
  }
});

test('rejects invalid preset states and favorite references without mutating storage', async () => {
  const context = await createApiContext();
  try {
    const invalidPreset = await context.server.inject({
      method: 'POST', url: '/api/v1/presets', headers,
      payload: { name: 'Invalid', category: 'preset', state: { power: true, mode: 'white', brightness: 1001, temperature: 0 } },
    });
    assert.equal(invalidPreset.statusCode, 400);

    const invalidFavorites = await context.server.inject({
      method: 'PATCH', url: '/api/v1/preferences', headers,
      payload: { favoriteDeviceIds: ['00000000-0000-4000-8000-000000000003'] },
    });
    assert.equal(invalidFavorites.statusCode, 400);
    assert.deepEqual(invalidFavorites.json(), { error: { code: 'invalid_request', message: 'Request validation failed' } });
    assert.equal(context.store.snapshot.revision, 0);
  } finally {
    await context.close();
  }
});
