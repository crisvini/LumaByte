import { chromium } from '@playwright/test';

const baseUrl = 'http://127.0.0.1:4780';
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
let browser;
let page;
let keyboardId;
let mixedOperationId;
let mixedGroupName;
let originalLampStates = new Map();
const result = { protocol: 'not-started', members: [], restore: [] };

async function api(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      origin: baseUrl,
      ...(options.body && { 'content-type': 'application/json' }),
      ...options.headers,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`A local qualification request failed with HTTP ${response.status}.`);
  if (response.status === 204) return undefined;
  return response.json();
}

const getState = () => api('/api/v1/state');

function mixedMemberResults(state, operationId) {
  return state.peripheralCommands?.find(command => command.operationId === operationId)?.members ?? [];
}

function safeRgbState(state, deviceId) {
  return state.devices?.find(device => device.id === deviceId)?.state;
}

function sameLampState(left, right) {
  return Boolean(left && right && left.power === right.power && left.mode === right.mode &&
    left.brightness === right.brightness && (left.mode === 'white'
      ? left.temperature === right.temperature : JSON.stringify(left.color) === JSON.stringify(right.color)));
}

function fieldMatches(state, deviceId, action) {
  const lampState = safeRgbState(state, deviceId);
  if (!lampState) return false;
  switch (action.type) {
    case 'mode': return lampState.mode === action.value;
    case 'color': return lampState.mode === 'colour' && JSON.stringify(lampState.color) === JSON.stringify(action.color);
    case 'brightness': return lampState.brightness === action.percent * 10;
    case 'temperature': return lampState.mode === 'white' && lampState.temperature === action.value;
    case 'power': return lampState.power === action.value;
    default: return false;
  }
}

async function waitFor(predicate, timeoutMs, failureMessage) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const state = await getState();
    const value = predicate(state);
    if (value) return { state, value, elapsedMs: Date.now() - startedAt };
    await pause(250);
  }
  throw new Error(failureMessage);
}

async function sendLampAction(deviceId, action) {
  const accepted = await api('/api/v1/commands', {
    method: 'POST',
    body: JSON.stringify({ target: { type: 'device', deviceId }, action }),
  });
  if (typeof accepted?.commandId !== 'string') throw new Error('A lamp restoration action was not accepted.');
  return accepted.commandId;
}

async function restoreLamp(deviceId, expected) {
  const current = safeRgbState(await getState(), deviceId);
  if (!current) throw new Error('A lamp state is unavailable for safe restoration.');

  const actions = [];
  if (current.mode !== expected.mode) actions.push({ type: 'mode', value: expected.mode });
  if (expected.mode === 'colour' && JSON.stringify(current.color) !== JSON.stringify(expected.color)) {
    actions.push({ type: 'color', color: expected.color });
  }
  if (expected.mode === 'white' && current.temperature !== expected.temperature) {
    actions.push({ type: 'temperature', value: expected.temperature });
  }
  if (current.brightness !== expected.brightness) {
    actions.push({ type: 'brightness', percent: Math.round(expected.brightness / 10) });
  }
  if (current.power !== expected.power) actions.push({ type: 'power', value: expected.power });

  for (const action of actions) {
    await sendLampAction(deviceId, action);
    await waitFor(state => fieldMatches(state, deviceId, action), 10_000,
      'A lamp restoration change was not confirmed by a subsequent device read.');
    result.restore.push({ action: action.type, confirmed: true });
  }

  const finalState = safeRgbState(await getState(), deviceId);
  const matches = sameLampState(finalState, expected);
  result.restore.push({ stateMatchedOriginal: matches });
  if (!matches) throw new Error('A lamp did not return to its exact pre-test state.');
}

async function restoreAllLamps() {
  const failures = [];
  for (const [deviceId, expected] of originalLampStates) {
    try { await restoreLamp(deviceId, expected); }
    catch { failures.push('lamp-restoration-unconfirmed'); }
  }
  if (failures.length) throw new Error('At least one original lamp state could not be confirmed after the mixed-group test.');
}

async function countdown(stage) {
  process.stdout.write(`${stage}: `);
  for (let second = 5; second > 0; second -= 1) {
    process.stdout.write(`${second} `);
    await pause(1_000);
  }
  process.stdout.write('go\n');
}

