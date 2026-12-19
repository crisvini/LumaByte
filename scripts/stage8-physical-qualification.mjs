import { chromium } from '@playwright/test';

const baseUrl = 'http://127.0.0.1:4780';
const preflightOnly = process.argv.includes('--preflight');
const effectsOnly = process.argv.includes('--effects-only');
const settingsOnly = process.argv.includes('--settings-only');
const reapplySavedOnly = process.argv.includes('--reapply-saved');
const firstEffect = process.argv.find(argument => argument.startsWith('--from='))?.slice('--from='.length) ?? 'Rainbow';
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
let browser;
let page;
let currentOperationId;
let currentKeyboardId;
let currentStage = 'preflight';
const results = [];

async function getState() {
  const response = await fetch(`${baseUrl}/api/v1/state`, {
    headers: { origin: baseUrl }, signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('The production state request failed.');
  return response.json();
}

async function countdown(stage) {
  currentStage = stage;
  process.stdout.write(`${stage}: `);
  for (let second = 5; second > 0; second -= 1) {
    process.stdout.write(`${second} `);
    await pause(1_000);
  }
  process.stdout.write('go\n');
}

async function waitForSession(matches, previousOperationIds) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 20_000) {
    const state = await getState();
    const command = [...(state.peripheralCommands ?? [])].reverse().find(item =>
      !previousOperationIds.has(item.operationId) && item.target?.type === 'keyboard' &&
      item.target.keyboardId === currentKeyboardId &&
      (item.action?.type === 'keyboard-lighting' || item.action?.type === 'color') &&
      matches({ configuration: item.action.type === 'color'
        ? { mode: 'static', color: item.action.color } : item.action.configuration }));
    if (command) currentOperationId = command.operationId;
    const session = state.activeKeyboardLightingSessions?.find(item =>
      item.operationId === command?.operationId && item.keyboardId === currentKeyboardId &&
      item.status === 'active' && item.framesAcknowledged > 0 && matches(item));
    if (session) {
      currentOperationId = session.operationId;
      return session;
    }
    await pause(250);
  }
  throw new Error('The lighting operation did not acknowledge a complete frame.');
}

async function recordSession(stage, session, durationMs = 6_000) {
  const startedAt = Date.now();
  await pause(durationMs);
  const state = await getState();
  const current = state.activeKeyboardLightingSessions?.find(item => item.operationId === session.operationId);
  if (!current || current.status !== 'active') throw new Error('The lighting session ended unexpectedly.');
  results.push({ stage, observedSeconds: Math.round((Date.now() - startedAt) / 1_000),
    framesAcknowledged: current.framesAcknowledged, reportsAcknowledged: current.reportsAcknowledged });
  process.stdout.write(`${stage}: ${current.framesAcknowledged} complete frames, ${current.reportsAcknowledged} protocol ACKs.\n`);
}

async function applyStatic(color, stage) {
  await countdown(stage);
  currentStage = `${stage}: editing the color control`;
  const controls = page.getByRole('complementary', { name: 'Keyboard controls' });
  const previousOperationIds = new Set((await getState()).peripheralCommands?.map(item => item.operationId) ?? []);
  await controls.getByLabel('HEX color').fill(color);
  currentStage = `${stage}: submitting through the production interface`;
  await controls.getByRole('button', { name: 'Apply color' }).click();
  const expected = { red: Number.parseInt(color.slice(1, 3), 16), green: Number.parseInt(color.slice(3, 5), 16), blue: Number.parseInt(color.slice(5, 7), 16) };
  const session = await waitForSession(item => item.configuration.mode === 'static' &&
    item.configuration.color.red === expected.red && item.configuration.color.green === expected.green && item.configuration.color.blue === expected.blue,
  previousOperationIds);
  await recordSession(stage, session);
  return session;
}

async function selectEffect(label) {
  currentStage = `${label}: opening effect selector`;
  const controls = page.getByRole('complementary', { name: 'Keyboard controls' });
  await controls.getByLabel('Effect', { exact: true }).click();
  currentStage = `${label}: selecting effect`;
  const option = page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: label });
  await option.click();
  await pause(250);
}

