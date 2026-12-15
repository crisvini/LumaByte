export type LightingMode = 'white' | 'colour';

export type DeviceAvailability = 'online' | 'offline' | 'unknown';

export interface NumericRange {
  readonly minimum: number;
  readonly maximum: number;
  readonly step: number;
}

export interface DeviceCapabilities {
  readonly power: boolean;
  readonly modes: readonly LightingMode[];
  readonly white: {
    readonly brightness: NumericRange;
    readonly temperature: NumericRange & { readonly unit: 'relative' };
  };
  readonly color: {
    readonly brightness: NumericRange;
    readonly red: NumericRange;
    readonly green: NumericRange;
    readonly blue: NumericRange;
  };
}

export interface RgbColor {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
}

export type LightingState =
  | {
      readonly power: boolean;
      readonly mode: 'white';
      readonly brightness: number;
      readonly temperature: number;
    }
  | {
      readonly power: boolean;
      readonly mode: 'colour';
      readonly color: RgbColor;
      readonly brightness: number;
    };

export type LightingCommand =
  | { readonly type: 'power'; readonly value: boolean }
  | { readonly type: 'color'; readonly color: RgbColor }
  | { readonly type: 'brightness'; readonly percent: number }
  | { readonly type: 'mode'; readonly value: LightingMode }
  | { readonly type: 'temperature'; readonly value: number };

export interface ApplyLightingStateCommand {
  readonly type: 'apply-state';
  readonly state: LightingState;
}

export type DeviceCommand = LightingCommand | ApplyLightingStateCommand;

export type LightingCommandRequest = LightingCommand | { readonly type: 'preset'; readonly presetId: string };

export interface Device {
  readonly id: string;
  readonly name: string;
  readonly model: string;
  readonly availability: DeviceAvailability;
  readonly capabilities: DeviceCapabilities;
  readonly state: LightingState | null;
  readonly lastSeenAt?: string;
}

export type AggregateAttribute<T> =
  | { readonly status: 'uniform'; readonly value: T }
  | { readonly status: 'mixed' | 'unknown' | 'unavailable' | 'not-applicable' };

export type AggregatePowerState =
  | { readonly status: 'all-on' | 'all-off' | 'mixed' | 'unknown' | 'unavailable' };

export interface AggregateLightingState {
  readonly deviceCount: number;
  readonly power: AggregatePowerState;
  readonly mode: AggregateAttribute<LightingMode>;
  readonly color: AggregateAttribute<RgbColor>;
  readonly brightness: AggregateAttribute<number>;
  readonly temperature: AggregateAttribute<number>;
}

export interface Group {
  readonly id: string;
  readonly name: string;
  readonly deviceIds: readonly string[];
}

export interface Preferences {
  readonly favoriteDeviceIds: readonly string[];
}

export type PresetCategory = 'preset' | 'favorite';

export interface Preset {
  readonly id: string;
  readonly name: string;
  readonly category: PresetCategory;
  readonly state: LightingState;
}

export type CommandTarget =
  | { readonly type: 'device'; readonly deviceId: string }
  | { readonly type: 'group'; readonly groupId: string }
  | { readonly type: 'selection'; readonly deviceIds: readonly string[] }
  | { readonly type: 'all' };

export type CommandMemberStatus = 'requested' | 'pending' | 'confirmed' | 'unavailable' | 'unsupported' | 'superseded' | 'failed';

export interface CommandMemberResult {
  readonly deviceId: string;
  readonly status: CommandMemberStatus;
  readonly message?: string;
}

export interface CommandResult {
  readonly commandId: string;
  readonly target: CommandTarget;
  readonly status: CommandMemberStatus | 'partial';
  readonly results: readonly CommandMemberResult[];
}
