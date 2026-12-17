import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { HealthResponse, LumabyteApi, StateResponse } from '../../src/web/api.js';
import { useLumabyte } from '../../src/web/use-lumabyte.js';

function state(bootId: string, revision: number): StateResponse {
  return {
    bootId,
    revision,
    devices: [],
    groups: [],
    presets: [],
    favorites: [],
    preferences: { favoriteDeviceIds: [] },
    commands: [],
    peripherals: [], peripheralCandidates: [], rgbPresets: [], peripheralCommands: [],
  };
}

const health: HealthResponse = {
  service: 'LumaByte',
  version: '0.2.0',
  mode: 'development',
  host: '127.0.0.1',
  port: 4781,
  status: 'ok',
  storage: { status: 'ok' },
  devices: { online: 0, offline: 0, unknown: 0 },
  diagnostics: [],
};

function Probe({ api }: { readonly api: LumabyteApi }) {
  const result = useLumabyte(api);
  return (
    <div>
      <output data-testid="revision">{result.snapshot?.revision ?? 'loading'}</output>
      <output data-testid="boot-id">{result.snapshot?.bootId ?? 'loading'}</output>
      <output data-testid="server-status">{result.health?.status ?? 'loading'}</output>
      <button onClick={() => void result.refresh()}>Refresh snapshot</button>
    </div>
  );
}

function MutationProbe({ api }: { readonly api: LumabyteApi }) {
  const result = useLumabyte(api);
  return (
    <div>
      <output data-testid="revision">{result.snapshot?.revision ?? 'loading'}</output>
      <button onClick={() => void result.mutate(client => client.createGroup({ name: 'Test group', deviceIds: [] }))}>Create group</button>
    </div>
  );
}

function apiWithStates(states: StateResponse[]): LumabyteApi {
  const getState = vi.fn(async () => states.shift() ?? state('boot-a', 0));
  return { getState, getHealth: vi.fn(async () => health) } as unknown as LumabyteApi;
}

beforeEach(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});

afterEach(() => {
  vi.useRealTimers();
});

test('discards an older revision from the same server boot', async () => {
  const api = apiWithStates([state('boot-a', 5), state('boot-a', 4)]);
  render(<Probe api={api} />);
  await waitFor(() => expect(screen.getByTestId('revision')).toHaveTextContent('5'));

  fireEvent.click(screen.getByRole('button', { name: 'Refresh snapshot' }));
  await waitFor(() => expect(api.getState).toHaveBeenCalledTimes(2));

  expect(screen.getByTestId('revision')).toHaveTextContent('5');
});

test('accepts a lower revision after the server boot identifier changes', async () => {
  const api = apiWithStates([state('boot-a', 9), state('boot-b', 1)]);
  render(<Probe api={api} />);
  await waitFor(() => expect(screen.getByTestId('revision')).toHaveTextContent('9'));

  fireEvent.click(screen.getByRole('button', { name: 'Refresh snapshot' }));
  await waitFor(() => expect(screen.getByTestId('boot-id')).toHaveTextContent('boot-b'));

  expect(screen.getByTestId('revision')).toHaveTextContent('1');
});

test('does not start a second snapshot request while the first request is unresolved', async () => {
  let resolveFirst: ((value: StateResponse) => void) | undefined;
  const pending = new Promise<StateResponse>(resolve => { resolveFirst = resolve; });
  const api = {
    getState: vi.fn(() => pending),
    getHealth: vi.fn(async () => health),
  } as unknown as LumabyteApi;
  render(<Probe api={api} />);

  await waitFor(() => expect(api.getState).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh snapshot' }));
  await act(async () => { await Promise.resolve(); });

  expect(api.getState).toHaveBeenCalledTimes(1);
  await act(async () => { resolveFirst?.(state('boot-a', 1)); });
  await waitFor(() => expect(screen.getByTestId('revision')).toHaveTextContent('1'));
});

test('refreshes again after a metadata mutation if an older poll was already in flight', async () => {
  let resolveFirst: ((value: StateResponse) => void) | undefined;
  const oldRead = new Promise<StateResponse>(resolve => { resolveFirst = resolve; });
  const api = {
    getState: vi.fn()
      .mockImplementationOnce(() => oldRead)
      .mockResolvedValueOnce(state('boot-a', 2)),
    getHealth: vi.fn(async () => health),
    createGroup: vi.fn(async () => ({ id: 'public-group-id', name: 'Test group', members: [], deviceIds: [] })),
  } as unknown as LumabyteApi;
  render(<MutationProbe api={api} />);

  await waitFor(() => expect(api.getState).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'Create group' }));
  await act(async () => { resolveFirst?.(state('boot-a', 1)); await Promise.resolve(); });

  await waitFor(() => expect(api.getState).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByTestId('revision')).toHaveTextContent('2'));
});

test('polls every two seconds only while visible and refreshes when visibility returns', async () => {
  vi.useFakeTimers();
  let revision = 0;
  const api = {
    getState: vi.fn(async () => state('boot-a', revision++)),
    getHealth: vi.fn(async () => health),
  } as unknown as LumabyteApi;
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  render(<Probe api={api} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(api.getState).toHaveBeenCalledTimes(1);

  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(api.getState).toHaveBeenCalledTimes(2);

  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(api.getState).toHaveBeenCalledTimes(2);

  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  await act(async () => { fireEvent(document, new Event('visibilitychange')); await Promise.resolve(); await Promise.resolve(); });
  expect(api.getState).toHaveBeenCalledTimes(3);
  vi.useRealTimers();
});
