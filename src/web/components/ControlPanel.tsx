import { CheckOutlined, CloseOutlined, ControlOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Divider, Input, InputNumber, Select, Slider, Space, Tag } from 'antd';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aggregateLightingState } from '../../shared/aggregate-state.js';
import type { AggregateAttribute, CommandMemberStatus, CommandResult, CommandTarget, Device, Group, LightingCommandRequest, Preset, RgbColor } from '../../shared/contracts.js';
import { ApiRequestError, type CommandAcceptance } from '../api.js';
import { formatHexColor, parseHexColor, resolveTargetDevices } from '../lighting.js';
import { TargetSummary } from './TargetSummary.js';
import { LazyLoadBoundary } from './LazyLoadBoundary.js';

const ColorPicker = lazy(() => import('./LazyColorPicker.js'));

interface QueuedCommand {
  readonly key: string;
  readonly target: CommandTarget;
  readonly action: LightingCommandRequest;
}

type RgbFields = { readonly red: number | null; readonly green: number | null; readonly blue: number | null };
type PreviewField = 'color' | 'brightness' | 'temperature';

export interface ControlPanelProps {
  readonly target: CommandTarget | null;
  readonly devices: readonly Device[];
  readonly groups: readonly Group[];
  readonly presets: readonly Preset[];
  readonly commands?: readonly CommandResult[];
  readonly selectedIds?: readonly string[];
  readonly onTargetChange: (target: CommandTarget | null) => void;
  readonly onCommand: (target: CommandTarget, action: LightingCommandRequest) => Promise<CommandAcceptance>;
  readonly onPreviewChange?: (target: CommandTarget, active: boolean) => void;
}

function targetKey(target: CommandTarget | null): string {
  return target === null ? '' : JSON.stringify(target);
}

function scopedCommandKey(target: CommandTarget, key: string): string {
  return `${targetKey(target)}::${key}`;
}

function targetOption(target: CommandTarget | null): string | undefined {
  if (target === null) return undefined;
  if (target.type === 'all') return 'all';
  if (target.type === 'selection') return 'selection';
  return `${target.type}:${target.type === 'device' ? target.deviceId : target.groupId}`;
}

function targetFromOption(value: string, devices: readonly Device[], groups: readonly Group[], selectedIds: readonly string[]): CommandTarget | null {
  if (value === 'all') return { type: 'all' };
  if (value === 'selection') return selectedIds.length > 0 ? { type: 'selection', deviceIds: [...new Set(selectedIds)] } : null;
  if (value.startsWith('device:')) {
    const deviceId = value.slice('device:'.length);
    return devices.some(device => device.id === deviceId) ? { type: 'device', deviceId } : null;
  }
  if (value.startsWith('group:')) {
    const groupId = value.slice('group:'.length);
    return groups.some(group => group.id === groupId) ? { type: 'group', groupId } : null;
  }
  return null;
}

function sameColor(left: RgbColor | null, right: RgbColor | null): boolean {
  return left === right || Boolean(left && right && left.red === right.red && left.green === right.green && left.blue === right.blue);
}

function colorFields(color: RgbColor | null): RgbFields {
  return color ? { red: color.red, green: color.green, blue: color.blue } : { red: null, green: null, blue: null };
}

function statusText(status: CommandResult['status'] | CommandMemberStatus): string {
  return status === 'partial' ? 'Partial' : status.charAt(0).toUpperCase() + status.slice(1);
}

function aggregateAttributeLabel<T>(attribute: AggregateAttribute<T>): string {
  if (attribute.status === 'uniform') return 'Uniform';
  if (attribute.status === 'not-applicable') return 'Not applicable';
  return attribute.status === 'unknown' ? 'Unknown' : attribute.status === 'unavailable' ? 'Unavailable' : 'Mixed';
}

function aggregateStatusColor(attribute: AggregateAttribute<unknown>): string | undefined {
  if (attribute.status === 'mixed') return 'warning';
  if (attribute.status === 'unavailable') return 'error';
  if (attribute.status === 'unknown') return 'default';
  return undefined;
}

function safeError(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'The command could not be sent to the local server.';
}

function sliderValue(value: number | number[]): number {
  return Array.isArray(value) ? value[0] ?? 0 : value;
}

