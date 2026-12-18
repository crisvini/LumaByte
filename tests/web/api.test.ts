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

test('sends the Stage 3 peripheral, saved color, and individual keyboard request shapes', async () => {
  const fetcher = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({}));
  const api = new LumabyteApi(fetcher);
  const id = 'public-id';
  const color = { red: 254, green: 0, blue: 0 };
  await api.createPeripheral({ candidateId: 'opaque-candidate', name: 'Desk keyboard' });
  await api.renamePeripheral(id, 'New keyboard name');
  await api.deletePeripheral(id);
  await api.createRgbPreset({ name: 'Red', color });
  await api.updateRgbPreset(id, { name: 'Favorite red' });
  await api.deleteRgbPreset(id);
  await api.sendKeyboardColor(id, color);
  expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    ['/api/v1/peripherals', 'POST', JSON.stringify({ candidateId: 'opaque-candidate', name: 'Desk keyboard' })],
    [`/api/v1/peripherals/${id}`, 'PATCH', JSON.stringify({ name: 'New keyboard name' })],
    [`/api/v1/peripherals/${id}`, 'DELETE', '{}'],
    ['/api/v1/rgb-presets', 'POST', JSON.stringify({ name: 'Red', color })],
    [`/api/v1/rgb-presets/${id}`, 'PATCH', JSON.stringify({ name: 'Favorite red' })],
    [`/api/v1/rgb-presets/${id}`, 'DELETE', '{}'],
    ['/api/v1/commands', 'POST', JSON.stringify({ target: { type: 'keyboard', keyboardId: id }, action: { type: 'color', color } })],
  ]);
});

test('sends cancellation only for the selected local keyboard operation id', async () => {
  const fetcher = vi.fn(async () => Response.json({ cancelled: true }));
  await new LumabyteApi(fetcher).cancelKeyboardCommand(commandId);
  expect(fetcher).toHaveBeenCalledWith(`/api/v1/keyboard-commands/${commandId}/cancel`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
});

test('reports a timed-out keyboard HTTP request without retrying it', async () => {
  const controller = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
  const fetcher = vi.fn(async () => {
    controller.abort();
    throw new Error('Fixture lost the response');
  });
  try {
    await expect(new LumabyteApi(fetcher).sendKeyboardColor('fixture-keyboard', { red: 254, green: 0, blue: 0 }))
      .rejects.toMatchObject({ code: 'request_timeout', message: expect.stringContaining('timed out') });
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    timeout.mockRestore();
  }
});