async function applyEffect(label, stage, expected = {}) {
  await countdown(stage);
  currentStage = `${stage}: checking the production control`;
  const controls = page.getByRole('complementary', { name: 'Keyboard controls' });
  const applyButton = controls.getByRole('button', { name: 'Apply effect' });
  const buttonCount = await applyButton.count();
  const buttonVisible = buttonCount === 1 && await applyButton.isVisible();
  let buttonEnabled = buttonCount === 1 && await applyButton.isEnabled();
  const enableStartedAt = Date.now();
  while (buttonVisible && !buttonEnabled && Date.now() - enableStartedAt < 15_000) {
    await pause(250);
    buttonEnabled = await applyButton.isEnabled();
  }
  process.stdout.write(`${stage}: Apply control visible=${buttonVisible}, enabled=${buttonEnabled}.\n`);
  if (!buttonVisible || !buttonEnabled) {
    const state = await getState();
    const effectColorInput = controls.getByLabel('Effect color HEX');
    const effectColorCount = await controls.locator('[aria-label="Effect colors"] .keyboard-effect-color').count();
    const effectColorInvalid = (await effectColorInput.count()) === 1 &&
      await effectColorInput.getAttribute('aria-invalid') === 'true';
    const feedbackErrors = await controls.getByText(/Enter a six-digit HEX color|Enter whole RGB numbers|Unsupported color/).count();
    const keyboard = state.peripherals?.find(item => item.id === currentKeyboardId);
    process.stdout.write(JSON.stringify({ effectControlDiagnostics: { effectColorCount, effectColorInvalid,
      feedbackErrors: feedbackErrors > 0, connected: keyboard?.connectionState === 'connected',
      writesEnabled: state.peripheralSubsystem?.writesEnabled === true,
      sustainedRgb: state.peripheralSubsystem?.sustainedRgb === true,
      connectionState: keyboard?.connectionState ?? 'missing', availability: keyboard?.availability ?? 'missing',
      subsystemState: state.peripheralSubsystem?.state ?? 'unknown',
      activeSessionCount: state.activeKeyboardLightingSessions?.length ?? 0 } }) + '\n');
    throw new Error('The production effect Apply control is unavailable.');
  }
  const previousOperationIds = new Set((await getState()).peripheralCommands?.map(item => item.operationId) ?? []);
  currentStage = `${stage}: submitting through the production interface`;
  await applyButton.click({ timeout: 5_000 });
  const expectedEffect = ({ Rainbow: 'rainbow', Breathing: 'breathing', Pulse: 'pulse', 'Color Cycle': 'color-cycle', 'Custom Sequence': 'sequence' })[label];
  currentStage = `${stage}: waiting for the first acknowledged frame`;
  const session = await waitForSession(item => item.configuration.mode === 'effect' &&
    item.configuration.effect.effect === expectedEffect &&
    (expected.colorCount === undefined || item.configuration.effect.colors.length === expected.colorCount) &&
    (expected.brightnessPercent === undefined || item.configuration.effect.brightnessPercent === expected.brightnessPercent) &&
    (expected.speed === undefined || item.configuration.effect.speed === expected.speed), previousOperationIds);
  await recordSession(stage, session);
  return session;
}

async function setEffectColor(index, color) {
  const controls = page.getByRole('complementary', { name: 'Keyboard controls' });
  await controls.getByRole('button', { name: `Edit effect color ${index}` }).click();
  await controls.getByLabel('Effect color HEX').fill(color);
}