try {
  const health = await api('/api/v1/health');
  const initialState = await getState();
  if (health.status !== 'ok' || initialState.peripheralSubsystem?.sustainedRgb !== true ||
      (initialState.activeKeyboardLightingSessions ?? []).length !== 0) {
    throw new Error('The production mixed-group preflight did not pass.');
  }

  const keyboardMember = initialState.peripherals?.find(item =>
    item.model === 'Mancer Ghoul MK2' && item.connectionState === 'connected');
  const group = initialState.groups?.find(item => {
    const members = item.members ?? [];
    return members.filter(member => member.type === 'lamp').length === 2 &&
      members.filter(member => member.type === 'keyboard').length === 1;
  });
  if (!keyboardMember || !group) throw new Error('The connected keyboard or qualified mixed group is unavailable.');
  keyboardId = keyboardMember.id;
  mixedGroupName = group.name;
  const lamps = group.members.filter(member => member.type === 'lamp');
  for (const member of lamps) {
    const device = initialState.devices?.find(item => item.id === member.id);
    if (!device || device.availability !== 'online' || !device.state) throw new Error('Every mixed-group lamp must have an online, known state.');
    originalLampStates.set(member.id, structuredClone(device.state));
  }

  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Groups', exact: true }).click();
  const groupCard = page.locator('article').filter({ hasText: mixedGroupName });
  await groupCard.getByRole('button', { name: `Open controls for ${mixedGroupName}` }).click();
  await page.getByRole('textbox', { name: 'Shared HEX color' }).fill('#4080C0');
  await countdown('Apply mixed-group color through production UI');
  const responsePromise = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/commands') && response.request().method() === 'POST' && response.status() === 202);
  await page.getByRole('button', { name: 'Apply shared color' }).click();
  const response = await responsePromise;
  const accepted = await response.json();
  mixedOperationId = accepted.commandId;
  if (typeof mixedOperationId !== 'string') throw new Error('The mixed-group operation did not return its command identity.');

  const settled = await waitFor(state => {
    const members = mixedMemberResults(state, mixedOperationId);
    const lamps = members.filter(item => item.member.type === 'lamp');
    const lampsSettled = lamps.length === 2 && lamps
      .every(item => !['requested', 'pending', 'transmitting'].includes(item.status));
    const session = state.activeKeyboardLightingSessions?.find(item => item.keyboardId === keyboardId &&
      item.operationId === mixedOperationId);
    return lampsSettled && session?.status === 'active' && session.framesAcknowledged > 0
      ? { members, session } : undefined;
  }, 20_000, 'Mixed-group lamp outcomes and keyboard frame acknowledgements did not settle.');

  const outcomes = settled.value.members.map(item => ({
    type: item.member.type,
    status: item.status,
    ...(item.keyboardFramesAcknowledged !== undefined && { frames: item.keyboardFramesAcknowledged }),
    ...(item.keyboardAcknowledgedReports !== undefined && { acknowledgements: item.keyboardAcknowledgedReports }),
  }));
  result.protocol = 'acknowledged';
  result.members = outcomes;
  result.mixedMemberRows = await page.getByRole('list', { name: 'Individual operation results' }).first().getByRole('listitem').count();

  await page.getByRole('button', { name: 'Peripherals', exact: true }).click();
  const keyboardCard = page.locator('article').filter({ hasText: 'Mancer Ghoul MK2' });
  await keyboardCard.getByRole('button', { name: /^Open controls for / }).click();
  const controls = page.getByRole('complementary', { name: 'Keyboard controls' });
  await countdown('Stop mixed-group keyboard lighting');
  await controls.getByRole('button', { name: 'Stop lighting' }).click();
  await waitFor(state => !state.activeKeyboardLightingSessions?.some(item => item.keyboardId === keyboardId),
    5_000, 'The mixed-group keyboard lighting session did not stop.');
  await restoreAllLamps();
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (error) {
  process.stderr.write(`Mixed-group qualification stopped: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode = 1;
} finally {
  try {
    if (keyboardId) {
      const state = await getState();
      const session = state.activeKeyboardLightingSessions?.find(item => item.keyboardId === keyboardId);
      if (session) {
        await api(`/api/v1/keyboard-commands/${encodeURIComponent(session.operationId)}/cancel`, {
          method: 'POST', body: '{}',
        });
      }
    }
  } catch {
    process.stderr.write('Keyboard session cleanup could not be confirmed.\n');
  }
  try { await restoreAllLamps(); }
  catch { process.stderr.write('Lamp restoration could not be fully confirmed.\n'); }
  await browser?.close().catch(() => {});
}
