import { Alert, Button, Card, Input, Select, Tag } from 'antd';
import { useState } from 'react';
import { aggregateMixedRgbState, mixedRgbMemberStates } from '../../shared/mixed-rgb-state.js';
import type {
  CommandTarget,
  Device,
  Group,
  GroupMember,
  MixedCommandResult,
  MixedMemberStatus,
  PeripheralRegistration,
  RgbPreset,
} from '../../shared/contracts.js';
import type { MixedCommandAcceptance, MixedGroupCommandAction } from '../api.js';
import { formatHexColor, parseHexColor } from '../lighting.js';

type GroupTarget = Extract<CommandTarget, { readonly type: 'group' }>;

export interface MixedGroupControlsProps {
  readonly group: Group;
  readonly devices: readonly Device[];
  readonly keyboards: readonly PeripheralRegistration[];
  readonly presets: readonly RgbPreset[];
  readonly operations: readonly MixedCommandResult[];
  readonly stale: boolean;
  readonly sustainedRgb?: boolean;
  readonly onCommand: (target: GroupTarget, action: MixedGroupCommandAction) => Promise<MixedCommandAcceptance>;
}

function aggregateLabel(status: string): string {
  return status === 'not-applicable' ? 'Not applicable' : status.charAt(0).toUpperCase() + status.slice(1);
}

function aggregateColor(status: string): string | undefined {
  if (status === 'uniform') return 'success';
  if (status === 'mixed') return 'warning';
  if (status === 'unavailable') return 'error';
  return undefined;
}

function operationStatusLabel(status: MixedCommandResult['status']): string {
  return status === 'acknowledged' ? 'Acknowledged' : status.charAt(0).toUpperCase() + status.slice(1);
}

function memberStatusColor(status: MixedMemberStatus): string | undefined {
  if (status === 'confirmed') return 'success';
  if (status === 'acknowledged') return 'processing';
  if (status === 'cancelled') return 'warning';
  if (status === 'failed' || status === 'unavailable' || status === 'unsupported') return 'error';
  if (status === 'requested' || status === 'pending' || status === 'transmitting') return 'processing';
  return undefined;
}

function operationStatusColor(status: MixedCommandResult['status']): string | undefined {
  if (status === 'confirmed' || status === 'acknowledged') return 'success';
  if (status === 'cancelled') return 'warning';
  if (status === 'partial') return 'warning';
  if (status === 'failed' || status === 'unavailable' || status === 'unsupported') return 'error';
  if (status === 'requested' || status === 'pending' || status === 'transmitting') return 'processing';
  return undefined;
}

function memberIdentity(member: GroupMember): string {
  return `${member.type}:${member.id}`;
}

function memberDetails(member: GroupMember, devices: readonly Device[], keyboards: readonly PeripheralRegistration[]) {
  if (member.type === 'lamp') {
    const device = devices.find(item => item.id === member.id);
    return { name: device?.name ?? 'Removed lamp', connection: device?.availability ?? 'unavailable' };
  }
  const keyboard = keyboards.find(item => item.id === member.id);
  return { name: keyboard?.name ?? 'Removed keyboard', connection: keyboard?.connectionState ?? 'unavailable' };
}

function evidenceText(member: GroupMember, status: MixedMemberStatus): string | undefined {
  if (member.type === 'keyboard' && status === 'acknowledged') {
    return 'Protocol acknowledged; current keyboard color remains unobserved.';
  }
  if (member.type === 'lamp' && status === 'confirmed') return 'Lamp state or event confirmed.';
  return undefined;
}

function latestGroupOperation(
  groupId: string,
  operations: readonly MixedCommandResult[],
  accepted: MixedCommandResult | null,
): MixedCommandResult | undefined {
  const matches = operations.filter(operation => operation.target.type === 'group' && operation.target.groupId === groupId);
  const persisted = matches.at(-1);
  if (!accepted) return persisted;
  if (accepted.target.type !== 'group' || accepted.target.groupId !== groupId) return persisted;
  const refreshedAcceptance = matches.find(operation => operation.operationId === accepted.operationId);
  if (refreshedAcceptance) return refreshedAcceptance;
  if (!persisted || Date.parse(accepted.acceptedAt) >= Date.parse(persisted.acceptedAt)) return accepted;
  return persisted;
}

