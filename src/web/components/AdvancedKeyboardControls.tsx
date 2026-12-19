import { DeleteOutlined, EditOutlined, StarFilled } from '@ant-design/icons';
import { Button, Card, ColorPicker, Segmented, Select, Slider } from 'antd';
import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEffectConfiguration, KeyboardLightingConfiguration, RgbColor } from '../../shared/contracts.js';
import {
  animationSpeed, directionLabels, isKeyboardLightingConfiguration, lightingNames, scaleNonblack, visibleEffect,
  type VisibleEffect,
} from '../../shared/keyboard-lighting.js';
import { keyboardConnected, keyboardSupportsColor } from '../keyboard.js';
import { formatHexColor, parseHexColor } from '../lighting.js';
import type { KeyboardControlsProps } from './KeyboardControls.js';
import { KeyboardConnection } from './PeripheralGrid.js';
import { PeripheralDialog, type PeripheralDialogAction } from './PeripheralDialog.js';

const white = { red: 255, green: 255, blue: 255 };
const fullColor = new Set(['rainbow', 'flowers', 'roll', 'spectrum']);
const peak = (color: RgbColor) => Math.max(color.red, color.green, color.blue);

function defaultEffect(effect: VisibleEffect): KeyboardEffectConfiguration {
  return { effect, colors: [white], speed: 5, brightnessPercent: 100 };
}

// Only explicit interaction enters the queue. A disconnect drops every unsent change.
function useLightingQueue(props: KeyboardControlsProps, enabled: boolean) {
  const [error, setError] = useState('');
  const pending = useRef<KeyboardLightingConfiguration | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const running = useRef(false);
  const available = useRef(enabled);
  const send = useRef(props.onApplyLighting);
  send.current = props.onApplyLighting;
  available.current = enabled;

  function clear() {
    clearTimeout(timer.current);
    timer.current = undefined;
    pending.current = undefined;
  }

  useEffect(() => {
    available.current = enabled;
    return () => { available.current = false; clear(); };
  }, [enabled]);

  async function drain() {
    if (running.current || !pending.current || !available.current) return;
    const next = pending.current;
    pending.current = undefined;
    running.current = true;
    try {
      await send.current(props.keyboard.id, next);
    } catch {
      clear();
      setError('Lighting could not be updated. Check the keyboard connection and try again.');
    } finally {
      running.current = false;
      if (pending.current && !timer.current) void drain();
    }
  }

  function schedule(next: KeyboardLightingConfiguration, immediate = false) {
    clear();
    if (!available.current || !isKeyboardLightingConfiguration(next)) return;
    setError('');
    pending.current = next;
    if (immediate) void drain();
    else timer.current = setTimeout(() => { timer.current = undefined; void drain(); }, 120);
  }

  return { schedule, error, clear, busy: () => running.current || Boolean(pending.current) };
}

