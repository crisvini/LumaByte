import { UsbOutlined } from '@ant-design/icons';
import { Alert, Badge, Button, Card, Empty, Skeleton, Tag, Typography } from 'antd';
import { useRef, useState } from 'react';
import type { PeripheralCapabilities, PeripheralDiscoveryCandidate, PeripheralRegistration, PeripheralSubsystemStatus } from '../../shared/contracts.js';
import type { DeviceCreateRequest } from '../api.js';
import { keyboardConnectionLabels, keyboardStatusLabels, type KeyboardActivity } from '../keyboard.js';
import { formatHexColor } from '../lighting.js';
import { PeripheralDialog, type PeripheralDialogAction } from './PeripheralDialog.js';

export function KeyboardConnection({ keyboard }: { readonly keyboard: PeripheralRegistration }) {
  const status = keyboard.connectionState;
  return <Badge status={status === 'connected' ? 'success' : status === 'discovering' ? 'processing' : 'default'} text={keyboardConnectionLabels[status]} />;
}

function CapabilityTags({ capabilities }: { readonly capabilities: PeripheralCapabilities }) {
  const hasRgb = capabilities.rgb.supportedColors.length > 0 || Boolean(capabilities.rgb.supportedRange);
  const range = capabilities.rgb.supportedRange;
  return (
    <div className="peripheral-capabilities" aria-label="Supported capabilities">
      <Tag variant="filled">{hasRgb ? capabilities.rgb.sustained ? 'Sustained RGB' : 'Temporary RGB' : 'No supported RGB colors'}</Tag>
      {range && <Tag>{`${range.minimum}–${range.maximum} per channel${range.blackSupported ? '' : '; black unavailable'}`}</Tag>}
      {capabilities.rgb.supportedColors.map(color => <Tag key={formatHexColor(color)} className="hex-input">{formatHexColor(color)}</Tag>)}
    </div>
  );
}

interface PeripheralGridProps {
  readonly loading: boolean;
  readonly ready: boolean;
  readonly status: PeripheralSubsystemStatus;
  readonly blocked?: string;
  readonly keyboards: readonly PeripheralRegistration[];
  readonly candidates: readonly PeripheralDiscoveryCandidate[];
  readonly activity: ReadonlyMap<string, KeyboardActivity>;
  readonly selectedId: string | null;
  readonly onOpenControls: (id: string) => void;
  readonly onRegister: (data: DeviceCreateRequest) => Promise<unknown>;
  readonly onRename: (id: string, name: string) => Promise<unknown>;
  readonly onRemove: (id: string) => Promise<unknown>;
}

