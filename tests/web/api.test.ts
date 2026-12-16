import { expect, test, vi } from 'vitest';
import { ApiRequestError, LumabyteApi } from '../../src/web/api.js';

const deviceId = '1d824d6e-1f9d-42f1-8c56-397ef78f0101';
const commandId = '68467a84-6ea8-4e1f-a8b2-1049b99e2101';

test('sends command requests to a relative API URL with the normalized target and action', async () => {
  const result = {
    commandId,
    target: { type: 'device' as const, deviceId },
    status: 'requested' as const,
    results: [{ deviceId, status: 'requested' as const }],
  };
  const fetcher = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>().mockResolvedValue(
    new Response(JSON.stringify({ commandId, result }), { status: 202, headers: { 'content-type': 'application/json' } }),
  );
  const api = new LumabyteApi(fetcher);

  await api.sendCommand({ target: { type: 'device', deviceId }, action: { type: 'power', value: false } });

  expect(fetcher).toHaveBeenCalledWith('/api/v1/commands', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ target: { type: 'device', deviceId }, action: { type: 'power', value: false } }),
  });
});

test('turns normalized API failures into safe typed errors without response internals', async () => {
  const fetcher = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>().mockResolvedValue(
    new Response(JSON.stringify({ error: { code: 'storage_unavailable', message: 'Local storage is unavailable.' } }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    }),
  );
  const api = new LumabyteApi(fetcher);

  await expect(api.getState()).rejects.toMatchObject<ApiRequestError>({
    name: 'ApiRequestError',
    status: 503,
    code: 'storage_unavailable',
    message: 'Local storage is unavailable.',
  });
});