export function MixedGroupControls({ group, devices, keyboards, presets, operations, stale, sustainedRgb = false, onCommand }: MixedGroupControlsProps) {
  const [hex, setHex] = useState('#FE0000');
  const [selectedPresetId, setSelectedPresetId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acceptedOperation, setAcceptedOperation] = useState<MixedCommandResult | null>(null);
  const requestedColor = parseHexColor(hex);
  const rgbStates = mixedRgbMemberStates(group.members, devices, keyboards);
  const rgbState = aggregateMixedRgbState(rgbStates);
  const target: GroupTarget = { type: 'group', groupId: group.id };
  const latestOperation = latestGroupOperation(group.id, operations, acceptedOperation);
  const latestPreset = presets.find(preset => preset.id === selectedPresetId);
  const statusText = latestOperation ? operationStatusLabel(latestOperation.status) : 'No operation yet';

  const runCommand = async (action: MixedGroupCommandAction) => {
    setBusy(true);
    setError(null);
    try {
      const acceptance = await onCommand(target, action);
      setAcceptedOperation(acceptance.result);
    } catch {
      setError('The shared color request could not be sent to the local server.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mixed-group-control-panel">
      <div className="mixed-group-heading">
        <div>
          <span className="section-eyebrow">SHARED COLOR · INDEPENDENT EFFECTS</span>
          <h2>{group.name}</h2>
        </div>
      </div>

      <Alert
        className="mixed-temporary-note"
        type="info"
        showIcon
        title={sustainedRgb ? 'Shared static color' : 'Temporary keyboard override'}
        description={sustainedRgb ? 'The keyboard holds the shared color while connected and LumaByte is running. Each member reports its result independently.' : 'Temporary whole-board RGB is sent to each compatible keyboard. A qualified request uses at most two frames within 3,000 ms; indefinite RGB is not supported. Each lamp keeps its native color behavior, and group color never selects a keyboard effect.'}
      />

      <section className="mixed-rgb-state" aria-label="Shared RGB state">
        <div className="mixed-rgb-state-heading">
          <h3>Observed RGB state</h3>
          <Tag color={aggregateColor(rgbState.status)} className="mixed-rgb-state-value">{aggregateLabel(rgbState.status)}</Tag>
        </div>
        {rgbState.status === 'uniform' && rgbState.color && (
          <div className="mixed-rgb-observed-color"><span aria-hidden="true" style={{ backgroundColor: formatHexColor(rgbState.color) }} />{formatHexColor(rgbState.color)}</div>
        )}
        <p>Observed device state only. Requested colors and protocol acknowledgements do not establish a keyboard’s visible color.</p>
        {(rgbState.unsupportedMembers.length > 0 || rgbState.offlineMembers.length > 0) && (
          <div className="mixed-rgb-state-details">
            {rgbState.unsupportedMembers.length > 0 && <span>RGB unsupported: {rgbState.unsupportedMembers.map(member => memberDetails(member, devices, keyboards).name).join(', ')}</span>}
            {rgbState.offlineMembers.length > 0 && <span>Offline: {rgbState.offlineMembers.map(member => memberDetails(member, devices, keyboards).name).join(', ')}</span>}
          </div>
        )}
      </section>

      <section className="mixed-group-members" aria-label="Current group members">
        <div className="mixed-group-section-heading"><h3>Group members</h3><span>{group.members.length} ordered</span></div>
        <div className="mixed-group-member-list" role="list" aria-label="Current group members">
          {group.members.map(member => {
            const details = memberDetails(member, devices, keyboards);
            return <div className="mixed-group-member-row" role="listitem" aria-label={`${details.name}, ${member.type}, ${details.connection}`} key={memberIdentity(member)}>
              <span className="mixed-group-member-name">{details.name}</span>
              <Tag>{member.type === 'lamp' ? 'Lamp' : 'Keyboard'}</Tag>
              <Tag>{details.connection}</Tag>
            </div>;
          })}
        </div>
      </section>

      <section className="mixed-group-color-controls" aria-label="Shared color controls">
        <div className="mixed-group-section-heading"><h3>Apply shared color</h3><span>One request</span></div>
        <label className="control-field-label" htmlFor={`mixed-color-${group.id}`}>Choose shared color</label>
        <div className="mixed-color-input-row">
          <label className={`native-color-trigger${busy || stale ? ' is-disabled' : ''}`}>
            <input
              id={`mixed-color-${group.id}`}
              className="native-color-input"
              type="color"
              aria-label="Choose shared color"
              value={requestedColor ? formatHexColor(requestedColor) : '#FE0000'}
              disabled={busy || stale}
              onChange={event => setHex(event.currentTarget.value.toUpperCase())}
            />
            <span className="color-picker-swatch" aria-hidden="true" style={{ backgroundColor: requestedColor ? formatHexColor(requestedColor) : '#FE0000' }} />
            <span>Choose color</span>
          </label>
          <Input
            aria-label="Shared HEX color"
            maxLength={7}
            status={hex && !requestedColor ? 'error' : undefined}
            value={hex}
            disabled={busy || stale}
            onChange={event => setHex(event.currentTarget.value)}
          />
          <Button type="primary" disabled={busy || stale || !requestedColor} loading={busy} onClick={() => requestedColor && void runCommand({ type: 'color', color: { ...requestedColor } })}>
            Apply shared color
          </Button>
        </div>
        {hex.length > 0 && !requestedColor && <p className="mixed-color-validation" role="alert">Enter a six-digit HEX color.</p>}
      </section>

      <section className="mixed-group-preset-controls" aria-label="RGB preset controls">
        <div className="mixed-group-section-heading"><h3>RGB presets</h3><span>Color only</span></div>
        {presets.length === 0 ? <p className="mixed-presets-empty">No RGB presets are available.</p> : (
          <div className="mixed-preset-input-row">
            <Select
              aria-label="RGB preset"
              placeholder="Choose an RGB preset"
              value={selectedPresetId}
              options={presets.map(preset => ({ value: preset.id, label: `${preset.name} · ${formatHexColor(preset.color)}` }))}
              onChange={setSelectedPresetId}
              disabled={busy || stale}
              virtual={false}
            />
            <Button disabled={busy || stale || !latestPreset} loading={busy} onClick={() => latestPreset && void runCommand({ type: 'rgb-preset', presetId: latestPreset.id })}>
              Apply RGB preset
            </Button>
          </div>
        )}
      </section>

      {stale && <Alert className="mixed-group-error" type="warning" showIcon title="Waiting for fresh group state" description="Refresh the local state before sending another color request." />}
      {error && <Alert className="mixed-group-error" type="error" showIcon title="Shared color request failed" description={error} />}

      <section className="mixed-operation-results" aria-label="Latest mixed group operation">
        <div className="mixed-group-section-heading"><h3>Latest operation</h3><Tag color={latestOperation ? operationStatusColor(latestOperation.status) : undefined}>{statusText}</Tag></div>
        {!latestOperation ? <p className="mixed-operation-empty">Each member’s result will appear here after a request.</p> : (
          <div className="mixed-operation-member-list" role="list" aria-label="Individual operation results">
            {latestOperation.members.map(result => {
              const details = memberDetails(result.member, devices, keyboards);
              return <div className="mixed-operation-member" role="listitem" aria-label={`${details.name}, ${result.member.type}, ${result.status}`} key={memberIdentity(result.member)}>
                <div className="mixed-operation-member-heading">
                  <span>{details.name}</span>
                  <Tag>{result.member.type === 'lamp' ? 'Lamp' : 'Keyboard'}</Tag>
                  <Tag>{details.connection}</Tag>
                  <Tag color={memberStatusColor(result.status)}>{result.status === 'acknowledged' ? 'Acknowledged' : result.status.charAt(0).toUpperCase() + result.status.slice(1)}</Tag>
                </div>
                {result.requestedColor && <div className="mixed-operation-requested-color"><span aria-hidden="true" style={{ backgroundColor: formatHexColor(result.requestedColor) }} />Requested {formatHexColor(result.requestedColor)}</div>}
                {result.member.type === 'keyboard' && result.keyboardAcknowledgedReports !== undefined && <p className="mixed-operation-message">
                  Protocol acknowledgements: {result.keyboardAcknowledgedReports}{result.keyboardFramesAcknowledged ? ` across ${result.keyboardFramesAcknowledged} ${result.keyboardFramesAcknowledged === 1 ? 'frame' : 'frames'}` : ''}.
                </p>}
                {(result.message || evidenceText(result.member, result.status)) && <p className="mixed-operation-message">{result.message ?? evidenceText(result.member, result.status)}</p>}
                {result.observation.status === 'observed' && <p className="mixed-operation-observation">Observed {formatHexColor(result.observation.value)} · {result.observation.source === 'device-read' ? 'device read' : 'owner visual report'}</p>}
              </div>;
            })}
          </div>
        )}
      </section>
    </Card>
  );
}