export function PeripheralGrid({ loading, ready, status, blocked, keyboards, candidates, activity, selectedId, onOpenControls, onRegister, onRename, onRemove }: PeripheralGridProps) {
  const [dialog, setDialog] = useState<{ readonly action: PeripheralDialogAction; readonly candidateId?: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dialogTrigger = useRef<HTMLElement>(null);
  const openDialog = (trigger: HTMLElement, action: PeripheralDialogAction, candidateId?: string) => {
    dialogTrigger.current = trigger;
    setDialog({ action, candidateId });
  };
  const candidateExpired = dialog?.candidateId !== undefined && !candidates.some(item => item.id === dialog.candidateId);
  const alertType = status.state === 'hid-access-unavailable' || status.state === 'hardware-communication-failure' ? 'error'
    : status.state === 'no-compatible-keyboard' || status.state === 'keyboard-registered-disconnected' ? 'warning'
      : status.state === 'keyboard-discovered' || status.state === 'keyboard-registered-connected' ? 'success'
        : status.state === 'disabled' ? 'info' : 'info';

  return (
    <div className="peripheral-stage">
      {ready && <Alert className="peripheral-subsystem-status" showIcon type={alertType} title={status.message} />}
      <section aria-labelledby="registered-keyboards">
        <div className="stage-heading">
          <h2 id="registered-keyboards" ref={heading} tabIndex={-1} className="ant-typography">Registered keyboards</h2>
        </div>
        {loading && !ready ? (
          <div className="device-loading" role="status" aria-label="Loading keyboards"><Skeleton active paragraph={{ rows: 4 }} /></div>
        ) : !ready || keyboards.length === 0 ? (
          <Card className="empty-card"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={ready ? 'No keyboards registered yet' : 'Waiting for the local LumaByte server'} /></Card>
        ) : (
          <div className="device-grid">
            {keyboards.map(keyboard => {
              const last = activity.get(keyboard.id);
              return (
                <article key={keyboard.id} className={`device-card-shell${selectedId === keyboard.id ? ' is-selected' : ''}`} aria-label={keyboard.name}>
                  <Card className="device-card peripheral-card">
                    <div className="peripheral-card-heading">
                      <span className="group-card-icon" aria-hidden="true"><UsbOutlined /></span>
                      <div>
                        <h3>{keyboard.name}</h3>
                        <Typography.Text type="secondary">{keyboard.model}</Typography.Text>
                      </div>
                    </div>
                    <KeyboardConnection keyboard={keyboard} />
                    <CapabilityTags capabilities={keyboard.capabilities} />
                    <div className="peripheral-card-result">
                      <Typography.Text type="secondary">Last command</Typography.Text>
                      <span>{last ? keyboardStatusLabels[last.result.status] : 'No commands yet'}</span>
                    </div>
                    <div className="peripheral-actions">
                      <Button type="primary" aria-label={`Open controls for ${keyboard.name}`} onClick={() => onOpenControls(keyboard.id)}>Controls</Button>
                      <Button disabled={Boolean(blocked)} aria-label={`Rename ${keyboard.name}`} onClick={event => openDialog(event.currentTarget, {
                        title: 'Rename keyboard', actionLabel: 'Save name',
                        name: { label: 'Device name', initial: keyboard.name },
                        confirm: name => onRename(keyboard.id, name),
                      })}>Rename</Button>
                      <Button danger disabled={Boolean(blocked)} aria-label={`Remove ${keyboard.name}`} onClick={event => openDialog(event.currentTarget, {
                        title: 'Remove keyboard', actionLabel: 'Remove keyboard',
                        description: `Remove ${keyboard.name} from LumaByte?`,
                        confirm: () => onRemove(keyboard.id),
                      })}>Remove</Button>
                    </div>
                  </Card>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {ready && (
        <section aria-labelledby="discovered-keyboards">
          <div className="stage-heading">
            <h2 id="discovered-keyboards" className="ant-typography">Discovered keyboards</h2>
          </div>
          {candidates.length === 0 ? (
            <Card className="empty-card"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No supported keyboards available to register" /></Card>
          ) : (
            <div className="device-grid">
              {candidates.map(candidate => (
                <Card key={candidate.id} className="candidate-card peripheral-card" size="small">
                  <div className="peripheral-card-heading">
                    <span className="group-card-icon" aria-hidden="true"><UsbOutlined /></span>
                    <h3>{candidate.model}</h3>
                  </div>
                  <CapabilityTags capabilities={candidate.capabilities} />
                  <Button className="candidate-register" disabled={Boolean(blocked)} onClick={event => openDialog(event.currentTarget, {
                    title: 'Register keyboard', actionLabel: 'Register keyboard',
                    name: { label: 'Device name', initial: candidate.model },
                    confirm: name => onRegister({ candidateId: candidate.id, name }),
                  }, candidate.id)}>Register keyboard</Button>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}

      <PeripheralDialog
        action={dialog?.action ?? null}
        blocked={blocked ?? (candidateExpired ? 'This discovery candidate has expired. Choose a candidate from the current list.' : undefined)}
        onClose={() => setDialog(null)}
        afterClose={() => { if (!dialogTrigger.current?.isConnected) heading.current?.focus(); }}
      />
    </div>
  );
}
