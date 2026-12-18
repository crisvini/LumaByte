import type { Device, GroupMember, MixedRgbAggregation, PeripheralRegistration, RgbColor } from './contracts.js';

export interface RgbMemberState {
  readonly member: GroupMember;
  readonly supportsRgb: boolean;
  readonly availability: 'online' | 'offline' | 'unknown';
  /** Must come from a physical observation. An acknowledgement is not an observation. */
  readonly observedColor: RgbColor | null;
}

export function mixedRgbMemberStates(
  members: readonly GroupMember[],
  devices: readonly Device[],
  peripherals: readonly PeripheralRegistration[],
): readonly RgbMemberState[] {
  return members.map(member => {
    if (member.type === 'lamp') {
      const device = devices.find(item => item.id === member.id);
      return {
        member,
        supportsRgb: device?.capabilities.modes.includes('colour') ?? false,
        availability: device?.availability ?? 'unknown',
        observedColor: device?.state?.mode === 'colour' ? device.state.color : null,
      };
    }
    const peripheral = peripherals.find(item => item.id === member.id);
    const rgb = peripheral?.capabilities.rgb;
    return {
      member,
      supportsRgb: Boolean(rgb?.temporary && (rgb.supportedColors.length > 0 || rgb.supportedRange)),
      availability: peripheral?.availability ?? 'unknown',
      // Peripheral contracts deliberately expose no current color readback.
      observedColor: null,
    };
  });
}

function sameColor(left: RgbColor, right: RgbColor): boolean {
  return left.red === right.red && left.green === right.green && left.blue === right.blue;
}

export function aggregateMixedRgbState(members: readonly RgbMemberState[]): MixedRgbAggregation {
  const unsupportedMembers = members.filter(member => !member.supportsRgb).map(member => member.member);
  const applicable = members.filter(member => member.supportsRgb);
  const offlineMembers = applicable.filter(member => member.availability === 'offline').map(member => member.member);
  if (applicable.length === 0) {
    return { status: 'not-applicable', unsupportedMembers, offlineMembers };
  }
  if (applicable.every(member => member.availability === 'offline')) {
    return { status: 'unavailable', unsupportedMembers, offlineMembers };
  }

  const observed = applicable.flatMap(member => member.observedColor ? [member.observedColor] : []);
  const first = observed[0];
  if (first && observed.some(color => !sameColor(first, color))) {
    return { status: 'mixed', unsupportedMembers, offlineMembers };
  }
  if (applicable.some(member => member.availability !== 'online' || member.observedColor === null) || !first) {
    return { status: 'unknown', unsupportedMembers, offlineMembers };
  }
  return { status: 'uniform', color: first, unsupportedMembers, offlineMembers };
}