async function setSlider(controls, index, value, minimum, maximum, label) {
  const sliders = controls.getByRole('slider');
  const count = await sliders.count();
  if (count < index + 1) throw new Error(`The ${label} slider is unavailable.`);
  const initial = Number(await sliders.nth(index).getAttribute('aria-valuenow'));
  process.stdout.write(`${label} slider: ${initial} -> ${value} (${count} controls).\n`);
  const direction = value - initial;
  if (direction === 0) return;
  const useHome = value === minimum || (initial - minimum + value - minimum) <= (maximum - initial + maximum - value);
  const edge = useHome ? minimum : maximum;
  const step = value >= edge ? 'ArrowRight' : 'ArrowLeft';
  await controls.getByRole('slider').nth(index).press(useHome ? 'Home' : 'End');
  const steps = Math.abs(value - edge);
  for (let current = 0; current < steps; current += 1) {
    try { await controls.getByRole('slider').nth(index).press(step); }
    catch { throw new Error(`The ${label} slider disappeared at step ${current + 1} of ${steps} (${await controls.getByRole('slider').count()} controls remain).`); }
  }
  const after = Number(await controls.getByRole('slider').nth(index).getAttribute('aria-valuenow'));
  if (after !== value) throw new Error(`The ${label} slider stopped at an unexpected value.`);
}

