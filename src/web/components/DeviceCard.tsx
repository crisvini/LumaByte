import { ControlOutlined, HeartFilled, HeartOutlined } from '@ant-design/icons';
import { Button, Card, Tag } from 'antd';
import type { Device } from '../../shared/contracts.js';
import { BulbVisual } from './BulbVisual.js';

export interface DeviceCardProps {
  readonly device: Device;
  readonly favorite: boolean;
  readonly pending?: boolean;
  readonly selected?: boolean;
  readonly onOpenControls: (deviceId: string) => void;
  readonly onToggleFavorite: (deviceId: string) => void;
}

function brightnessPercent(device: Device): number | null {
  if (!device.state) return null;
  return Math.round(device.state.brightness / 10);
}

function availabilityTag(device: Device) {
  if (device.availability === 'online') return <Tag color="success">Online</Tag>;
  if (device.availability === 'offline') return <Tag color="error">Offline</Tag>;
  return <Tag color="default">Unknown</Tag>;
}

export function DeviceCard({ device, favorite, pending = false, selected = false, onOpenControls, onToggleFavorite }: DeviceCardProps) {
  const state = device.state;
  const mode = state ? (state.mode === 'colour' ? 'Color' : 'White') : 'Unknown mode';
  const brightness = brightnessPercent(device);
  const rgbText = state?.mode === 'colour'
    ? `RGB ${state.color.red}, ${state.color.green}, ${state.color.blue}`
    : state?.mode === 'white'
      ? `Relative temperature ${state.temperature}`
      : 'Color and brightness unknown';

  return (
    <article className={`device-card-shell${selected ? ' is-selected' : ''}`} aria-label={device.name}>
      <Card className="device-card">
        <div className="device-card-topline">
          <div className="device-card-heading">
            <h3>{device.name}</h3>
            <span className="device-model">{device.model}</span>
          </div>
          <Button
            className="favorite-button"
            type="text"
            icon={favorite ? <HeartFilled aria-hidden="true" /> : <HeartOutlined aria-hidden="true" />}
            aria-label={`${favorite ? 'Remove' : 'Add'} ${device.name} ${favorite ? 'from' : 'to'} favorites`}
            onClick={() => onToggleFavorite(device.id)}
          />
        </div>
        <div className="device-card-visual-row">
          <BulbVisual state={state} availability={device.availability} pending={pending} />
          <div className="device-card-state">
            {availabilityTag(device)}
            <Tag>{mode}</Tag>
            {pending && <Tag color="processing">Pending</Tag>}
            {state && <span className="device-power-state">{state.power ? 'Powered on' : 'Powered off'}</span>}
          </div>
        </div>
        <div className="device-card-metrics">
          <span>{rgbText}</span>
          <span>{brightness === null ? 'Brightness unknown' : `${brightness}%`}</span>
        </div>
        <Button
          className="device-controls-button"
          icon={<ControlOutlined aria-hidden="true" />}
          onClick={() => onOpenControls(device.id)}
          aria-label={`Open controls for ${device.name}`}
        >
          Controls
        </Button>
      </Card>
    </article>
  );
}
