import { ControlOutlined, TeamOutlined } from '@ant-design/icons';
import { Button, Card, Tag } from 'antd';
import type { Group } from '../../shared/contracts.js';

export function GroupGrid({ groups, onOpenControls }: { readonly groups: readonly Group[]; readonly onOpenControls: (groupId: string) => void }) {
  return (
    <div className="group-grid">
      {groups.map(group => (
        <article className="group-card-shell" aria-label={group.name} key={group.id}>
          <Card className="group-card">
            <span className="group-card-icon" aria-hidden="true"><TeamOutlined /></span>
            <div className="group-card-heading">
              <h3>{group.name}</h3>
              <Tag>{group.deviceIds.length} {group.deviceIds.length === 1 ? 'device' : 'devices'}</Tag>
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
