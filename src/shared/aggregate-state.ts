import type {
  AggregateAttribute,
  AggregateLightingState,
  AggregatePowerState,
  Device,
  LightingMode,
  RgbColor,
} from './contracts.js';

function aggregateValue<T>(values: readonly T[], equal: (left: T, right: T) => boolean = Object.is): AggregateAttribute<T> {
  if (values.length === 0) return { status: 'unknown' };
  const first = values[0];
  if (first === undefined) return { status: 'unknown' };
  return values.every(value => equal(first, value))
    ? { status: 'uniform', value: first }
    : { status: 'mixed' };
}

function aggregatePower(devices: readonly Device[]): AggregatePowerState {
  if (devices.length === 0) return { status: 'unknown' };
  if (devices.some(device => device.availability === 'offline')) return { status: 'unavailable' };
  if (devices.some(device => device.availability === 'unknown' || device.state === null)) return { status: 'unknown' };

  const values = devices.map(device => device.state!.power);
  if (values.every(Boolean)) return { status: 'all-on' };
  if (values.every(value => !value)) return { status: 'all-off' };
  return { status: 'mixed' };
}

function unknownOrUnavailable(devices: readonly Device[]): 'unknown' | 'unavailable' | undefined {
  if (devices.some(device => device.availability === 'offline')) return 'unavailable';
  if (devices.some(device => device.availability === 'unknown' || device.state === null)) return 'unknown';
  return undefined;
}

function unavailableAttributes<T>(status: 'unknown' | 'unavailable'): AggregateAttribute<T> {
  return { status };
}

function sameColor(left: RgbColor, right: RgbColor): boolean {
  return left.red === right.red && left.green === right.green && left.blue === right.blue;
}

export function aggregateLightingState(devices: readonly Device[]): AggregateLightingState {
  const unavailable = unknownOrUnavailable(devices);
  if (unavailable) {
    return {
      deviceCount: devices.length,
      power: { status: unavailable },
      mode: unavailableAttributes<LightingMode>(unavailable),
      color: unavailableAttributes<RgbColor>(unavailable),
      brightness: unavailableAttributes<number>(unavailable),
      temperature: unavailableAttributes<number>(unavailable),
    };
  }

  if (devices.length === 0) {
    return {
      deviceCount: 0,
      power: { status: 'unknown' },
      mode: { status: 'unknown' },
      color: { status: 'unknown' },
      brightness: { status: 'unknown' },
      temperature: { status: 'unknown' },
    };
  }

  const states = devices.map(device => device.state!);
  const mode = aggregateValue(states.map(state => state.mode));
  const sameMode = mode.status === 'uniform';
  let color: AggregateAttribute<RgbColor>;
  let brightness: AggregateAttribute<number>;
  let temperature: AggregateAttribute<number>;

  if (!sameMode) {
    color = { status: 'not-applicable' };
    brightness = { status: 'not-applicable' };
    temperature = { status: 'not-applicable' };
  } else if (mode.value === 'white') {
    color = { status: 'not-applicable' };
    brightness = aggregateValue(states.map(state => state.mode === 'white' ? state.brightness : 0));
    temperature = aggregateValue(states.map(state => state.mode === 'white' ? state.temperature : 0));
  } else {
    color = aggregateValue(states.flatMap(state => state.mode === 'colour' ? [state.color] : []), sameColor);
    brightness = aggregateValue(states.map(state => state.mode === 'colour' ? state.brightness : 0));
    temperature = { status: 'not-applicable' };
  }

  return {
    deviceCount: devices.length,
    power: aggregatePower(devices),
    mode,
    color,
    brightness,
    temperature,
  };
}
