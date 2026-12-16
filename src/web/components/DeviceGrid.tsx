import type { Device } from '../../shared/contracts.js';
import { DeviceCard } from './DeviceCard.js';

export interface DeviceGridProps {
  readonly devices: readonly Device[];
  readonly favoriteIds: readonly string[];
  readonly favoriteMutationPending?: boolean;
  readonly pendingDeviceIds?: ReadonlySet<string>;
  readonly previewDeviceIds?: ReadonlySet<string>;
  readonly selectedDeviceId?: string | null;
  readonly selectedIds?: readonly string[];
  readonly selectionMode?: boolean;
  readonly onOpenControls: (deviceId: string) => void;
  readonly onToggleFavorite: (deviceId: string) => void;
  readonly onToggleSelection?: (deviceId: string) => void;
}

export function DeviceGrid({ devices, favoriteIds, favoriteMutationPending = false, pendingDeviceIds, previewDeviceIds, selectedDeviceId, selectedIds = [], selectionMode = false, onOpenControls, onToggleFavorite, onToggleSelection }: DeviceGridProps) {
  return (
    <div className="device-grid">
      {devices.map(device => (
        <DeviceCard
          key={device.id}
          device={device}
          favorite={favoriteIds.includes(device.id)}
          favoriteDisabled={favoriteMutationPending}
          pending={pendingDeviceIds?.has(device.id) ?? false}
          preview={previewDeviceIds?.has(device.id) ?? false}
          selected={selectedDeviceId === device.id}
          selectionMode={selectionMode}
          selectedForCommand={selectedIds.includes(device.id)}
          onOpenControls={onOpenControls}
          onToggleFavorite={onToggleFavorite}
          onToggleSelection={onToggleSelection}
        />
      ))}
    </div>
  );
}
