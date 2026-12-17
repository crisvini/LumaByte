import type { MixedCommandResult, MixedMemberResult, MixedMemberStatus, PeripheralRegistration, RgbColor } from '../shared/contracts.js';

export const keyboardStatusLabels: Readonly<Record<MixedMemberStatus, string>> = {
  requested: 'Requested',
  pending: 'Pending',
  transmitting: 'Transmitting',
  confirmed: 'Confirmed',
  acknowledged: 'Acknowledged',
  failed: 'Failed',
  superseded: 'Superseded',
  unavailable: 'Unavailable',
  unsupported: 'Unsupported',
};

export const keyboardConnectionLabels: Readonly<Record<PeripheralRegistration['connectionState'], string>> = {
  connected: 'Connected',
  disconnected: 'Disconnected',
  discovering: 'Discovering',
  unavailable: 'Unavailable',
  unsupported: 'Unsupported',
};

export function activeKeyboardStatus(status: MixedMemberStatus): boolean {
  return status === 'requested' || status === 'pending' || status === 'transmitting';
}

export function keyboardConnected(keyboard: PeripheralRegistration): boolean {
  return keyboard.connectionState === 'connected' && keyboard.availability === 'online';
}

export function sameRgb(left: RgbColor, right: RgbColor): boolean {
  return left.red === right.red && left.green === right.green && left.blue === right.blue;
}

export function keyboardSupportsColor(keyboard: PeripheralRegistration, color: RgbColor): boolean {
  return keyboard.capabilities.rgb.temporary && color.red === 254 && color.green === 0 && color.blue === 0 &&
    keyboard.capabilities.rgb.supportedColors.some(supported => sameRgb(supported, color));
}

export interface KeyboardActivity {
  readonly operation: MixedCommandResult;
  readonly result: MixedMemberResult;
  readonly active: boolean;
}

export function keyboardActivity(commands: readonly MixedCommandResult[]): ReadonlyMap<string, KeyboardActivity> {
  const activity = new Map<string, KeyboardActivity>();
  for (const operation of commands) {
    for (const result of operation.members) {
      if (result.member.type !== 'keyboard') continue;
      const id = result.member.id;
      const active = activeKeyboardStatus(result.status) || (activity.get(id)?.active ?? false);
      activity.set(id, { operation, result, active });
    }
  }
  return activity;
}
