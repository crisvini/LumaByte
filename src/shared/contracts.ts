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

export interface RgbChannelRange {
  readonly minimum: number;
  readonly maximum: number;
  readonly blackSupported: boolean;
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

export type LightingCommandRequest = LightingCommand
  | { readonly type: 'preset'; readonly presetId: string }
  | { readonly type: 'rgb-preset'; readonly presetId: string };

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
  /** Complete ordered membership. */
  readonly members: readonly GroupMember[];
  /** Legacy projection containing only lamp IDs. */
  readonly deviceIds: readonly string[];
}

export type GroupMember =
  | { readonly type: 'lamp'; readonly id: string }
  | { readonly type: 'keyboard'; readonly id: string };

export type PeripheralConnectionState = 'connected' | 'disconnected' | 'discovering' | 'unavailable' | 'unsupported';

export type PeripheralSubsystemState =
  | 'disabled'
  | 'initializing'
  | 'discovery-in-progress'
  | 'no-compatible-keyboard'
  | 'keyboard-discovered'
  | 'keyboard-registered-connected'
  | 'keyboard-registered-disconnected'
  | 'hid-access-unavailable'
  | 'hardware-communication-failure';

export interface PeripheralSubsystemStatus {
  readonly state: PeripheralSubsystemState;
  readonly writesEnabled: boolean;
  readonly boundedContinuousRgb: boolean;
  readonly sustainedRgb?: boolean;
  readonly message: string;
}

export interface PeripheralCapabilities {
  readonly rgb: {
    readonly supportedColors: readonly RgbColor[];
    readonly supportedRange?: RgbChannelRange;
    readonly temporary: true;
    /** Software maintained through the shared whole-board RGB frame transport. */
    readonly sustained?: true;
  };
  /** Native firmware effects are unknown unless an exact command is qualified. */
  readonly effects: false;
  /** LumaByte-rendered effects using the qualified RGB frame transport. */
  readonly softwareEffects?: readonly KeyboardSoftwareEffect[];
  readonly softwareBrightness?: boolean;
  readonly softwareSpeed?: boolean;
  readonly brightness: false;
  readonly speed: false;
  readonly direction: false;
  readonly lightingPower: false;
}

export interface PeripheralRegistration {
  readonly id: string;
  readonly name: string;
  readonly model: string;
  readonly availability: DeviceAvailability;
  readonly connectionState: PeripheralConnectionState;
  readonly capabilities: PeripheralCapabilities;
}

/** Candidate IDs are opaque and expire when the source generation changes. */
export interface PeripheralDiscoveryCandidate {
  readonly id: string;
  readonly model: string;
  readonly capabilities: PeripheralCapabilities;
}

export interface RgbPreset {
  readonly id: string;
  readonly name: string;
  readonly color: RgbColor;
}

export type MancerEffect = 'corrugated' | 'cloud' | 'serpentine' | 'spectrum' | 'breath' | 'normal'
  | 'stars' | 'flowers' | 'roll' | 'wave' | 'cartoon' | 'rain';
export type KeyboardSoftwareEffect = MancerEffect | 'rainbow' | 'breathing' | 'pulse' | 'color-cycle' | 'sequence' | 'shimmer' | 'fire' | 'sparkle';

export interface KeyboardEffectConfiguration {
  readonly effect: KeyboardSoftwareEffect;
  readonly colors: readonly RgbColor[];
  /** Software frame scaling, expressed as 1–100 percent. */
  readonly brightnessPercent: number;
  /** Relative animation speed, expressed as 1–10. */
  readonly speed: number;
  readonly speedMultiplier?: number;
  readonly direction?: 'forward' | 'reverse';
  readonly patternSize?: number;
  readonly density?: number;
  readonly trailLength?: number;
}

export type KeyboardLightingConfiguration =
  | { readonly mode: 'static'; readonly color: RgbColor }
  | { readonly mode: 'effect'; readonly effect: KeyboardEffectConfiguration };

export interface KeyboardLightingPreset {
  readonly id: string;
  readonly name: string;
  readonly category: 'favorite' | 'preset';
  readonly configuration: KeyboardLightingConfiguration;
}

export interface KeyboardLightingSelection {
  readonly keyboardId: string;
  readonly configuration: KeyboardLightingConfiguration;
  /** Last software effect retained when a shared group color temporarily selects static mode. */
  readonly previousEffect?: KeyboardEffectConfiguration;
  readonly effectSettings?: readonly KeyboardEffectConfiguration[];
  readonly staticColor?: RgbColor;
}

export interface KeyboardLightingSessionMetrics {
  readonly frameSchedulingIntervalMs: number;
  readonly frameStartCount: number;
  readonly missedFrameSlots: number;
  readonly maximumStartLatenessMs: number;
  readonly meanFrameIntervalMs: number | null;
  readonly minimumFrameIntervalMs: number | null;
  readonly maximumFrameIntervalMs: number;
  readonly transportErrorCount: number;
}

export interface ActiveKeyboardLightingSession {
  readonly keyboardId: string;
  readonly operationId: string;
  readonly configuration: KeyboardLightingConfiguration;
  readonly status: 'starting' | 'active';
  readonly startedAt: string;
  readonly currentColor: RgbColor;
  readonly framesAcknowledged: number;
  readonly reportsAcknowledged: number;
  readonly metrics?: KeyboardLightingSessionMetrics;
}

export type PhysicalObservation<T> =
  | { readonly status: 'observed'; readonly value: T; readonly observedAt: string; readonly source: 'device-read' | 'owner-visual' }
  | { readonly status: 'unknown' | 'unavailable' };

export type MixedMemberStatus =
  | 'requested'
  | 'pending'
  | 'transmitting'
  | 'confirmed'
  | 'acknowledged'
  | 'cancelled'
  | 'failed'
  | 'superseded'
  | 'unavailable'
  | 'unsupported';

export interface MixedMemberResult {
  readonly member: GroupMember;
  readonly status: MixedMemberStatus;
  readonly requestedColor?: RgbColor;
  /** Correlated HID replies for this keyboard's temporary RGB frame, when known. */
  readonly keyboardAcknowledgedReports?: number;
  readonly keyboardFramesAcknowledged?: number;
  readonly message?: string;
  readonly observation: PhysicalObservation<RgbColor>;
}

export type RgbAggregationStatus = 'uniform' | 'mixed' | 'unknown' | 'unavailable' | 'not-applicable';

export interface MixedRgbAggregation {
  readonly status: RgbAggregationStatus;
  readonly color?: RgbColor;
  readonly unsupportedMembers: readonly GroupMember[];
  readonly offlineMembers: readonly GroupMember[];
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

export type OperationTarget = CommandTarget | { readonly type: 'keyboard'; readonly keyboardId: string };

export type CommandMemberStatus = MixedMemberStatus;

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

export type MixedCommandAction = LightingCommandRequest
  | { readonly type: 'rgb-preset'; readonly presetId: string }
  | { readonly type: 'keyboard-lighting'; readonly configuration: KeyboardLightingConfiguration };

export interface MixedCommandResult {
  readonly operationId: string;
  readonly target: OperationTarget;
  readonly action: MixedCommandAction;
  readonly status: MixedMemberStatus | 'partial';
  readonly members: readonly MixedMemberResult[];
  readonly acceptedAt: string;
}
