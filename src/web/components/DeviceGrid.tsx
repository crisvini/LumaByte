import type { Device } from '../../shared/contracts.js';
import { DeviceCard } from './DeviceCard.js';

export interface DeviceGridProps {
  readonly devices: readonly Device[];
  readonly favoriteIds: readonly string[];
  readonly pendingDeviceIds?: ReadonlySet<string>;
  readonly selectedDeviceId?: string | null;
  readonly onOpenControls: (deviceId: string) => void;
  readonly onToggleFavorite: (deviceId: string) => void;
}

export function DeviceGrid({ devices, favoriteIds, pendingDeviceIds, selectedDeviceId, onOpenControls, onToggleFavorite }: DeviceGridProps) {
  return (
    <div className="device-grid">
      {devices.map(device => (
        <DeviceCard
          key={device.id}
          device={device}
          favorite={favoriteIds.includes(device.id)}
          pending={pendingDeviceIds?.has(device.id) ?? false}
          selected={selectedDeviceId === device.id}
          onOpenControls={onOpenControls}
          onToggleFavorite={onToggleFavorite}
        />
      ))}
    </div>
  );
}
