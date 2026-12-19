import { Alert, Button, Card, ColorPicker, Divider, Empty, Input, InputNumber, Segmented, Slider, Tag, Typography } from 'antd';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { ActiveKeyboardLightingSession, KeyboardLightingConfiguration, KeyboardLightingPreset, KeyboardLightingSelection, KeyboardSoftwareEffect, PeripheralRegistration, RgbColor, RgbPreset } from '../../shared/contracts.js';
import { isKeyboardLightingConfiguration } from '../../shared/keyboard-lighting.js';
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
  readonly activeSession?: ActiveKeyboardLightingSession;
  readonly lightingSelection?: KeyboardLightingSelection;
  readonly sending: boolean;
  readonly stale: boolean;
  readonly metadataBlocked?: string;
  readonly presets: readonly RgbPreset[];
  readonly lightingPresets: readonly KeyboardLightingPreset[];
  readonly writesEnabled?: boolean;
  readonly boundedContinuousRgb?: boolean;
  readonly sustainedRgb?: boolean;
  readonly onApply: (id: string, color: RgbColor) => Promise<void>;
  readonly onApplyLighting: (id: string, configuration: KeyboardLightingConfiguration) => Promise<void>;
  readonly onCancel?: (id: string) => Promise<void>;
  readonly onSavePreset: (name: string, color: RgbColor) => Promise<unknown>;
  readonly onRenamePreset: (id: string, name: string) => Promise<unknown>;
  readonly onDeletePreset: (id: string) => Promise<unknown>;
  readonly onSaveLightingPreset: (name: string, category: 'favorite' | 'preset', configuration: KeyboardLightingConfiguration) => Promise<unknown>;
  readonly onRenameLightingPreset: (id: string, name: string) => Promise<unknown>;
  readonly onDeleteLightingPreset: (id: string) => Promise<unknown>;
}

const effectLabels: Readonly<Record<KeyboardSoftwareEffect, string>> = {
  rainbow: 'Rainbow', breathing: 'Breathing', pulse: 'Pulse', 'color-cycle': 'Color Cycle', sequence: 'Custom Sequence', shimmer: 'Shimmer', fire: 'Fire', sparkle: 'Sparkle',
};

function effectConfiguration(effect: KeyboardSoftwareEffect, colors: readonly RgbColor[], brightnessPercent: number, speed: number): KeyboardLightingConfiguration {
  return { mode: 'effect', effect: { effect, colors, brightnessPercent, speed } };
}

function previewFor(configuration: KeyboardLightingConfiguration): string {
  if (configuration.mode === 'static') return formatHexColor(configuration.color);
  return configuration.effect.effect === 'rainbow'
    ? 'linear-gradient(90deg, red, yellow, lime, cyan, blue, magenta, red)'
    : formatHexColor(configuration.effect.colors[0]!);
}