export function AdvancedKeyboardControls(props: KeyboardControlsProps) {
  const { keyboard, lightingSelection: saved, metadataBlocked, presets, lightingPresets, activity } = props;
  const id = useId();
  const enabled = !props.stale && props.writesEnabled !== false && keyboardConnected(keyboard);
  const queue = useLightingQueue(props, enabled);
  const choices = (keyboard.capabilities.softwareEffects ?? []).filter(visibleEffect);
  const remembered = useRef(new Map(saved?.effectSettings?.map(item => [item.effect, item])));
  const last = saved?.configuration.mode === 'effect' ? saved.configuration.effect : saved?.previousEffect;
  const [settings, setSettings] = useState(last && choices.includes(last.effect as VisibleEffect)
    ? last : defaultEffect(choices[0] ?? 'rainbow'));
  const [effects, setEffects] = useState(saved?.configuration.mode === 'effect' && choices.includes(saved.configuration.effect.effect as VisibleEffect));
  const [solid, setSolid] = useState(saved?.configuration.mode === 'static' ? saved.configuration.color : saved?.staticColor ?? white);
  const solidBase = useRef(solid);
  const [dialog, setDialog] = useState<PeripheralDialogAction | null>(null);
  const [invalid, setInvalid] = useState(false);
  const selection = JSON.stringify(saved);

  useEffect(() => {
    if (!saved || queue.busy()) return;
    for (const item of saved.effectSettings ?? []) remembered.current.set(item.effect, item);
    const config = saved.configuration;
    if (config.mode === 'static') {
      if (formatHexColor(config.color) !== formatHexColor(solid)) solidBase.current = config.color;
      setSolid(config.color);
      setEffects(false);
    } else if (visibleEffect(config.effect.effect) && choices.includes(config.effect.effect)) {
      remembered.current.set(config.effect.effect, config.effect);
      setSettings(config.effect);
      setEffects(true);
    }
  }, [selection]);

  function choose(next: KeyboardLightingConfiguration, immediate = true) {
    if (!enabled) return;
    setInvalid(false);
    setEffects(next.mode === 'effect');
    if (next.mode === 'static') {
      if (immediate) solidBase.current = next.color;
      setSolid(next.color);
    }
    else {
      remembered.current.set(settings.effect, settings);
      remembered.current.set(next.effect.effect, next.effect);
      setSettings(next.effect);
    }
    queue.schedule(next, immediate);
  }

  function change(values: Partial<KeyboardEffectConfiguration>, immediate = false) {
    choose({ mode: 'effect', effect: { ...settings, ...values } }, immediate);
  }

  const color = effects ? settings.colors[0]! : solid;
  const current: KeyboardLightingConfiguration = effects ? { mode: 'effect', effect: settings } : { mode: 'static', color: solid };
  const brightness = effects ? settings.brightnessPercent : Math.max(1, Math.round(peak(solid) / 2.55));
  const speed = Math.round(animationSpeed(settings) * 4) / 4;
  const directions = effects ? directionLabels[settings.effect] : undefined;
  const savedItems = [
    ...lightingPresets.filter(preset => preset.configuration.mode === 'static' ||
      (visibleEffect(preset.configuration.effect.effect) && choices.includes(preset.configuration.effect.effect))),
    ...presets.map(item => ({ ...item, category: 'color' as const, configuration: { mode: 'static' as const, color: item.color } })),
  ].sort((a, b) => Number(b.category === 'favorite') - Number(a.category === 'favorite'));

  function save(category: 'favorite' | 'preset' | 'color') {
    const label = category === 'favorite' ? 'Add favorite' : category === 'color' ? 'Save color' : 'Save configuration';
    setDialog({ title: label, actionLabel: label, name: { label: 'Name', initial: '' },
      confirm: name => category === 'color' ? props.onSavePreset(name, color) : props.onSaveLightingPreset(name, category, current) });
  }

  const failed = activity && ['failed', 'uncertain', 'unavailable'].includes(activity.result.status);
  return (
    <Card className="control-panel keyboard-control-panel">
      <div className="keyboard-target"><h2>{keyboard.name}</h2><KeyboardConnection keyboard={keyboard} /></div>
      <section className="keyboard-lighting" aria-label="Keyboard lighting">
        <Segmented block aria-label="Keyboard lighting mode" disabled={!enabled} value={effects ? 'effect' : 'static'}
          options={[{ label: 'Static', value: 'static' }, { label: 'Effects', value: 'effect', disabled: !choices.length }]}
          onChange={mode => choose(mode === 'static' ? { mode, color: solid } : { mode: 'effect', effect: settings })} />
        {effects && <Select<VisibleEffect> aria-label="Lighting effect" disabled={!enabled} value={settings.effect as VisibleEffect}
          options={choices.map(value => ({ value, label: lightingNames[value] }))}
          onSelect={(value: VisibleEffect) => choose({ mode: 'effect',
            effect: value === settings.effect ? settings : remembered.current.get(value) ?? defaultEffect(value) })} />}
        {(!effects || !fullColor.has(settings.effect)) &&
          <ColorPicker disabled={!enabled} disabledAlpha disabledFormat format="hex" value={formatHexColor(color)}
            getPopupContainer={trigger => trigger.closest<HTMLElement>('.glass-drawer-section') ?? document.body}
            panelRender={panel => <div ref={node => node?.querySelector('[role="slider"]')?.setAttribute('aria-label', 'Hue')}>{panel}</div>}
            onChange={value => {
              const selected = parseHexColor(value.toHexString());
              if (!selected || !keyboardSupportsColor(keyboard, selected)) { queue.clear(); setInvalid(true); return; }
              if (effects) change({ colors: [selected] });
              else { solidBase.current = selected; choose({ mode: 'static', color: selected }, false); }
            }}>
            <Button disabled={!enabled} aria-label="Choose color"><span className="color-picker-swatch" style={{ backgroundColor: formatHexColor(color) }} />{formatHexColor(color)}</Button>
          </ColorPicker>}
        {invalid && <div role="alert" className="field-error">Choose a color brighter than black.</div>}
        <div>
          <label htmlFor={id + '-brightness'}>Brightness · {brightness}%</label>
          <Slider id={id + '-brightness'} disabled={!enabled} min={1} max={100} value={brightness}
            onChange={value => effects ? change({ brightnessPercent: value })
              : choose({ mode: 'static', color: scaleNonblack(solidBase.current, value * 2.55 / peak(solidBase.current)) }, false)} />
        </div>
        {effects && settings.effect !== 'normal' && <div>
          <label htmlFor={id + '-speed'}>Speed · {speed}×</label>
          <Slider id={id + '-speed'} disabled={!enabled} min={0.25} max={5} step={0.25} value={speed}
            tooltip={{ formatter: value => String(value) + '×' }} onChange={value => change({ speedMultiplier: value })} />
        </div>}
        {directions && <Segmented<'forward' | 'reverse'> block disabled={!enabled} aria-label="Direction" value={settings.direction ?? 'forward'}
          options={[{ value: 'forward', label: directions[0] }, { value: 'reverse', label: directions[1] }]}
          onChange={direction => change({ direction }, true)} />}
        {effects && settings.effect === 'rainbow' && <div>
          <label htmlFor={id + '-size'}>Pattern size ? {settings.patternSize ?? 18}</label>
          <Slider id={id + '-size'} disabled={!enabled} min={6} max={18} value={settings.patternSize ?? 18}
            onChange={patternSize => change({ patternSize })} />
        </div>}
        {effects && settings.effect === 'stars' && <div>
          <label htmlFor={id + '-density'}>Density ? {settings.density ?? 11}</label>
          <Slider id={id + '-density'} disabled={!enabled} min={1} max={24} value={settings.density ?? 11}
            onChange={density => change({ density })} />
        </div>}
        {effects && ['stars', 'wave', 'cartoon'].includes(settings.effect) && <div>
          <label htmlFor={id + '-trail'}>Trail length ? {settings.trailLength ?? (settings.effect === 'wave' ? 7 : 8)}</label>
          <Slider id={id + '-trail'} disabled={!enabled} min={2} max={12} value={settings.trailLength ?? (settings.effect === 'wave' ? 7 : 8)}
            onChange={trailLength => change({ trailLength })} />
        </div>}
        {(queue.error || failed) && <div className="field-error" role="alert">
          {queue.error || 'Lighting was interrupted. Check the connection before selecting a new setting.'}
        </div>}
        <div className="keyboard-save-actions">
          <Button disabled={!!metadataBlocked || invalid} onClick={() => save('favorite')}>Add favorite</Button>
          <Button disabled={!!metadataBlocked || invalid} onClick={() => save(effects ? 'preset' : 'color')}>{effects ? 'Save configuration' : 'Save color'}</Button>
        </div>
        {savedItems.length > 0 && <ul className="keyboard-saved" aria-label="Favorites and saved configurations">
          {savedItems.map(item => {
            const isColor = item.category === 'color';
            return <li key={item.category + item.id}>
              <Button type="text" disabled={!enabled} onClick={() => choose(item.configuration)}>
                {item.category === 'favorite' && <StarFilled aria-label="Favorite" />}
                {item.configuration.mode === 'static' && <span className="color-picker-swatch" style={{ background: formatHexColor(item.configuration.color) }} />}
                <span>{item.name}</span>
              </Button>
              <Button type="text" disabled={!!metadataBlocked} aria-label={'Rename ' + item.name} icon={<EditOutlined />}
                onClick={() => setDialog({ title: 'Rename', actionLabel: 'Save name', name: { label: 'Name', initial: item.name },
                  confirm: name => (isColor ? props.onRenamePreset : props.onRenameLightingPreset)(item.id, name) })} />
              <Button type="text" danger disabled={!!metadataBlocked} aria-label={'Delete ' + item.name} icon={<DeleteOutlined />}
                onClick={() => setDialog({ title: 'Delete ' + item.name + '?', actionLabel: 'Delete',
                  confirm: () => (isColor ? props.onDeletePreset : props.onDeleteLightingPreset)(item.id) })} />
            </li>;
          })}
        </ul>}
      </section>
      <PeripheralDialog action={dialog} blocked={metadataBlocked} onClose={() => setDialog(null)} />
    </Card>
  );
}
