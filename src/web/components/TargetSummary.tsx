import { Card, Tag } from 'antd';
import { aggregateLightingState } from '../../shared/aggregate-state.js';
import type { AggregateAttribute, AggregateLightingState, CommandTarget, Device, Group, RgbColor } from '../../shared/contracts.js';
import { formatHexColor, resolveTargetDevices } from '../lighting.js';

function statusColor(status: string): string | undefined {
  if (status === 'mixed') return 'warning';
  if (status === 'unavailable') return 'error';
  if (status === 'all-on') return 'success';
  return undefined;
}

function powerValue(aggregate: AggregateLightingState['power']): string {
  if (aggregate.status === 'all-on') return 'On';
  if (aggregate.status === 'all-off') return 'Off';
  if (aggregate.status === 'mixed') return 'Mixed';
  return aggregate.status === 'unknown' ? 'Unknown' : 'Unavailable';
}

function attributeValue<T>(attribute: AggregateAttribute<T>, format: (value: T) => string): string {
  if (attribute.status === 'uniform') return format(attribute.value);
  if (attribute.status === 'not-applicable') return 'Not applicable';
  return attribute.status === 'unknown' ? 'Unknown' : attribute.status === 'unavailable' ? 'Unavailable' : 'Mixed';
}

function colorValue(value: RgbColor): string {
  return `${formatHexColor(value)} · RGB ${value.red}, ${value.green}, ${value.blue}`;
}

function modeValue(mode: 'white' | 'colour'): string {
  return mode === 'white' ? 'White mode' : 'Color mode';
}

function targetLabel(target: CommandTarget | null, devices: readonly Device[], groups: readonly Group[]): string {
  if (target === null) return 'No target selected';
  if (target.type === 'all') return 'All Lights';
  if (target.type === 'device') return devices.find(device => device.id === target.deviceId)?.name ?? 'Unavailable device';
  if (target.type === 'group') return groups.find(group => group.id === target.groupId)?.name ?? 'Unavailable group';
  return `${target.deviceIds.length} selected lights`;
}

function AttributeRow<T>({ label, status, value }: { readonly label: string; readonly status: string; readonly value: T }) {
  return (
    <div className="target-attribute" data-attribute={label.toLowerCase().replaceAll(' ', '-')}>
      <span className="target-attribute-name">{label}</span>
      <Tag color={statusColor(status)}>{value as string}</Tag>
    </div>
  );
}

export interface TargetSummaryProps {
  readonly target: CommandTarget | null;
  readonly devices: readonly Device[];
  readonly groups: readonly Group[];
}

export function TargetSummary({ target, devices, groups }: TargetSummaryProps) {
  const members = resolveTargetDevices(target, devices, groups);
  const knownMembers = members.filter(device => device.availability === 'online' && device.state !== null);
  const incompleteCount = members.length - knownMembers.length;
  const aggregateMembers = incompleteCount > 0 && knownMembers.length > 0 ? knownMembers : members;
  const aggregate = aggregateLightingState(aggregateMembers);
  const isPartialView = aggregateMembers.length !== members.length && members.length > 0;

  return (
    <Card className="target-summary" size="small" role="group" aria-label="Target state summary">
      <div className="target-summary-heading">
        <div>
          <span className="target-summary-eyebrow">CONFIRMED STATE</span>
          <h3>{targetLabel(target, devices, groups)}</h3>
        </div>
        <span className="target-member-count">{members.length} {members.length === 1 ? 'member' : 'members'}</span>
      </div>
      {members.length === 0 ? (
        <p className="target-summary-empty">Choose a registered device, group, selection, or all lights.</p>
      ) : (
        <>
          {isPartialView && <p className="target-summary-note">Values below reflect {knownMembers.length} online member{knownMembers.length === 1 ? '' : 's'}; {incompleteCount} unavailable or unknown.</p>}
          <div className="target-attributes">
            <AttributeRow label="Power" status={aggregate.power.status} value={powerValue(aggregate.power)} />
            <AttributeRow label="Mode" status={aggregate.mode.status} value={attributeValue(aggregate.mode, modeValue)} />
            <AttributeRow label="Color" status={aggregate.color.status} value={attributeValue(aggregate.color, colorValue)} />
            <AttributeRow label="Brightness" status={aggregate.brightness.status} value={attributeValue(aggregate.brightness, value => `${Math.round(value / 10)}%`)} />
            <AttributeRow label="Relative temperature" status={aggregate.temperature.status} value={attributeValue(aggregate.temperature, value => `${value} / 1000`)} />
          </div>
          {members.some(device => device.availability === 'offline') && <div className="offline-summary">Offline members remain part of commands and report their own outcomes.</div>}
        </>
      )}
    </Card>
  );
}