export function KeyboardControls({ keyboard, activity, activeSession, lightingSelection, sending, stale, metadataBlocked, presets, lightingPresets, writesEnabled = true, boundedContinuousRgb = false, sustainedRgb = false, onApply, onApplyLighting, onCancel, onSavePreset, onRenamePreset, onDeletePreset, onSaveLightingPreset, onRenameLightingPreset, onDeleteLightingPreset }: KeyboardControlsProps) {
  const id = useId();
  const savedEffect = lightingSelection?.configuration.mode === 'effect' ? lightingSelection.configuration.effect : lightingSelection?.previousEffect;
  const initialColor = lightingSelection?.configuration.mode === 'static'
    ? lightingSelection.configuration.color : keyboard.capabilities.rgb.supportedColors[0] ?? { red: 254, green: 0, blue: 0 };
  const [draft, setDraft] = useState(() => colorDraft(initialColor));
  const [mode, setMode] = useState<'static' | 'effects'>(lightingSelection?.configuration.mode === 'effect' ? 'effects' : 'static');
  const [selectedEffect, setSelectedEffect] = useState<KeyboardSoftwareEffect>(savedEffect?.effect ?? 'rainbow');
  const [effectColors, setEffectColors] = useState<readonly RgbColor[]>(savedEffect?.colors ?? [initialColor, { red: 0, green: 88, blue: 255 }]);
  const [activeEffectColorIndex, setActiveEffectColorIndex] = useState(0);
  const [brightnessPercent, setBrightnessPercent] = useState(savedEffect?.brightnessPercent ?? 100);
  const [speed, setSpeed] = useState(savedEffect?.speed ?? 5);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<PeripheralDialogAction | null>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const dialogTrigger = useRef<HTMLElement>(null);
  const effectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingEffect = useRef<KeyboardLightingConfiguration | undefined>(undefined);
  const effectRequest = useRef<Promise<void> | undefined>(undefined);
  const effectAvailable = useRef(false);
  const effectApply = useRef(onApplyLighting);
  const available = !stale && keyboardConnected(keyboard);
  const busy = sending || (!sustainedRgb && Boolean(activity?.active));
  const softwareEffects = keyboard.capabilities.softwareEffects ?? [];
  effectAvailable.current = available && writesEnabled && sustainedRgb;
  effectApply.current = onApplyLighting;
  const currentLighting = mode === 'static' ? { mode: 'static' as const, color: draft.preview }
    : effectConfiguration(selectedEffect, effectColors, brightnessPercent, speed);
  const currentLightingValid = !draft.invalid && isKeyboardLightingConfiguration(currentLighting);
  const savedSelection = JSON.stringify(lightingSelection ?? null);

  useEffect(() => {
    effectAvailable.current = available && writesEnabled && sustainedRgb;
    return () => {
      if (effectTimer.current) clearTimeout(effectTimer.current);
      pendingEffect.current = undefined;
      effectAvailable.current = false;
    };
  }, []);

  useEffect(() => {
    if (!lightingSelection || effectRequest.current || pendingEffect.current) return;
    if (lightingSelection.configuration.mode === 'static') {
      setDraft(colorDraft(lightingSelection.configuration.color));
      setMode('static');
      if (lightingSelection.previousEffect) {
        setSelectedEffect(lightingSelection.previousEffect.effect);
        setEffectColors(lightingSelection.previousEffect.colors);
        setActiveEffectColorIndex(0);
        setBrightnessPercent(lightingSelection.previousEffect.brightnessPercent);
        setSpeed(lightingSelection.previousEffect.speed);
      }
    } else {
      const effect = lightingSelection.configuration.effect;
      setMode('effects');
      setSelectedEffect(effect.effect);
      setEffectColors(effect.colors);
      setActiveEffectColorIndex(0);
      setBrightnessPercent(effect.brightnessPercent);
      setSpeed(effect.speed);
    }
  }, [savedSelection]);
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
    if (color && mode === 'effects') {
      const colors = effectColors.map((item, index) => index === activeEffectColorIndex ? color : item);
      setEffectColors(colors);
      scheduleEffect(effectConfiguration(selectedEffect, colors, brightnessPercent, speed));
    } else if (mode === 'effects') {
      cancelPendingEffect();
    }
    setDraft(previous => color ? { ...colorDraft(color), hex } : { ...previous, hex, invalid: 'hex' });
  };

  const updateChannel = (channel: Channel, value: string) => {
    const rgb = { ...draft.rgb, [channel]: value };
    if (!channels.every(key => validChannel(rgb[key]))) {
      if (mode === 'effects') cancelPendingEffect();
      setDraft(previous => ({ ...previous, rgb, invalid: 'rgb' }));
      return;
    }
    const color = { red: Number(rgb.red), green: Number(rgb.green), blue: Number(rgb.blue) };
    setDraft({ ...colorDraft(color), rgb });
    if (mode === 'effects') {
      const colors = effectColors.map((item, index) => index === activeEffectColorIndex ? color : item);
      setEffectColors(colors);
      scheduleEffect(effectConfiguration(selectedEffect, colors, brightnessPercent, speed));
    }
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

  const applyEffect = async (configuration: KeyboardLightingConfiguration = currentLighting) => {
    if (configuration.mode !== 'effect' || !isKeyboardLightingConfiguration(configuration) || !available || !writesEnabled || !sustainedRgb) return;
    setError(null);
    try { await onApplyLighting(keyboard.id, configuration); }
    catch (requestError) { setError(peripheralError(requestError)); }
  };

  function cancelPendingEffect() {
    if (effectTimer.current) clearTimeout(effectTimer.current);
    effectTimer.current = undefined;
    pendingEffect.current = undefined;
  }

  function scheduleEffect(configuration: KeyboardLightingConfiguration) {
    cancelPendingEffect();
    if (!effectAvailable.current || !isKeyboardLightingConfiguration(configuration)) return;
    pendingEffect.current = configuration;
    effectTimer.current = setTimeout(() => {
      effectTimer.current = undefined;
      void drainEffects();
    }, 250);
  }

  async function drainEffects() {
    if (effectRequest.current || !pendingEffect.current || !effectAvailable.current) return;
    const configuration = pendingEffect.current;
    pendingEffect.current = undefined;
    setError(null);
    const request = effectApply.current(keyboard.id, configuration);
    effectRequest.current = request;
    try { await request; }
    catch (requestError) {
      pendingEffect.current = undefined;
      setError(peripheralError(requestError));
    } finally {
      effectRequest.current = undefined;
      if (pendingEffect.current && !effectTimer.current) void drainEffects();
    }
  }

  async function stopLighting() {
    cancelPendingEffect();
    const request = effectRequest.current;
    if (request) await request.catch(() => undefined);
    if (onCancel) {
      try { await onCancel(keyboard.id); }
      catch (requestError) { setError(peripheralError(requestError)); }
    }
  }

  const applySavedConfiguration = async (configuration: KeyboardLightingConfiguration) => {
    cancelPendingEffect();
    const request = effectRequest.current;
    if (request) await request.catch(() => undefined);
    setError(null);
    if (configuration.mode === 'static') {
      setMode('static');
      setDraft(colorDraft(configuration.color));
      if (available && writesEnabled) {
        try { await onApply(keyboard.id, configuration.color); }
        catch (requestError) { setError(peripheralError(requestError)); }
      }
      return;
    }
    setMode('effects');
    setSelectedEffect(configuration.effect.effect);
    setEffectColors(configuration.effect.colors);
    setActiveEffectColorIndex(0);
    setBrightnessPercent(configuration.effect.brightnessPercent);
    setSpeed(configuration.effect.speed);
    await applyEffect(configuration);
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
        {sustainedRgb && softwareEffects.length > 0 && <Segmented
          block
          value={mode}
          options={[{ label: 'Static', value: 'static' }, { label: 'Effects', value: 'effects' }]}
          onChange={value => { cancelPendingEffect(); setMode(value as 'static' | 'effects'); }}
          aria-label="Keyboard lighting mode"
        />}
        {mode === 'effects' && softwareEffects.length > 0 ? (
          <>
            <div className="control-section-heading"><h3 id={`${id}-color-title`}>LumaByte software effects</h3><Tag variant="filled">Preview</Tag></div>
            <p className="secondary-copy">Rainbow moves a continuous spectrum from left to right. Native and per-key effects are not yet available.</p>
            <div className="keyboard-effect-gallery" role="group" aria-label="Software effects">
              {softwareEffects.map(effect => {
                const active = activeSession?.configuration.mode === 'effect' && activeSession.configuration.effect.effect === effect;
                return <button key={effect} type="button" className={`keyboard-effect-card${selectedEffect === effect ? ' is-selected' : ''}${active ? ' is-active' : ''}`}
                  aria-pressed={selectedEffect === effect} disabled={!available || !writesEnabled || !sustainedRgb || (sending && !effectRequest.current)}
                  onClick={() => {
                    let colors = effectColors;
                    if ((effect === 'color-cycle' || effect === 'sequence') && colors.length < 2) colors = [draft.preview, { red: 0, green: 88, blue: 255 }];
                    if ((effect === 'breathing' || effect === 'pulse' || effect === 'shimmer' || effect === 'fire' || effect === 'sparkle') && colors.length !== 1) colors = [colors[0] ?? draft.preview];
                    setSelectedEffect(effect);
                    setEffectColors(colors);
                    setActiveEffectColorIndex(0);
                    if (colors[0]) setDraft(colorDraft(colors[0]));
                    scheduleEffect(effectConfiguration(effect, colors, brightnessPercent, speed));
                  }}>
                  <span className={`keyboard-effect-card-art keyboard-effect-card-art-${effect}`} aria-hidden="true" />
                  <span>{effectLabels[effect]}</span>{active && <span className="keyboard-effect-card-active">Active</span>}
                </button>;
              })}
            </div>
            <div className={`keyboard-effect-preview keyboard-effect-preview-${selectedEffect}`} style={{ background: previewFor(currentLighting) }} role="img" aria-label={`${effectLabels[selectedEffect]} passive whole-board color preview; no device command sent`} />
            {selectedEffect === 'fire' && <p className="secondary-copy">Irregular warm flicker across the whole board. The chosen color tints the flame.</p>}
            {selectedEffect === 'sparkle' && <p className="secondary-copy">Brief bright flashes across the whole board, over a dim version of the chosen color.</p>}
            {selectedEffect !== 'rainbow' && <>
              <div className="keyboard-effect-colors" aria-label="Effect colors">
                {effectColors.map((color, index) => <span key={`${color.red}-${color.green}-${color.blue}-${index}`} className="keyboard-effect-color">
                  <Button size="small" aria-label={`Edit effect color ${index + 1}`} aria-pressed={activeEffectColorIndex === index}
                    onClick={() => { setActiveEffectColorIndex(index); setDraft(colorDraft(color)); }}>
                    <span className="color-picker-swatch" style={{ backgroundColor: formatHexColor(color) }} aria-hidden="true" />
                    {formatHexColor(color)}
                  </Button>
                  {(selectedEffect === 'color-cycle' || selectedEffect === 'sequence') && effectColors.length > 2 &&
                    <Button size="small" aria-label={`Remove color ${index + 1}`} onClick={() => {
                      const colors = effectColors.filter((_, item) => item !== index);
                      setEffectColors(colors);
                      scheduleEffect(effectConfiguration(selectedEffect, colors, brightnessPercent, speed));
                      setActiveEffectColorIndex(current => current >= effectColors.length - 1 ? 0 : current > index ? current - 1 : current);
                    }}>Remove</Button>}
                </span>)}
                {(selectedEffect === 'color-cycle' || selectedEffect === 'sequence') && effectColors.length < 8 &&
                  <Button onClick={() => {
                    const colors = [...effectColors, draft.preview];
                    setEffectColors(colors);
                    scheduleEffect(effectConfiguration(selectedEffect, colors, brightnessPercent, speed));
                    setActiveEffectColorIndex(effectColors.length);
                  }}>Add current color</Button>}
              </div>
              <div className="color-picker-row">
                <ColorPicker
                  value={formatHexColor(draft.preview)} disabledAlpha disabledFormat format="hex"
                  open={pickerOpen} onOpenChange={setPickerOpen}
                  onChange={color => {
                    const selected = parseHexColor(color.toHexString());
                    if (!selected) return;
                    setDraft(colorDraft(selected));
                    const colors = effectColors.map((item, index) => index === activeEffectColorIndex ? selected : item);
                    setEffectColors(colors);
                    scheduleEffect(effectConfiguration(selectedEffect, colors, brightnessPercent, speed));
                  }}
                >
                  <Button aria-expanded={pickerOpen}><span className="color-picker-swatch" style={{ backgroundColor: formatHexColor(draft.preview) }} aria-hidden="true" />Choose effect color</Button>
                </ColorPicker>
              </div>
              <div className="rgb-field">
                <label htmlFor={`${id}-effect-hex`}>Effect color HEX</label>
                <Input id={`${id}-effect-hex`} aria-label="Effect color HEX" value={draft.hex}
                  onChange={event => updateHex(event.target.value)} status={draft.invalid === 'hex' ? 'error' : undefined} />
              </div>
              <div className="rgb-inputs">
                {channels.map(channel => <div className="rgb-field" key={channel}>
                  <label htmlFor={`${id}-effect-${channel}`}>{channelLabels[channel]}</label>
                  <InputNumber<string>
                    id={`${id}-effect-${channel}`} value={draft.rgb[channel]} inputMode="numeric" stringMode min="0" max="255"
                    controls={false} keyboard={false} changeOnBlur={false} parser={value => value ?? ''}
                    formatter={(_, { userTyping, input }) => userTyping ? input : draft.rgb[channel]}
                    onInput={value => updateChannel(channel, value)} status={!validChannel(draft.rgb[channel]) ? 'error' : undefined}
                  />
                </div>)}
              </div>
            </>}
            <div className="keyboard-effect-slider">
              <label htmlFor={`${id}-brightness`}>Software brightness · {brightnessPercent}%</label>
              <Slider id={`${id}-brightness`} min={1} max={100} value={brightnessPercent} onChange={value => { if (typeof value === 'number') { setBrightnessPercent(value); scheduleEffect(effectConfiguration(selectedEffect, effectColors, value, speed)); } }} />
              <label htmlFor={`${id}-speed`}>Effect speed · {speed}</label>
              <Slider id={`${id}-speed`} min={1} max={10} value={speed} onChange={value => { if (typeof value === 'number') { setSpeed(value); scheduleEffect(effectConfiguration(selectedEffect, effectColors, brightnessPercent, value)); } }} />
            </div>
            <p className="secondary-copy">Select an effect or adjust its settings to apply. Preview alone sends no command.</p>
            {(activeSession || activity?.active || sending) && onCancel && <Button block danger onClick={() => void stopLighting()}>Stop lighting</Button>}
          </>
        ) : (
          <>
        <div className="control-section-heading"><h3 id={`${id}-color-title`}>{sustainedRgb ? 'Static color' : 'Temporary color'}</h3><Tag variant="filled">Preview</Tag></div>
        <div className="keyboard-effect-preview" style={{ background: formatHexColor(draft.preview) }} role="img" aria-label="Passive whole-board color preview; no device command sent" />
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
          {draft.invalid === 'hex' ? 'Enter a six-digit HEX color.' : draft.invalid === 'rgb' ? 'Enter whole RGB numbers from 0 to 255.' : !supported ? `Unsupported color. ${unsupportedDescription}` :
              `${formatHexColor(draft.preview)} is supported for ${sustainedRgb ? 'sustained RGB' : 'temporary RGB'}.`}
        </div>
        <Button type="primary" block disabled={!canApply} loading={sending} onClick={() => void apply()}>{sustainedRgb ? 'Apply color' : 'Apply temporary color'}</Button>
        {(boundedContinuousRgb || sustainedRgb) && (activeSession || activity?.active) && onCancel && <Button block danger onClick={() => void stopLighting()}>{sustainedRgb ? 'Stop lighting' : 'Cancel temporary color'}</Button>}
          </>
        )}
        {error && <Alert type="error" showIcon title={mode === 'effects' ? 'Lighting request failed' : 'Color request failed'} description={error} />}
        {sustainedRgb && lightingSelection && !activeSession && <Typography.Text type="secondary">Saved configuration is available. Apply it to send a new command; startup and reconnection never replay lighting writes.</Typography.Text>}
        {activeSession && <Alert showIcon type="success" title={activeSession.status === 'active' ? 'Lighting session active' : 'Starting lighting session'}
          description={`${activeSession.configuration.mode === 'effect' && activeSession.configuration.effect.effect === 'rainbow' ? 'Rainbow' : formatHexColor(activeSession.currentColor)} · ${activeSession.framesAcknowledged} frames and ${activeSession.reportsAcknowledged} protocol acknowledgements. Physical color readback is unavailable.`} />}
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

      {sustainedRgb && <section className="control-section" aria-labelledby={`${id}-lighting-presets`}>
        <h3 id={`${id}-lighting-presets`}>Saved lighting configurations</h3>
        <div className="peripheral-actions">
          <Button disabled={Boolean(metadataBlocked || !currentLightingValid)} onClick={event => openDialog(event.currentTarget, {
            title: 'Save lighting configuration', description: mode === 'static' ? formatHexColor(draft.preview) : effectLabels[selectedEffect],
            actionLabel: 'Save configuration', name: { label: 'Configuration name', initial: '' },
            confirm: name => onSaveLightingPreset(name, 'preset', currentLighting),
          })}>Save configuration</Button>
          <Button disabled={Boolean(metadataBlocked || !currentLightingValid)} onClick={event => openDialog(event.currentTarget, {
            title: 'Favorite lighting configuration', description: mode === 'static' ? formatHexColor(draft.preview) : effectLabels[selectedEffect],
            actionLabel: 'Add favorite', name: { label: 'Favorite name', initial: '' },
            confirm: name => onSaveLightingPreset(name, 'favorite', currentLighting),
          })}>Add favorite</Button>
        </div>
        {lightingPresets.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No lighting configurations saved yet" /> : (
          <ul className="keyboard-presets">
            {lightingPresets.map(preset => (
              <li key={preset.id}>
                <div className="keyboard-preset-name">
                  <span className="color-picker-swatch" style={{ background: previewFor(preset.configuration) }} aria-hidden="true" />
                  <strong>{preset.name}</strong><Tag variant="filled">{preset.category === 'favorite' ? 'Favorite' : 'Preset'}</Tag>
                </div>
                <Typography.Text type="secondary">{preset.configuration.mode === 'static' ? formatHexColor(preset.configuration.color) : effectLabels[preset.configuration.effect.effect]}</Typography.Text>
                <div className="peripheral-actions">
                  <Button disabled={!available || !writesEnabled || Boolean(metadataBlocked)} onClick={() => void applySavedConfiguration(preset.configuration)}>Apply</Button>
                  <Button disabled={Boolean(metadataBlocked)} onClick={event => openDialog(event.currentTarget, {
                    title: 'Rename lighting configuration', actionLabel: 'Save name',
                    name: { label: 'Configuration name', initial: preset.name }, confirm: name => onRenameLightingPreset(preset.id, name),
                  })}>Rename</Button>
                  <Button danger disabled={Boolean(metadataBlocked)} onClick={event => openDialog(event.currentTarget, {
                    title: 'Delete lighting configuration', actionLabel: 'Delete configuration', description: `Delete ${preset.name}?`,
                    confirm: () => onDeleteLightingPreset(preset.id),
                  })}>Delete</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>}

      <PeripheralDialog action={dialog} blocked={metadataBlocked} onClose={() => setDialog(null)}
        afterClose={() => { if (!dialogTrigger.current?.isConnected) saveButton.current?.focus(); }} />
    </Card>
  );
}
