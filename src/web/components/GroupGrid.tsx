import { ControlOutlined, TeamOutlined } from '@ant-design/icons';
import { Button, Card, Tag } from 'antd';
import type { Device, Group, GroupMember, PeripheralRegistration } from '../../shared/contracts.js';

function groupMembers(group: Group): readonly GroupMember[] {
  return group.members ?? group.deviceIds.map(id => ({ type: 'lamp' as const, id }));
}

function statusColor(status: string): string | undefined {
  if (status === 'online' || status === 'connected') return 'success';
  if (status === 'offline' || status === 'disconnected' || status === 'unavailable') return 'error';
  if (status === 'unsupported') return 'warning';
  return undefined;
}

export function GroupGrid({
  groups, devices, keyboards, onOpenControls,
}: {
  readonly groups: readonly Group[];
  readonly devices: readonly Device[];
  readonly keyboards: readonly PeripheralRegistration[];
  readonly onOpenControls: (groupId: string) => void;
}) {
  return (
    <div className="group-grid">
      {groups.map(group => (
        <article className="group-card-shell" aria-label={group.name} key={group.id}>
          <Card className="group-card">
            <span className="group-card-icon" aria-hidden="true"><TeamOutlined /></span>
            <div className="group-card-heading">
              <h3>{group.name}</h3>
              <Tag>{groupMembers(group).length} {groupMembers(group).length === 1 ? 'member' : 'members'}</Tag>
            </div>
            <div className="group-card-members" role="list" aria-label={`${group.name} members`}>
              {groupMembers(group).map(member => {
                const device: Device | undefined = member.type === 'lamp' ? devices.find(item => item.id === member.id) : undefined;
                const keyboard: PeripheralRegistration | undefined = member.type === 'keyboard' ? keyboards.find(item => item.id === member.id) : undefined;
                const name = device?.name ?? keyboard?.name ?? (member.type === 'lamp' ? 'Unavailable lamp' : 'Unavailable keyboard');
                const connection = device?.availability ?? keyboard?.connectionState ?? 'unavailable';
                return <div className="group-card-member" role="listitem" aria-label={`${name}, ${member.type}, ${connection}`} key={`${member.type}:${member.id}`}>
                  <span className="group-card-member-name">{name}</span>
                  <Tag>{member.type === 'lamp' ? 'Lamp' : 'Keyboard'}</Tag>
                  <Tag color={statusColor(connection)}>{connection}</Tag>
                </div>;
              })}
            </div>
            <Button icon={<ControlOutlined aria-hidden="true" />} onClick={() => onOpenControls(group.id)} aria-label={`Open controls for ${group.name}`}>
              Controls
            </Button>
          </Card>
        </article>
      ))}
    </div>
  );
}
