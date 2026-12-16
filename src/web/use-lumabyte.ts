import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, lumabyteApi, type HealthResponse, type LumabyteApi, type StateResponse } from './api.js';

export interface LumabyteViewState {
  readonly snapshot: StateResponse | null;
  readonly health: HealthResponse | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly refresh: () => Promise<void>;
  readonly mutate: <T>(operation: (api: LumabyteApi) => Promise<T>) => Promise<T>;
}

function errorMessage(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'The local server is unavailable.';
}

function isNewerSnapshot(current: StateResponse | null, incoming: StateResponse): boolean {
  if (current === null || current.bootId !== incoming.bootId) return true;
  return incoming.revision > current.revision;
}

export function useLumabyte(api: LumabyteApi = lumabyteApi): LumabyteViewState {
  const [snapshot, setSnapshot] = useState<StateResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const inFlight = useRef<Promise<void> | null>(null);
  const snapshotRef = useRef<StateResponse | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const refresh = useCallback((): Promise<void> => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return Promise.resolve();
    if (inFlight.current) return inFlight.current;

    setLoading(snapshotRef.current === null);
    const request = Promise.allSettled([api.getState(), api.getHealth()]).then(([stateResult, healthResult]) => {
      if (!alive.current) return;
      const failures: string[] = [];
      if (stateResult.status === 'fulfilled') {
        const next = stateResult.value;
        if (isNewerSnapshot(snapshotRef.current, next)) {
          snapshotRef.current = next;
          setSnapshot(next);
        }
      } else {
        failures.push(errorMessage(stateResult.reason));
      }
      if (healthResult.status === 'fulfilled') setHealth(healthResult.value);
      else failures.push(errorMessage(healthResult.reason));
      setError(failures[0] ?? null);
    }).finally(() => {
      if (alive.current) setLoading(false);
      inFlight.current = null;
    });
    inFlight.current = request;
    return request;
  }, [api]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    refreshWhenVisible();
    const timer = window.setInterval(refreshWhenVisible, 2000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refresh]);

  const mutate = useCallback(async <T,>(operation: (client: LumabyteApi) => Promise<T>): Promise<T> => {
    const result = await operation(api);
    const activeRefresh = inFlight.current;
    if (activeRefresh) await activeRefresh;
    await refresh();
    return result;
  }, [api, refresh]);

  return { snapshot, health, loading, error, refresh, mutate };
}
