import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardLightingConfiguration, MixedCommandResult, RgbColor } from '../shared/contracts.js';
import { ApiRequestError, lumabyteApi, type HealthResponse, type LumabyteApi, type StateResponse } from './api.js';
import { keyboardActivity, keyboardConnected, keyboardSupportsColor, type KeyboardActivity } from './keyboard.js';

export interface LumabyteViewState {
  readonly snapshot: StateResponse | null;
  readonly health: HealthResponse | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly refresh: () => Promise<void>;
  readonly mutate: <T>(operation: (api: LumabyteApi) => Promise<T>) => Promise<T>;
  readonly keyboardCommands: ReadonlyMap<string, KeyboardActivity>;
  readonly keyboardStateStale: boolean;
  readonly submittingKeyboards: ReadonlySet<string>;
  readonly submitKeyboardColor: (id: string, color: RgbColor) => Promise<void>;
  readonly submitKeyboardLighting: (id: string, configuration: KeyboardLightingConfiguration) => Promise<void>;
  readonly cancelKeyboardColor: (id: string) => Promise<void>;
}

interface KeyboardAcceptance {
  readonly bootId: string;
  readonly revision: number;
  readonly operation: MixedCommandResult;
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
  const [acceptances, setAcceptances] = useState<ReadonlyMap<string, KeyboardAcceptance>>(() => new Map());
  const [submittingKeyboards, setSubmittingKeyboards] = useState<ReadonlySet<string>>(() => new Set());
  const [olderSnapshotReceived, setOlderSnapshotReceived] = useState(false);
  const keyboardLocks = useRef(new Set<string>());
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
        setOlderSnapshotReceived(snapshotRef.current?.bootId === next.bootId && snapshotRef.current.revision > next.revision);
        if (isNewerSnapshot(snapshotRef.current, next)) {
          snapshotRef.current = next;
          setSnapshot(next);
          setAcceptances(current => current.size === 0 ? current : new Map([...current].filter(([, accepted]) =>
            accepted.bootId === next.bootId && accepted.revision >= next.revision)));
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

  const keyboardCommands = useMemo(() => {
    const commands = snapshot?.peripheralCommands ?? [];
    const known = new Set(commands.map(command => command.operationId));
    const accepted = [...acceptances.values()].filter(item =>
      item.bootId === snapshot?.bootId && !known.has(item.operation.operationId));
    return keyboardActivity([...commands, ...accepted.map(item => item.operation)]);
  }, [snapshot, acceptances]);
  const keyboardStateStale = Boolean(error) || olderSnapshotReceived;

  const submitKeyboardColor = useCallback(async (id: string, color: RgbColor): Promise<void> => {
    const current = snapshotRef.current;
    const keyboard = current?.peripherals.find(item => item.id === id);
    if (keyboardLocks.current.has(id) || (keyboardCommands.get(id)?.active && !current?.peripheralSubsystem.sustainedRgb)) return;
    if (!current || keyboardStateStale || !keyboard || !keyboardConnected(keyboard)) {
      throw new ApiRequestError(0, 'peripheral_unavailable', 'Wait for the keyboard to reconnect before applying a color.');
    }
    if (!keyboardSupportsColor(keyboard, color)) {
      throw new ApiRequestError(0, 'unsupported_color', 'This keyboard does not support the selected color.');
    }

    keyboardLocks.current.add(id);
    setSubmittingKeyboards(new Set(keyboardLocks.current));
    try {
      await mutate(async client => {
        const { result } = await client.sendKeyboardColor(id, color);
        const latest = snapshotRef.current;
        if (latest?.bootId === current.bootId) {
          setAcceptances(previous => new Map(previous).set(id, {
            bootId: current.bootId, revision: latest.revision, operation: result,
          }));
        }
      });
    } catch (requestError) {
      // A lost HTTP response can leave an accepted operation in the server history.
      await inFlight.current;
      await refresh();
      throw requestError;
    } finally {
      keyboardLocks.current.delete(id);
      setSubmittingKeyboards(new Set(keyboardLocks.current));
    }
  }, [keyboardStateStale, keyboardCommands, mutate, refresh]);

  const cancelKeyboardColor = useCallback(async (id: string): Promise<void> => {
    const activity = keyboardCommands.get(id);
    const session = snapshotRef.current?.activeKeyboardLightingSessions.find(item => item.keyboardId === id);
    const operationId = session?.operationId ?? (activity?.active ? activity.operation.operationId : undefined);
    if (!operationId) return;
    await mutate(client => client.cancelKeyboardCommand(operationId));
  }, [keyboardCommands, mutate]);

  const submitKeyboardLighting = useCallback(async (id: string, configuration: KeyboardLightingConfiguration): Promise<void> => {
    const current = snapshotRef.current;
    const keyboard = current?.peripherals.find(item => item.id === id);
    if (keyboardLocks.current.has(id)) return;
    if (!current || keyboardStateStale || !keyboard || !keyboardConnected(keyboard) ||
        !current.peripheralSubsystem.sustainedRgb || keyboard.capabilities.softwareEffects === undefined) {
      throw new ApiRequestError(0, 'peripheral_unavailable', 'Software lighting effects require a connected, qualified keyboard.');
    }

    keyboardLocks.current.add(id);
    setSubmittingKeyboards(new Set(keyboardLocks.current));
    try {
      await mutate(async client => {
        const { result } = await client.applyKeyboardLighting(id, configuration);
        const latest = snapshotRef.current;
        if (latest?.bootId === current.bootId) {
          setAcceptances(previous => new Map(previous).set(id, {
            bootId: current.bootId, revision: latest.revision, operation: result,
          }));
        }
      });
    } catch (requestError) {
      await inFlight.current;
      await refresh();
      throw requestError;
    } finally {
      keyboardLocks.current.delete(id);
      setSubmittingKeyboards(new Set(keyboardLocks.current));
    }
  }, [keyboardStateStale, mutate, refresh]);

  return { snapshot, health, loading, error, refresh, mutate, keyboardCommands, keyboardStateStale, submittingKeyboards, submitKeyboardColor, submitKeyboardLighting, cancelKeyboardColor };
}
