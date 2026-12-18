import { Alert, Button, Card, ColorPicker, Divider, Empty, Input, InputNumber, Tag, Typography } from 'antd';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { PeripheralRegistration, RgbColor, RgbPreset } from '../../shared/contracts.js';
import { keyboardConnected, keyboardStatusLabels, keyboardSupportsColor, type KeyboardActivity } from '../keyboard.js';
import { formatHexColor, parseHexColor } from '../lighting.js';
import { KeyboardConnection } from './PeripheralGrid.js';
import { PeripheralDialog, peripheralError, type PeripheralDialogAction } from './PeripheralDialog.js';

const channels = ['red', 'green', 'blue'] as const;
const channelLabels = { red: 'Red', green: 'Green', blue: 'Blue' } as const;
type Channel = typeof channels[number];
type RgbFields = Readonly<Record<Channel, string>>;

interface ColorDraft {
  readonly hex: string;
  readonly rgb: RgbFields;
  readonly preview: RgbColor;
  readonly invalid: 'hex' | 'rgb' | null;
}

function colorDraft(color: RgbColor): ColorDraft {
  return {
    hex: formatHexColor(color),
    rgb: { red: String(color.red), green: String(color.green), blue: String(color.blue) },
    preview: color,
    invalid: null,
  };
}

function validChannel(value: string): boolean {
  return /^\d+$/.test(value) && Number(value) <= 255;
}

function KeyboardResult({ activity }: { readonly activity?: KeyboardActivity }) {
  const { result, operation } = activity ?? {};
  const requested = operation?.action.type === 'color' ? formatHexColor(operation.action.color) : 'Unknown';
  const observed = result?.observation.status === 'observed' ? result.observation : undefined;
  return (
    <section className="control-section" aria-label="Last keyboard command">
      <h3>Last command</h3>
      <div role="status" aria-live="polite" aria-atomic="true" className="keyboard-result">
        <span>{result ? keyboardStatusLabels[result.status] : 'No commands yet'}</span>
        {result?.message && <Typography.Text type="secondary">{result.message}</Typography.Text>}
        <dl>
          <dt>Requested RGB</dt><dd>{requested}</dd>
          <dt>Protocol acknowledgement</dt><dd>{result?.keyboardAcknowledgedReports !== undefined
            ? `${result.keyboardAcknowledgedReports} report acknowledgements${result.keyboardFramesAcknowledged ? ` across ${result.keyboardFramesAcknowledged} frames` : ''}`
            : result?.status === 'acknowledged' ? 'Acknowledged' : 'None reported'}</dd>
          <dt>Physically observed RGB</dt><dd>{observed ? formatHexColor(observed.value) : 'Current color unknown'}</dd>
        </dl>
      </div>
    </section>
  );
}

interface KeyboardControlsProps {
  readonly keyboard: PeripheralRegistration;
  readonly activity?: KeyboardActivity;
  readonly sending: boolean;
  readonly stale: boolean;
  readonly metadataBlocked?: string;
  readonly presets: readonly RgbPreset[];
  readonly writesEnabled?: boolean;
  readonly boundedContinuousRgb?: boolean;
  readonly sustainedRgb?: boolean;
  readonly onApply: (id: string, color: RgbColor) => Promise<void>;
  readonly onCancel?: (id: string) => Promise<void>;
  readonly onSavePreset: (name: string, color: RgbColor) => Promise<unknown>;
  readonly onRenamePreset: (id: string, name: string) => Promise<unknown>;
  readonly onDeletePreset: (id: string) => Promise<unknown>;
}