function statusAlertType(status: CommandResult['status']): 'info' | 'success' | 'warning' | 'error' {
  if (status === 'confirmed') return 'success';
  if (status === 'partial') return 'warning';
  if (status === 'failed' || status === 'unavailable' || status === 'unsupported') return 'error';
  return 'info';
}

function memberStatus(result: CommandMemberStatus): string {
  return statusText(result);
}

function commandMessage(result: CommandResult): string {
  if (result.status === 'requested') return 'Requested · waiting for device confirmation.';
  if (result.status === 'pending') return 'Pending · the devices have not confirmed this action yet.';
  if (result.status === 'confirmed') return 'Confirmed by device state or event.';
  if (result.status === 'partial') return 'Some devices completed the action and others did not.';
  if (result.status === 'unavailable') return 'No target device was available to confirm this action.';
  if (result.status === 'unsupported') return 'The target does not support this action.';
  if (result.status === 'superseded') return 'A newer value replaced this queued adjustment.';
  return 'The command failed. The last confirmed lighting state is preserved.';
}

function previewField(action: LightingCommandRequest): PreviewField | null {
  return action.type === 'color' || action.type === 'brightness' || action.type === 'temperature' ? action.type : null;
}

function statusBadgeColor(status: CommandMemberStatus): string | undefined {
  if (status === 'confirmed') return 'success';
  if (status === 'failed' || status === 'unavailable' || status === 'unsupported') return 'error';
  if (status === 'pending' || status === 'requested') return 'processing';
  if (status === 'superseded') return 'default';
  return 'warning';
}