async function saveNamedItem(buttonName, dialogName, inputName, value, confirmName) {
  const controls = page.getByRole('complementary', { name: 'Keyboard controls' });
  await controls.getByRole('button', { name: buttonName, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: dialogName });
  await dialog.getByLabel(inputName).fill(value);
  await dialog.getByRole('button', { name: confirmName, exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
}

async function stopLighting(stage) {
  await countdown(stage);
  const controls = page.getByRole('complementary', { name: 'Keyboard controls' });
  await controls.getByRole('button', { name: 'Stop lighting' }).click();
  const startedAt = Date.now();
  while (Date.now() - startedAt < 5_000) {
    const state = await getState();
    if (!state.activeKeyboardLightingSessions?.some(item => item.keyboardId === currentKeyboardId)) {
      currentOperationId = undefined;
      process.stdout.write(`${stage}: active session released in ${Date.now() - startedAt}ms.\n`);
      return;
    }
    await pause(100);
  }
  throw new Error('The lighting session did not release after Stop.');
}

async function stopAfterFailure() {
  try {
    if (currentOperationId) {
      await fetch(`${baseUrl}/api/v1/keyboard-commands/${encodeURIComponent(currentOperationId)}/cancel`, {
        method: 'POST', headers: { origin: baseUrl, 'content-type': 'application/json' }, body: '{}',
        signal: AbortSignal.timeout(5_000),
      });
    }
  } catch {
    // The manager's session cleanup remains the final fallback if the local cancellation request cannot be delivered.
  }
}

try {
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const mutatingRequests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/v1/') && !['GET', 'HEAD'].includes(request.method())) mutatingRequests.push(request.method());
  });
  const initialState = await getState();
  const keyboard = initialState.peripherals?.find(item => item.model === 'Mancer Ghoul MK2' && item.connectionState === 'connected');
  if (initialState.peripheralSubsystem?.sustainedRgb !== true || !keyboard ||
      (initialState.activeKeyboardLightingSessions ?? []).length !== 0) throw new Error('Production physical preflight did not pass.');
  currentKeyboardId = keyboard.id;
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Peripherals', exact: true }).click();
  const keyboardCard = page.locator('article').filter({ hasText: 'Mancer Ghoul MK2' });
  await keyboardCard.getByRole('button', { name: /^Open controls for / }).click();
  const controls = page.getByRole('complementary', { name: 'Keyboard controls' });
  if (!await controls.isVisible()) throw new Error('Production keyboard controls did not open.');
  if (preflightOnly) {
    await controls.getByText('Effects', { exact: true }).click();
    await controls.getByLabel('Effect', { exact: true }).click();
    const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option');
    const count = await options.count();
    if (count !== 5) throw new Error('The complete software effect selector did not open.');
    const selectedEffect = process.argv.includes('--custom') ? 'Custom Sequence'
      : process.argv.includes('--pulse') ? 'Pulse' : 'Rainbow';
    await options.filter({ hasText: selectedEffect }).click();
    if (selectedEffect === 'Custom Sequence') {
      await setEffectColor(1, '#FF0000');
      await setEffectColor(2, '#0000FF');
    }
    const applyEnabled = await controls.getByRole('button', { name: 'Apply effect' }).isEnabled();
    const colorCount = await controls.locator('[aria-label="Effect colors"] .keyboard-effect-color').count();
    const sliderCount = await controls.getByRole('slider').count();
    const sliderLabels = await controls.locator('.keyboard-effect-slider').innerText().catch(() => 'unavailable');
    const savedItems = controls.locator('.keyboard-presets > li');
    const savedItemCount = await savedItems.count();
    let sliderDebug;
    if (process.argv.includes('--slider-debug')) {
      const slider = controls.getByRole('slider').first();
      const before = await slider.getAttribute('aria-valuenow');
      await slider.focus();
      await slider.press('ArrowLeft');
      await pause(250);
      sliderDebug = { before, after: await controls.getByRole('slider').first().getAttribute('aria-valuenow'),
        controlsAfter: await controls.getByRole('slider').count() };
      await setSlider(controls, 0, 25, 1, 100, 'Software brightness debug');
      await setSlider(controls, 1, 1, 1, 10, 'Software speed debug');
    }
    if (mutatingRequests.length !== 0) throw new Error('Passive production preflight sent a mutation.');
    process.stdout.write(JSON.stringify({ preflight: 'passed', connectedKeyboard: true, sustainedRgb: true,
      effects: 5, selectedEffect, applyEnabled, colorCount, sliderCount, sliderLabels,
      savedItemCount,
      ...(sliderDebug && { sliderDebug }), savedLightingControls: true, mutatingRequests: 0 }) + '\n');
  } else if (reapplySavedOnly) {
    const savedPreset = [...(initialState.keyboardLightingPresets ?? [])].reverse().find(item =>
      item.name === 'Stage 8 Qualification' && item.category === 'preset' && item.configuration.mode === 'effect' &&
      item.configuration.effect.effect === 'sequence' && item.configuration.effect.colors.length === 8 &&
      item.configuration.effect.speed === 10);
    if (!savedPreset) throw new Error('The previously saved sequence configuration is unavailable after backend restart.');
    const savedRows = controls.locator('.keyboard-presets > li').filter({ hasText: 'Stage 8 Qualification' });
    currentStage = 'waiting for saved lighting to recover in the interface';
    await savedRows.first().waitFor({ state: 'visible', timeout: 15_000 })
      .catch(() => { throw new Error('The saved lighting configuration did not recover in the interface.'); });
    const previousOperationIds = new Set(initialState.peripheralCommands?.map(item => item.operationId) ?? []);
    await countdown('Explicitly reapply saved lighting after backend restart');
    await savedRows.last().getByRole('button', { name: 'Apply' }).click();
    const session = await waitForSession(item => JSON.stringify(item.configuration) === JSON.stringify(savedPreset.configuration), previousOperationIds);
    await recordSession('Saved configuration after backend restart', session);
    if (process.argv.includes('--leave-active')) {
      process.stdout.write(`${JSON.stringify({ recovery: 'passed', explicitApply: true, leftActiveForGracefulShutdown: true, operations: results })}\n`);
    } else {
      await stopLighting('Stop after backend restart recovery');
      process.stdout.write(`${JSON.stringify({ recovery: 'passed', explicitApply: true, stopLatencyMeasured: true, operations: results })}\n`);
    }
  } else {
    let sequenceSession;
    if (!effectsOnly && !settingsOnly) {
      await controls.getByText('Static', { exact: true }).click();
      await applyStatic('#FF0000', 'Static red');
      await applyStatic('#4080C0', 'Static color replacement');
    }
    if (!settingsOnly) {
      currentStage = 'opening software effects';
      await controls.getByText('Effects', { exact: true }).click();
      const standardEffects = ['Rainbow', 'Breathing', 'Pulse', 'Color Cycle'];
      const firstEffectIndex = standardEffects.indexOf(firstEffect);
      if (firstEffectIndex >= 0) {
        for (const effect of standardEffects.slice(firstEffectIndex)) {
          await selectEffect(effect);
          await applyEffect(effect, effect);
        }
      } else if (firstEffect !== 'custom') {
        throw new Error('The requested starting effect is unavailable.');
      }

      await selectEffect('Custom Sequence');
      await setEffectColor(1, '#FF0000');
      await setEffectColor(2, '#0000FF');
      sequenceSession = await applyEffect('Custom Sequence', 'Custom sequence, two colors', { colorCount: 2 });

      const palette = ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#00FFFF', '#FF00FF', '#FF8000', '#FFFFFF'];
      for (let count = 2; count < palette.length; count += 1) await controls.getByRole('button', { name: 'Add current color' }).click();
      for (let index = 0; index < palette.length; index += 1) await setEffectColor(index + 1, palette[index]);
      sequenceSession = await applyEffect('Custom Sequence', 'Custom sequence, eight colors', { colorCount: 8 });
      await saveNamedItem('Save configuration', 'Save lighting configuration', 'Configuration name',
        'Stage 8 Qualification', 'Save configuration');
      await saveNamedItem('Add favorite', 'Favorite lighting configuration', 'Favorite name',
        'Stage 8 Favorite', 'Add favorite');
    } else {
      currentStage = 'opening software effects for parameter qualification';
      await controls.getByText('Effects', { exact: true }).click();
    }

    currentStage = 'setting minimum software brightness and speed';
    const sliders = controls.getByRole('slider');
    if (await sliders.count() < 2) throw new Error('Both software parameter sliders must be present.');
    await selectEffect('Rainbow');
    process.stdout.write(`Parameter controls after effect selection: ${await sliders.count()} sliders.\n`);
    currentStage = 'setting software brightness';
    await setSlider(controls, 0, 25, 1, 100, 'Software brightness');
    currentStage = 'setting software speed';
    await setSlider(controls, 1, 1, 1, 10, 'Software speed');
    await applyEffect('Rainbow', 'Brightness 25 percent, speed 1', { brightnessPercent: 25, speed: 1 });
    currentStage = 'setting maximum software brightness and speed';
    await setSlider(controls, 0, 100, 1, 100, 'Software brightness');
    await setSlider(controls, 1, 10, 1, 10, 'Software speed');
    await applyEffect('Rainbow', 'Brightness 100 percent, speed 10', { brightnessPercent: 100, speed: 10 });

    await stopLighting('Stop before saved lighting reload');
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Peripherals', exact: true }).click();
    await page.locator('article').filter({ hasText: 'Mancer Ghoul MK2' }).getByRole('button', { name: /^Open controls for / }).click();
    const recoveredControls = page.getByRole('complementary', { name: 'Keyboard controls' });
    const savedConfigurations = recoveredControls.locator('.keyboard-presets > li').filter({ hasText: 'Stage 8 Qualification' });
    await savedConfigurations.last().waitFor({ state: 'visible', timeout: 15_000 })
      .catch(() => { throw new Error('Saved lighting did not recover after browser reload.'); });
    const previousOperationIds = new Set((await getState()).peripheralCommands?.map(item => item.operationId) ?? []);
    await countdown('Apply saved lighting explicitly');
    await savedConfigurations.last().getByRole('button', { name: 'Apply' }).click();
    sequenceSession = await waitForSession(item => item.configuration.mode === 'effect' &&
      item.configuration.effect.effect === 'sequence' && item.configuration.effect.colors.length === 8 &&
      item.configuration.effect.speed === 10, previousOperationIds);
    await recordSession('Saved lighting reapply', sequenceSession);
    await stopLighting('Stop and verify session cleanup');
    if (mutatingRequests.length < (settingsOnly ? 3 : 8)) throw new Error('The production UI did not issue the expected explicit lighting requests.');
    process.stdout.write(JSON.stringify({ physicalUiBatch: 'completed', operations: results,
      stopLatencyMeasured: true, savedConfigurationReloaded: true, favoriteSaved: true }) + '\n');
  }
} catch (error) {
  await stopAfterFailure();
  const diagnostic = error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, '[local URL]').slice(0, 240) : 'Unknown automation error';
  process.stderr.write(`Production UI qualification stopped safely during ${currentStage}: ${diagnostic}. No visual result was inferred.\n`);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
}