export function KeyboardControls({ keyboard, activity, sending, stale, metadataBlocked, presets, writesEnabled = true, boundedContinuousRgb = false, sustainedRgb = false, onApply, onCancel, onSavePreset, onRenamePreset, onDeletePreset }: KeyboardControlsProps) {
  const id = useId();
  const [draft, setDraft] = useState(() => colorDraft(keyboard.capabilities.rgb.supportedColors[0] ?? { red: 254, green: 0, blue: 0 }));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<PeripheralDialogAction | null>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const dialogTrigger = useRef<HTMLElement>(null);
  const available = !stale && keyboardConnected(keyboard);
  const busy = sending || (!sustainedRgb && Boolean(activity?.active));
  const supported = keyboardSupportsColor(keyboard, draft.preview);
  const canApply = available && writesEnabled && !busy && !draft.invalid && supported;
  const supportedColors = keyboard.capabilities.rgb.supportedColors.filter(color => keyboardSupportsColor(keyboard, color)).map(formatHexColor);
  const supportedRange = keyboard.capabilities.rgb.supportedRange;
  const unsupportedDescription = supportedRange
    ? `Supported ${sustainedRgb ? '' : 'temporary '}RGB range: ${supportedRange.minimum}–${supportedRange.maximum} per channel${supportedRange.blackSupported ? '' : '; black is unavailable'}.`
    : supportedColors.length
      ? `Supported ${sustainedRgb ? '' : 'temporary '}color: ${supportedColors.join(', ')}.`
      : 'This keyboard has no qualified colors available.';

  const updateHex = (hex: string) => {
    const color = parseHexColor(hex);
    setDraft(previous => color ? { ...colorDraft(color), hex } : { ...previous, hex, invalid: 'hex' });
  };

  const updateChannel = (channel: Channel, value: string) => {
    setDraft(previous => {
      const rgb = { ...previous.rgb, [channel]: value };
      if (!channels.every(key => validChannel(rgb[key]))) return { ...previous, rgb, invalid: 'rgb' };
      return { ...colorDraft({ red: Number(rgb.red), green: Number(rgb.green), blue: Number(rgb.blue) }), rgb };
    });
  };

  const apply = async () => {
    if (!canApply) return;
    setError(null);
    try {
      await onApply(keyboard.id, draft.preview);
    } catch (requestError) {
      setError(peripheralError(requestError));
    }
  };

  const openDialog = (trigger: HTMLElement, action: PeripheralDialogAction) => {
    dialogTrigger.current = trigger;
    setDialog(action);
  };

  const dismissPicker = (event: KeyboardEvent<HTMLElement>) => {
    if (!pickerOpen || event.key !== 'Escape') return;
    event.stopPropagation();
    setPickerOpen(false);
    pickerButton.current?.focus();
  };

  return (
    <Card className="control-panel keyboard-control-panel">
      <div className="keyboard-target">
        <h2>{keyboard.name}</h2>
        <KeyboardConnection keyboard={keyboard} />
      </div>
      {!available && <Alert showIcon type="warning" title={stale ? 'Waiting for fresh keyboard state' : 'Color requires a connected, supported keyboard.'} />}
      {available && !writesEnabled && <Alert showIcon type="info" title="Keyboard lighting writes are disabled during read-only qualification." />}
      <section className="control-section" aria-labelledby={`${id}-color-title`}>
        <div className="control-section-heading"><h3 id={`${id}-color-title`}>{sustainedRgb ? 'Static color' : 'Temporary color'}</h3><Tag variant="filled">Preview</Tag></div>
        {sustainedRgb && <p className="secondary-copy">Color remains active while LumaByte is running and the keyboard stays connected.</p>}
        {boundedContinuousRgb && <p className="secondary-copy">Applying color sends up to two frames for no more than 3 seconds. You can cancel while it is active.</p>}
        <div className="color-picker-row">
          <ColorPicker
            value={formatHexColor(draft.preview)}
            disabledAlpha
            disabledFormat
            format="hex"
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            classNames={{ popup: { root: 'keyboard-color-popup' } }}
            getPopupContainer={trigger => trigger.closest<HTMLElement>('.glass-drawer-section') ?? document.body}
            onChange={color => {
              const selected = parseHexColor(color.toHexString());
              if (selected) setDraft(colorDraft(selected));
            }}
            panelRender={panel => (
              <div onKeyDown={dismissPicker} ref={node => {
                // ColorPicker does not expose a name for its hue slider through props.
                node?.querySelector('[role="slider"]')?.setAttribute('aria-label', 'Hue');
              }}>{panel}</div>
            )}
          >
            <Button ref={pickerButton} aria-expanded={pickerOpen} onKeyDown={dismissPicker}>
              <span className="color-picker-swatch" style={{ backgroundColor: formatHexColor(draft.preview) }} aria-hidden="true" />
              Choose color
            </Button>
          </ColorPicker>
        </div>
        <div className="rgb-field">
          <label htmlFor={`${id}-hex`}>HEX color</label>
          <Input
            id={`${id}-hex`}
            className="hex-input"
            value={draft.hex}
            onChange={event => updateHex(event.target.value)}
            status={draft.invalid === 'hex' ? 'error' : undefined}
            aria-invalid={draft.invalid === 'hex'}
            aria-describedby={draft.invalid === 'hex' ? `${id}-color-feedback` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="rgb-inputs">
          {channels.map(channel => (
            <div className="rgb-field" key={channel}>
              <label htmlFor={`${id}-${channel}`}>{channelLabels[channel]}</label>
              <InputNumber<string>
                id={`${id}-${channel}`}
                value={draft.rgb[channel]}
                inputMode="numeric"
                stringMode
                min="0"
                max="255"
                controls={false}
                keyboard={false}
                changeOnBlur={false}
                parser={value => value ?? ''}
                formatter={(_, { userTyping, input }) => userTyping ? input : draft.rgb[channel]}
                onInput={value => updateChannel(channel, value)}
                onKeyDown={event => {
                  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                  event.preventDefault();
                  if (!validChannel(draft.rgb[channel])) return;
                  const next = Number(draft.rgb[channel]) + (event.key === 'ArrowUp' ? 1 : -1);
                  if (next >= 0 && next <= 255) updateChannel(channel, String(next));
                }}
                status={!validChannel(draft.rgb[channel]) ? 'error' : undefined}
                aria-invalid={!validChannel(draft.rgb[channel])}
                aria-describedby={!validChannel(draft.rgb[channel]) ? `${id}-color-feedback` : undefined}
              />
            </div>
          ))}
        </div>
        <div id={`${id}-color-feedback`} className={draft.invalid ? 'field-error' : 'secondary-copy'} role="status">
          {draft.invalid === 'hex' ? 'Enter a six-digit HEX color.' : draft.invalid === 'rgb' ? 'Enter whole RGB numbers from 0 to 255.' :
            !supported ? `Unsupported color. ${unsupportedDescription}` :
              `${formatHexColor(draft.preview)} is supported for temporary RGB.`}
        </div>
        <Button type="primary" block disabled={!canApply} loading={sending} onClick={() => void apply()}>{sustainedRgb ? 'Apply color' : 'Apply temporary color'}</Button>
        {(boundedContinuousRgb || sustainedRgb) && activity?.active && onCancel && <Button block danger onClick={() => void onCancel(keyboard.id)}>{sustainedRgb ? 'Stop color' : 'Cancel temporary color'}</Button>}
        {error && <Alert type="error" showIcon title="Color request failed" description={error} />}
      </section>

      <Divider />
      <KeyboardResult activity={activity} />
      <Divider />

      <section className="control-section" aria-labelledby={`${id}-saved-colors`}>
        <h3 id={`${id}-saved-colors`}>Saved colors</h3>
        <Button ref={saveButton} disabled={Boolean(draft.invalid || metadataBlocked)} onClick={event => openDialog(event.currentTarget, {
          title: 'Save color', description: formatHexColor(draft.preview), actionLabel: 'Save color',
          name: { label: 'Color name', initial: '' }, confirm: name => onSavePreset(name, draft.preview),
        })}>Save preview color</Button>
        {presets.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No saved colors yet" /> : (
          <ul className="keyboard-presets">
            {presets.map(preset => {
              const hex = formatHexColor(preset.color);
              return (
                <li key={preset.id}>
                  <div className="keyboard-preset-name">
                    <span className="color-picker-swatch" style={{ backgroundColor: hex }} aria-hidden="true" />
                    <strong>{preset.name}</strong>
                  </div>
                  <Typography.Text type="secondary"><span className="hex-input">{hex}</span> · {keyboardSupportsColor(keyboard, preset.color) ? 'Supported' : 'Unsupported'}</Typography.Text>
                  <div className="peripheral-actions">
                    <Button aria-label={`Preview ${preset.name}`} onClick={() => setDraft(colorDraft(preset.color))}>Preview</Button>
                    <Button disabled={Boolean(metadataBlocked)} aria-label={`Rename saved color ${preset.name}`} onClick={event => openDialog(event.currentTarget, {
                      title: 'Rename saved color', actionLabel: 'Save name',
                      name: { label: 'Color name', initial: preset.name }, confirm: name => onRenamePreset(preset.id, name),
                    })}>Rename</Button>
                    <Button danger disabled={Boolean(metadataBlocked)} aria-label={`Delete saved color ${preset.name}`} onClick={event => openDialog(event.currentTarget, {
                      title: 'Delete saved color', actionLabel: 'Delete color', description: `Delete ${preset.name}?`,
                      confirm: () => onDeletePreset(preset.id),
                    })}>Delete</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <PeripheralDialog action={dialog} blocked={metadataBlocked} onClose={() => setDialog(null)}
        afterClose={() => { if (!dialogTrigger.current?.isConnected) saveButton.current?.focus(); }} />
    </Card>
  );
}
