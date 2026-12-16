import { useId, type CSSProperties } from 'react';
import type { DeviceAvailability, LightingState } from '../../shared/contracts.js';

export interface BulbVisualProps {
  readonly state: LightingState | null;
  readonly availability: DeviceAvailability;
  readonly preview?: boolean;
  readonly pending?: boolean;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function whiteColor(temperature: number): string {
  const ratio = clamp(temperature, 0, 1000) / 1000;
  const warm = [255, 190, 120];
  const cool = [207, 225, 255];
  const channels = warm.map((channel, index) => Math.round(channel + ((cool[index] ?? channel) - channel) * ratio));
  return `rgb(${channels.join(' ')})`;
}

export function BulbVisual({ state, availability, preview = false, pending = false }: BulbVisualProps) {
  const id = useId().replaceAll(':', '');
  const confirmed = availability === 'online' && state?.power === true;
  const color = confirmed && state
    ? state.mode === 'colour'
      ? `rgb(${state.color.red} ${state.color.green} ${state.color.blue})`
      : whiteColor(state.temperature)
    : '#303238';
  const brightness = confirmed && state ? clamp(state.brightness / 1000, 0, 1) : 0;
  const style = {
    '--bulb-color': color,
    '--bulb-intensity': String(brightness),
  } as CSSProperties;

  return (
    <svg
      className="bulb-visual"
      viewBox="0 0 120 140"
      role="img"
      aria-label={`${confirmed ? 'Confirmed light' : 'Neutral light'} visual${preview ? ', preview adjustment' : ''}${pending ? ', command pending' : ''}`}
      data-lighting={confirmed ? 'confirmed' : 'neutral'}
      data-preview={preview ? 'true' : undefined}
      data-pending={pending ? 'true' : undefined}
      style={style}
    >
      <defs>
        <linearGradient id={`${id}-glass`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.62" />
          <stop offset="36%" stopColor="var(--bulb-color)" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#08090b" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id={`${id}-metal`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#c7c9d0" />
          <stop offset="38%" stopColor="#565961" />
          <stop offset="100%" stopColor="#202226" />
        </linearGradient>
        <filter id={`${id}-soft`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="8" />
        </filter>
      </defs>
      <ellipse className="bulb-halo" cx="60" cy="63" rx="48" ry="44" fill="var(--bulb-color)" filter={`url(#${id}-soft)`} />
      <path
        className="bulb-glass"
        d="M60 10c-22 0-39 17-39 39 0 15 7 25 17 36 4 5 6 9 6 15h32c0-6 2-10 6-15 10-11 17-21 17-36 0-22-17-39-39-39Z"
        fill={`url(#${id}-glass)`}
      />
      <path className="bulb-inner-glow" d="M42 73c-7-8-11-15-11-25 0-15 11-27 26-30-7 11-9 31-4 48 3 9 8 17 15 24H47c0-7-1-12-5-17Z" fill="var(--bulb-color)" />
      <path className="bulb-specular" d="M38 30c5-8 12-12 21-13M34 43c0-3 1-5 2-7" fill="none" stroke="#fff" strokeLinecap="round" strokeOpacity="0.78" strokeWidth="3" />
      <path d="M44 99h32v18H44z" fill={`url(#${id}-metal)`} />
      <path d="M43 104h34M44 110h32M46 116h28" fill="none" stroke="#111216" strokeOpacity="0.8" strokeWidth="2" />
      <path d="M48 120h24v5c0 3-2 5-5 5H53c-3 0-5-2-5-5v-5Z" fill="#41434a" />
      {preview && <ellipse className="bulb-preview-ring" cx="60" cy="62" rx="53" ry="51" fill="none" stroke="#e4e4e7" strokeDasharray="3 5" strokeWidth="1.5" />}
      {pending && <path className="bulb-pending-mark" d="M87 21h12" stroke="#64d2ff" strokeLinecap="round" strokeWidth="2" />}
    </svg>
  );
}