export function ControlPanel({
  target,
  devices,
  groups,
  presets,
  commands = [],
  selectedIds = [],
  onTargetChange,
  onCommand,
  onPreviewChange,
}: ControlPanelProps) {
  const members = useMemo(() => resolveTargetDevices(target, devices, groups), [target, devices, groups]);
  const knownMembers = useMemo(() => members.filter(device => device.availability === 'online' && device.state !== null), [members]);
  const aggregateMembers = useMemo(() => members.length !== knownMembers.length && knownMembers.length > 0 ? knownMembers : members, [members, knownMembers]);
  const aggregate = useMemo(() => aggregateLightingState(aggregateMembers), [aggregateMembers]);
  const onlineCount = members.filter(device => device.availability === 'online').length;
  const activeTarget = target;
  const currentTargetKey = targetKey(target);
  const confirmedColor = aggregate.color.status === 'uniform' ? aggregate.color.value : null;
  const confirmedBrightness = aggregate.brightness.status === 'uniform' ? Math.round(aggregate.brightness.value / 10) : null;
  const confirmedTemperature = aggregate.temperature.status === 'uniform' ? aggregate.temperature.value : null;

  const [colorDraft, setColorDraft] = useState<RgbColor | null>(confirmedColor);
  const [pickerLoaded, setPickerLoaded] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerFocusOnLoad = useRef(false);
  const focusPickerTrigger = useCallback((button: HTMLButtonElement | null) => {
    if (button && pickerFocusOnLoad.current) {
      pickerFocusOnLoad.current = false;
      button.focus();
    }
  }, []);
  const [hexDraft, setHexDraft] = useState(confirmedColor ? formatHexColor(confirmedColor) : '');
  const [rgbDraft, setRgbDraft] = useState<RgbFields>(() => colorFields(confirmedColor));
  const [brightnessDraft, setBrightnessDraft] = useState<number | null>(confirmedBrightness);
  const [temperatureDraft, setTemperatureDraft] = useState<number | null>(confirmedTemperature);
  const [colorError, setColorError] = useState<string | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<CommandResult | null>(null);
  const colorRef = useRef<RgbColor | null>(confirmedColor);
  const brightnessRef = useRef<number | null>(confirmedBrightness);
  const temperatureRef = useRef<number | null>(confirmedTemperature);
  const dirty = useRef(new Set<string>());
  const previousTarget = useRef(currentTargetKey);
  const targetRef = useRef(target);
  targetRef.current = target;
  const scheduled = useRef(new Map<string, QueuedCommand>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const queue = useRef<QueuedCommand[]>([]);
  const sending = useRef(false);
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;
  const onPreviewChangeRef = useRef(onPreviewChange);
  onPreviewChangeRef.current = onPreviewChange;
  const previewFields = useRef(new Map<string, { readonly target: CommandTarget; readonly fields: Set<PreviewField> }>());
  const updatePreview = (previewTarget: CommandTarget, field: PreviewField, active: boolean) => {
    const key = targetKey(previewTarget);
    const entry = previewFields.current.get(key) ?? { target: previewTarget, fields: new Set<PreviewField>() };
    if (active) entry.fields.add(field);
    else entry.fields.delete(field);

    if (entry.fields.size === 0) previewFields.current.delete(key);
    else previewFields.current.set(key, entry);
    onPreviewChangeRef.current?.(entry.target, entry.fields.size > 0);
  };
  const updatePreviewRef = useRef(updatePreview);
  updatePreviewRef.current = updatePreview;

  useEffect(() => {
    if (previousTarget.current !== currentTargetKey) {
      dirty.current.clear();
      previousTarget.current = currentTargetKey;
    }

    if (!dirty.current.has('color') || sameColor(confirmedColor, colorRef.current)) {
      const colorWasDirty = dirty.current.has('color');
      dirty.current.delete('color');
      colorRef.current = confirmedColor;
      setColorDraft(confirmedColor);
      setHexDraft(confirmedColor ? formatHexColor(confirmedColor) : '');
      setRgbDraft(colorFields(confirmedColor));
      if (colorWasDirty && targetRef.current) updatePreviewRef.current(targetRef.current, 'color', false);
    }
    if (!dirty.current.has('brightness') || confirmedBrightness === brightnessRef.current) {
      const brightnessWasDirty = dirty.current.has('brightness');
      dirty.current.delete('brightness');
      brightnessRef.current = confirmedBrightness;
      setBrightnessDraft(confirmedBrightness);
      if (brightnessWasDirty && targetRef.current) updatePreviewRef.current(targetRef.current, 'brightness', false);
    }
    if (!dirty.current.has('temperature') || confirmedTemperature === temperatureRef.current) {
      const temperatureWasDirty = dirty.current.has('temperature');
      dirty.current.delete('temperature');
      temperatureRef.current = confirmedTemperature;
      setTemperatureDraft(confirmedTemperature);
      if (temperatureWasDirty && targetRef.current) updatePreviewRef.current(targetRef.current, 'temperature', false);
    }
  }, [currentTargetKey, confirmedColor, confirmedBrightness, confirmedTemperature]);

  const drainQueue = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (queue.current.length > 0) {
        const item = queue.current.shift();
        if (!item) continue;
        try {
          const accepted = await onCommandRef.current(item.target, item.action);
          setLastResult(accepted.result);
          setCommandError(null);
          const field = previewField(item.action);
          if (field && !scheduled.current.has(item.key) && !queue.current.some(candidate => candidate.key === item.key)) {
            updatePreviewRef.current(item.target, field, false);
          }
        } catch (error) {
          setCommandError(safeError(error));
          const field = previewField(item.action);
          if (field && !scheduled.current.has(item.key) && !queue.current.some(candidate => candidate.key === item.key)) {
            updatePreviewRef.current(item.target, field, false);
          }
        }
      }
    } finally {
      sending.current = false;
      if (queue.current.length > 0) void drainQueue();
    }
  }, []);

  const enqueue = useCallback((item: QueuedCommand) => {
    const queuedIndex = queue.current.findIndex(candidate => candidate.key === item.key);
    if (queuedIndex >= 0) queue.current[queuedIndex] = item;
    else queue.current.push(item);
    void drainQueue();
  }, [drainQueue]);

  const schedule = useCallback((key: string, commandTarget: CommandTarget, action: LightingCommandRequest) => {
    const scopedKey = scopedCommandKey(commandTarget, key);
    scheduled.current.set(scopedKey, { key: scopedKey, target: commandTarget, action });
    const existing = timers.current.get(scopedKey);
    if (existing) clearTimeout(existing);
    timers.current.set(scopedKey, setTimeout(() => {
      timers.current.delete(scopedKey);
      const latest = scheduled.current.get(scopedKey);
      scheduled.current.delete(scopedKey);
      if (latest) enqueue(latest);
    }, 180));
  }, [enqueue]);

  const flushKey = useCallback((key: string) => {
    const timer = timers.current.get(key);
    if (timer) clearTimeout(timer);
    timers.current.delete(key);
    const latest = scheduled.current.get(key);
    scheduled.current.delete(key);
    if (latest) enqueue(latest);
  }, [enqueue]);

  const flush = useCallback((key: string, commandTarget: CommandTarget | null = activeTarget) => {
    if (commandTarget) flushKey(scopedCommandKey(commandTarget, key));
  }, [activeTarget, flushKey]);

  const flushAllRef = useRef<() => void>(() => undefined);
  flushAllRef.current = () => {
    for (const key of scheduled.current.keys()) flushKey(key);
  };

  useEffect(() => () => {
    for (const timer of timers.current.values()) clearTimeout(timer);
    timers.current.clear();
    flushAllRef.current();
  }, []);

  const sendImmediate = (action: LightingCommandRequest) => {
    if (!activeTarget || onlineCount === 0) return;
    enqueue({ key: scopedCommandKey(activeTarget, `action:${action.type}`), target: activeTarget, action });
  };

  const updateColorDraft = (color: RgbColor, flushNow = false) => {
    if (!activeTarget || onlineCount === 0) return;
    colorRef.current = color;
    dirty.current.add('color');
    updatePreviewRef.current(activeTarget, 'color', true);
    setColorDraft(color);
    setHexDraft(formatHexColor(color));
    setRgbDraft(colorFields(color));
    setColorError(null);
    if (flushNow) {
      schedule('color', activeTarget, { type: 'color', color });
      flush('color', activeTarget);
    } else {
      schedule('color', activeTarget, { type: 'color', color });
    }
  };

  const updateBrightnessDraft = (percent: number, flushNow = false) => {
    if (!activeTarget || onlineCount === 0) return;
    const value = Math.min(100, Math.max(1, Math.round(percent)));
    brightnessRef.current = value;
    dirty.current.add('brightness');
    updatePreviewRef.current(activeTarget, 'brightness', true);
    setBrightnessDraft(value);
    if (flushNow) {
      schedule('brightness', activeTarget, { type: 'brightness', percent: value });
      flush('brightness', activeTarget);
    } else {
      schedule('brightness', activeTarget, { type: 'brightness', percent: value });
    }
  };

  const updateTemperatureDraft = (value: number, flushNow = false) => {
    if (!activeTarget || onlineCount === 0) return;
    const relativeValue = Math.min(1000, Math.max(0, Math.round(value)));
    temperatureRef.current = relativeValue;
    dirty.current.add('temperature');
    updatePreviewRef.current(activeTarget, 'temperature', true);
    setTemperatureDraft(relativeValue);
    if (flushNow) {
      schedule('temperature', activeTarget, { type: 'temperature', value: relativeValue });
      flush('temperature', activeTarget);
    } else {
      schedule('temperature', activeTarget, { type: 'temperature', value: relativeValue });
    }
  };

  const onHexChange = (value: string) => {
    setHexDraft(value);
    const color = parseHexColor(value);
    if (color) updateColorDraft(color);
    else setColorError(value.length > 0 ? 'Enter a six-digit HEX color.' : null);
  };

  const onRgbChange = (channel: keyof RgbFields, value: number | null) => {
    const next = { ...rgbDraft, [channel]: value };
    setRgbDraft(next);
    const channels = [next.red, next.green, next.blue];
    if (channels.every(channelValue => channelValue !== null && channelValue >= 0 && channelValue <= 255)) {
      updateColorDraft({ red: next.red!, green: next.green!, blue: next.blue! });
    }
  };

  const targetOptions = [
    ...(devices.length > 0 ? [{ label: 'Collective', options: [
      { value: 'all', label: 'All Lights' },
      ...(selectedIds.length > 0 ? [{ value: 'selection', label: `Temporary selection · ${selectedIds.length}` }] : []),
    ] }] : []),
    ...(devices.length > 0 ? [{ label: 'Devices', options: devices.map(device => ({ value: `device:${device.id}`, label: device.name })) }] : []),
    ...(groups.length > 0 ? [{ label: 'Groups', options: groups.map(group => ({ value: `group:${group.id}`, label: group.name })) }] : []),
  ];

  const selectTarget = (value: string) => onTargetChange(targetFromOption(value, devices, groups, selectedIds));
  const targetReady = activeTarget !== null && members.length > 0 && onlineCount > 0;
  const onlineMembers = members.filter(member => member.availability === 'online');
  const canPower = targetReady && onlineMembers.some(member => member.capabilities.power);
  const canColor = targetReady && onlineMembers.some(member => member.capabilities.modes.includes('colour'));
  const canWhite = targetReady && onlineMembers.some(member => member.capabilities.modes.includes('white'));
  useEffect(() => { if (!canColor) setPickerOpen(false); }, [canColor]);
  const hasUniformColor = aggregate.color.status === 'uniform';
  const hasUniformBrightness = aggregate.brightness.status === 'uniform';
  const hasUniformTemperature = aggregate.temperature.status === 'uniform';
  const serverCommand = lastResult ? commands.find(command => command.commandId === lastResult.commandId) : undefined;
  const result = serverCommand ?? lastResult;
  const visibleResult = result && targetKey(result.target) === currentTargetKey ? result : undefined;
  const resultDeviceName = (deviceId: string) => devices.find(device => device.id === deviceId)?.name ?? 'Device';
  const presetItems = presets.map(preset => ({
    preset,
    name: preset.name,
    label: preset.category === 'favorite' ? `Favorite · ${preset.name}` : preset.name,
  }));

  return (
    <Card className="control-panel">
      <label className="control-field-label" htmlFor="lighting-target">Lighting target</label>
      <Select
        id="lighting-target"
        aria-label="Lighting target"
        className="target-select"
        placeholder="Choose a target"
        value={targetOption(target)}
        virtual={false}
        options={targetOptions}
        onChange={selectTarget}
        allowClear
        onClear={() => onTargetChange(null)}
      />

      <TargetSummary target={target} devices={devices} groups={groups} />

      {!targetReady && (
        <Alert
          className="target-unavailable-alert"
          type={activeTarget && members.length > 0 ? 'warning' : 'info'}
          showIcon
          title={activeTarget && members.length > 0 ? 'No available lights in this target' : 'Choose a lighting target'}
          description={activeTarget && members.length > 0 ? 'Offline and unknown devices are reported individually. No available member can accept a command.' : 'Target selection never changes the current lighting state.'}
        />
      )}

      <section className="control-section" aria-label="Power controls">
        <div className="control-section-heading"><h3>Power</h3><span>Explicit command</span></div>
        <Space.Compact block>
          <Button className="power-control" icon={<CheckOutlined aria-hidden="true" />} disabled={!canPower} onClick={() => sendImmediate({ type: 'power', value: true })} aria-label="Power on">On</Button>
          <Button className="power-control" icon={<CloseOutlined aria-hidden="true" />} disabled={!canPower} onClick={() => sendImmediate({ type: 'power', value: false })} aria-label="Power off">Off</Button>
        </Space.Compact>
      </section>

      <Divider />

      <section className="control-section" aria-label="Lighting mode controls">
        <div className="control-section-heading"><h3>Mode</h3><span>{aggregate.mode.status === 'uniform' ? (aggregate.mode.value === 'colour' ? 'Color mode' : 'White mode') : aggregateAttributeLabel(aggregate.mode)}</span></div>
        <div className="mode-controls">
          <Button className={aggregate.mode.status === 'uniform' && aggregate.mode.value === 'colour' ? 'is-selected' : ''} disabled={!canColor} onClick={() => sendImmediate({ type: 'mode', value: 'colour' })}>Color mode</Button>
          <Button className={aggregate.mode.status === 'uniform' && aggregate.mode.value === 'white' ? 'is-selected' : ''} disabled={!canWhite} onClick={() => sendImmediate({ type: 'mode', value: 'white' })}>White mode</Button>
        </div>
      </section>

      <section className="control-section color-controls" aria-label="Color controls">
        <div className="control-section-heading">
          <h3>Color</h3>
          {dirty.current.has('color') && <Tag color="processing">Preview</Tag>}
        </div>
        <div className="color-picker-row">
          {pickerLoaded ? <LazyLoadBoundary><Suspense fallback={<span role="status">Loading color picker…</span>}><ColorPicker
            value={colorDraft ? formatHexColor(colorDraft) : undefined}
            format="hex"
            disabledAlpha
            disabled={!canColor}
            open={pickerOpen && canColor}
            onOpenChange={setPickerOpen}
            onChange={color => {
              const rgb = color.toRgb();
              updateColorDraft({ red: rgb.r, green: rgb.g, blue: rgb.b });
            }}
            onChangeComplete={color => {
              const rgb = color.toRgb();
              updateColorDraft({ red: rgb.r, green: rgb.g, blue: rgb.b }, true);
            }}
          >
            <Button ref={focusPickerTrigger} className="color-picker-trigger" aria-label="Choose RGB color">
              <span className="color-picker-swatch" style={{ backgroundColor: colorDraft ? formatHexColor(colorDraft) : '#303238' }} />
              Choose color
            </Button>
          </ColorPicker></Suspense></LazyLoadBoundary> : <Button className="color-picker-trigger" aria-label="Choose RGB color" disabled={!canColor} onClick={event => { pickerFocusOnLoad.current = event.detail === 0; setPickerLoaded(true); setPickerOpen(true); }}>
            <span className="color-picker-swatch" style={{ backgroundColor: colorDraft ? formatHexColor(colorDraft) : '#303238' }} />
            Choose color
          </Button>}
          <span className="confirmed-color-copy">{hasUniformColor ? formatHexColor(aggregate.color.value) : 'No uniform color'}</span>
        </div>
        <label className="control-field-label" htmlFor="hex-color">HEX</label>
        <Input
          id="hex-color"
          aria-label="HEX color"
          className="hex-input"
          value={hexDraft}
          placeholder={hasUniformColor ? '#RRGGBB' : 'Choose a color'}
          maxLength={7}
          status={colorError ? 'error' : undefined}
          disabled={!canColor}
          onChange={event => onHexChange(event.target.value)}
          onBlur={() => flush('color')}
          onPressEnter={() => flush('color')}
        />
        {colorError && <span className="field-error" role="alert">{colorError}</span>}
        <div className="rgb-inputs" aria-label="RGB color channels">
          {(['red', 'green', 'blue'] as const).map(channel => (
            <label className="rgb-field" key={channel}>
              <span>{channel === 'red' ? 'R' : channel === 'green' ? 'G' : 'B'}</span>
              <InputNumber
                aria-label={`${channel[0]?.toUpperCase()}${channel.slice(1)} channel`}
                min={0}
                max={255}
                value={rgbDraft[channel]}
                disabled={!canColor}
                onChange={value => onRgbChange(channel, typeof value === 'number' ? value : null)}
                onBlur={() => flush('color')}
                onPressEnter={() => flush('color')}
              />
            </label>
          ))}
        </div>
        {dirty.current.has('color') && <Button type="link" className="discard-preview" onClick={() => {
          if (activeTarget) {
            const scopedKey = scopedCommandKey(activeTarget, 'color');
            const timer = timers.current.get(scopedKey);
            if (timer) clearTimeout(timer);
            timers.current.delete(scopedKey);
            scheduled.current.delete(scopedKey);
          }
          dirty.current.delete('color');
          colorRef.current = confirmedColor;
          setColorDraft(confirmedColor);
          setHexDraft(confirmedColor ? formatHexColor(confirmedColor) : '');
          setRgbDraft(colorFields(confirmedColor));
          setColorError(null);
          if (activeTarget) updatePreviewRef.current(activeTarget, 'color', false);
        }}>Discard color preview</Button>}
      </section>

      <section className="control-section" aria-label="Brightness control">
        <div className="control-section-heading">
          <label htmlFor="brightness-slider">Brightness</label>
          <Tag color={dirty.current.has('brightness') ? 'processing' : aggregateStatusColor(aggregate.brightness)}>
            {dirty.current.has('brightness') ? 'Preview' : hasUniformBrightness ? `${Math.round(aggregate.brightness.value / 10)}% confirmed` : aggregateAttributeLabel(aggregate.brightness)}
          </Tag>
        </div>
        <Slider
          id="brightness-slider"
          ariaLabelForHandle="Brightness slider"
          min={1}
          max={100}
          value={brightnessDraft ?? 50}
          disabled={!targetReady}
          tooltip={{ formatter: value => `${value}%` }}
          onChange={value => updateBrightnessDraft(sliderValue(value))}
          onChangeComplete={value => updateBrightnessDraft(sliderValue(value), true)}
        />
        <InputNumber
          aria-label="Brightness percent"
          className="control-number-input"
          min={1}
          max={100}
          value={brightnessDraft}
          placeholder="Set 1–100%"
          disabled={!targetReady}
          formatter={value => value === undefined ? '' : `${value}%`}
          parser={value => Number.parseInt(value?.replace('%', '') ?? '', 10) || 1}
          onChange={value => { if (typeof value === 'number') updateBrightnessDraft(value); }}
          onBlur={() => flush('brightness')}
          onPressEnter={() => flush('brightness')}
        />
      </section>

      <section className="control-section temperature-control" aria-label="Relative color temperature control">
        <div className="control-section-heading">
          <label htmlFor="temperature-slider">Relative temperature</label>
          <Tag color={dirty.current.has('temperature') ? 'processing' : aggregateStatusColor(aggregate.temperature)}>
            {dirty.current.has('temperature') ? 'Preview' : hasUniformTemperature ? `${aggregate.temperature.value} / 1000 confirmed` : aggregateAttributeLabel(aggregate.temperature)}
          </Tag>
        </div>
        <div className="temperature-scale" aria-hidden="true"><span>Warm</span><span>Neutral</span><span>Cool</span></div>
        <Slider
          id="temperature-slider"
          ariaLabelForHandle="Relative temperature slider"
          min={0}
          max={1000}
          value={temperatureDraft ?? 500}
          disabled={!canWhite}
          tooltip={{ formatter: value => `${value} / 1000 relative` }}
          onChange={value => updateTemperatureDraft(sliderValue(value))}
          onChangeComplete={value => updateTemperatureDraft(sliderValue(value), true)}
        />
        <InputNumber
          aria-label="Relative temperature value"
          className="control-number-input"
          min={0}
          max={1000}
          value={temperatureDraft}
          placeholder="Set relative value"
          disabled={!canWhite}
          onChange={value => { if (typeof value === 'number') updateTemperatureDraft(value); }}
          onBlur={() => flush('temperature')}
          onPressEnter={() => flush('temperature')}
        />
      </section>

      {presetItems.length > 0 && (
        <section className="control-section saved-lighting" aria-label="Saved presets and lighting favorites">
          <div className="control-section-heading"><h3>Saved lighting</h3><span>Apply explicitly</span></div>
          <div className="saved-lighting-list">
            {presetItems.map(({ preset, label }) => (
              <Button key={preset.id} className="saved-lighting-button" disabled={!targetReady} onClick={() => sendImmediate({ type: 'preset', presetId: preset.id })} aria-label={`Apply ${label} to target`}>
                <span className="saved-lighting-name">{label}</span>
                <span className="saved-lighting-state">
                  {preset.state.mode === 'colour'
                    ? `RGB ${preset.state.color.red}, ${preset.state.color.green}, ${preset.state.color.blue}`
                    : `White · ${preset.state.temperature} / 1000`}
                </span>
              </Button>
            ))}
          </div>
        </section>
      )}

      {commandError && <Alert className="command-error" type="error" showIcon role="alert" title="Command failed" description={commandError} />}
      {visibleResult && (
        <section className="command-history" aria-label="Command results" aria-live="polite">
          <Alert
            type={statusAlertType(visibleResult.status)}
            showIcon
            title={<span>{statusText(visibleResult.status)}</span>}
            description={commandMessage(visibleResult)}
          />
          <div className="command-member-results">
            {visibleResult.results.map(member => (
              <div key={member.deviceId} className="command-member-result">
                <span>{resultDeviceName(member.deviceId)}</span>
                <Tag color={statusBadgeColor(member.status)}>{memberStatus(member.status)}</Tag>
                {member.message && <span className="command-member-message">{member.message}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="control-panel-footer"><ControlOutlined aria-hidden="true" /> State changes only after device confirmation.</div>
    </Card>
  );
}
