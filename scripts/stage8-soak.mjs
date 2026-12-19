import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';

const port = Number(process.argv[2] ?? '4780');
if (!Number.isInteger(port) || (port !== 4780 && port !== 4781)) {
  throw new Error('Choose the local production port 4780 or development port 4781.');
}

const baseUrl = `http://127.0.0.1:${port}`;
const phaseDurationMs = 30 * 60 * 1_000;
const pollIntervalMs = 1_000;
const sampleIntervalMs = 60 * 1_000;
const sampleScript = join(dirname(fileURLToPath(import.meta.url)), 'stage8-soak-process.ps1');
const wait = durationMs => new Promise(resolve => setTimeout(resolve, durationMs));

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        origin: baseUrl,
        ...(options.body && { 'content-type': 'application/json' }),
        ...options.headers,
      },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('The local LumaByte service did not answer the validation request.');
  }
  if (!response.ok) throw new Error(`The local LumaByte request failed with HTTP ${response.status}.`);
  if (response.status === 204) return undefined;
  try { return await response.json(); }
  catch { throw new Error('The local LumaByte service returned an invalid validation response.'); }
}

const getState = () => request('/api/v1/state');

function requireSustainedProfile(health, state) {
  if (health.status !== 'ok') throw new Error('LumaByte health is not ok.');
  if (state.peripheralSubsystem?.sustainedRgb !== true) throw new Error('The sustained lighting profile is not enabled.');
  const keyboards = Array.isArray(state.peripherals) ? state.peripherals : [];
  const keyboard = keyboards.find(item => item.model === 'Mancer Ghoul MK2' && item.connectionState === 'connected');
  if (!keyboard) throw new Error('The registered keyboard is not connected.');
  if ((state.activeKeyboardLightingSessions ?? []).length !== 0) throw new Error('A keyboard lighting operation is already active.');
  return keyboard;
}

function sampleProcessTree() {
  let output;
  try {
    output = execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', sampleScript, '-Port', String(port),
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(output);
  } catch {
    throw new Error('The LumaByte resource sample could not be collected.');
  }
}

async function startOperation(keyboardId, configuration) {
  const operationStartedAt = performance.now();
  const accepted = await request(`/api/v1/peripherals/${encodeURIComponent(keyboardId)}/lighting`, {
    method: 'POST', body: JSON.stringify({ configuration }),
  });
  if (!accepted || typeof accepted.commandId !== 'string') throw new Error('The lighting operation was not accepted.');
  const operationId = accepted.commandId;
  currentOperationId = operationId;
  const acknowledgementWaitStartedAt = performance.now();
  while (performance.now() - acknowledgementWaitStartedAt < 20_000) {
    const state = await getState();
    const session = state.activeKeyboardLightingSessions?.find(item => item.operationId === operationId);
    if (session?.status === 'active' && session.framesAcknowledged > 0) return { operationId, session, startedAt: operationStartedAt };
    await wait(250);
  }
  throw new Error('The lighting operation did not acknowledge its first complete frame.');
}

async function stopOperation(operationId) {
  await request(`/api/v1/keyboard-commands/${encodeURIComponent(operationId)}/cancel`, {
    method: 'POST', body: '{}',
  });
}

function emptyResourceSummary() {
  return { samples: 0, cpuPercentTotal: 0, cpuPercentMaximum: 0, privateBytesMaximum: 0, handlesMaximum: 0,
    first: null, last: null };
}

function addResourceSample(summary, sample, previous) {
  if (sample.otherLumaByteListener || sample.competingRgbSoftware) {
    throw new Error('A development backend or RGB control application is competing for the production test.');
  }
  if (!summary.first) summary.first = sample;
  summary.last = sample;
  summary.samples += 1;
  summary.privateBytesMaximum = Math.max(summary.privateBytesMaximum, sample.privateBytes);
  summary.handlesMaximum = Math.max(summary.handlesMaximum, sample.handleCount);
  if (previous) {
    const elapsedSeconds = (Date.parse(sample.sampledAtUtc) - Date.parse(previous.sampledAtUtc)) / 1_000;
    const cpuPercent = elapsedSeconds > 0 ? Math.max(0, (sample.cpuSeconds - previous.cpuSeconds) / elapsedSeconds * 100) : 0;
    summary.cpuPercentTotal += cpuPercent;
    summary.cpuPercentMaximum = Math.max(summary.cpuPercentMaximum, cpuPercent);
  }
}

function phaseMetrics(session, elapsedMs) {
  const metrics = session.metrics ?? {};
  return {
    elapsedSeconds: Math.round(elapsedMs / 1_000),
    framesAcknowledged: session.framesAcknowledged,
    reportsAcknowledged: session.reportsAcknowledged,
    reportsPerFrame: session.framesAcknowledged ? session.reportsAcknowledged / session.framesAcknowledged : null,
    frameStartsPerSecond: elapsedMs > 0 && typeof metrics.frameStartCount === 'number'
      ? metrics.frameStartCount / (elapsedMs / 1_000) : null,
    framesAcknowledgedPerSecond: elapsedMs > 0 ? session.framesAcknowledged / (elapsedMs / 1_000) : 0,
    reportsAcknowledgedPerSecond: elapsedMs > 0 ? session.reportsAcknowledged / (elapsedMs / 1_000) : 0,
    intervalMs: metrics.frameSchedulingIntervalMs ?? null,
    frameStartCount: metrics.frameStartCount ?? null,
    missedFrameSlots: metrics.missedFrameSlots ?? null,
    maximumStartLatenessMs: metrics.maximumStartLatenessMs ?? null,
    meanFrameIntervalMs: metrics.meanFrameIntervalMs ?? null,
    minimumFrameIntervalMs: metrics.minimumFrameIntervalMs ?? null,
    maximumFrameIntervalMs: metrics.maximumFrameIntervalMs ?? null,
    transportErrorCount: metrics.transportErrorCount ?? null,
  };
}

async function runPhase(name, operationId, startedAt, durationMs, resources, resourceState) {
  let latestSession;
  let lastProgressAt = startedAt;
  let lastSampleAt = startedAt;
  while (performance.now() - startedAt < durationMs) {
    await wait(pollIntervalMs);
    const state = await getState();
    const session = state.activeKeyboardLightingSessions?.find(item => item.operationId === operationId);
    if (!session || session.status !== 'active') throw new Error('The active lighting session ended before the phase completed.');
    latestSession = session;
    const now = performance.now();
    if (now - lastSampleAt >= sampleIntervalMs) {
      const sample = sampleProcessTree();
      addResourceSample(resources, sample, resourceState.previous);
      resourceState.previous = sample;
      lastSampleAt = now;
    }
    if (now - lastProgressAt >= 60_000) {
      const metrics = phaseMetrics(session, now - startedAt);
      process.stdout.write(`${name}: ${metrics.elapsedSeconds}s, ${metrics.framesAcknowledged} frames, ` +
        `${metrics.reportsAcknowledged} ACKs, ${metrics.missedFrameSlots} missed slots, ` +
        `${metrics.maximumStartLatenessMs}ms maximum lateness, ${metrics.transportErrorCount} transport errors.\n`);
      lastProgressAt = now;
    }
  }
  if (!latestSession) throw new Error('No lighting progress was observed.');
  const finalState = await getState();
  const finalSession = finalState.activeKeyboardLightingSessions?.find(item => item.operationId === operationId);
  if (!finalSession) throw new Error('The lighting session ended at a phase boundary.');
  return phaseMetrics(finalSession, performance.now() - startedAt);
}

async function waitForNoActiveSession(operationId, timeoutMs) {
  const startedAt = performance.now();
  while (performance.now() - startedAt < timeoutMs) {
    const state = await getState();
    if (!state.activeKeyboardLightingSessions?.some(item => item.operationId === operationId)) {
      return performance.now() - startedAt;
    }
    await wait(100);
  }
  throw new Error('The lighting session did not release its active ownership after Stop.');
}

async function waitForKeyboardReady(keyboardId, timeoutMs) {
  const startedAt = performance.now();
  while (performance.now() - startedAt < timeoutMs) {
    const state = await getState();
    const keyboard = state.peripherals?.find(item => item.id === keyboardId);
    if (keyboard?.connectionState === 'connected') return performance.now() - startedAt;
    await wait(250);
  }
  throw new Error('The registered keyboard did not reconnect after cleanup.');
}

const health = await request('/api/v1/health');
const initialState = await getState();
const keyboard = requireSustainedProfile(health, initialState);
const resources = emptyResourceSummary();
const resourceState = { previous: null };
let currentOperationId;
try {
  const firstProcessSample = sampleProcessTree();
  addResourceSample(resources, firstProcessSample, null);
  resourceState.previous = firstProcessSample;

  process.stdout.write('60-minute software lighting soak started: 30 minutes static RGB, then 30 minutes at software speed 10.\n');
  const staticOperation = await startOperation(keyboard.id, { mode: 'static', color: { red: 255, green: 0, blue: 0 } });
  currentOperationId = staticOperation.operationId;
  const staticMetrics = await runPhase('static', staticOperation.operationId, staticOperation.startedAt, phaseDurationMs, resources, resourceState);

  process.stdout.write('Replacing static RGB with the fastest supported software color sequence.\n');
  const effectOperation = await startOperation(keyboard.id, {
    mode: 'effect',
    effect: {
      effect: 'sequence', colors: [{ red: 255, green: 0, blue: 0 }, { red: 0, green: 0, blue: 255 }],
      brightnessPercent: 100, speed: 10,
    },
  });
  currentOperationId = effectOperation.operationId;
  const effectMetrics = await runPhase('sequence-speed-10', effectOperation.operationId, effectOperation.startedAt, phaseDurationMs, resources, resourceState);

  process.stdout.write('Stopping the software effect and measuring cancellation and cleanup.\n');
  const cancelStartedAt = performance.now();
  await stopOperation(effectOperation.operationId);
  const inactiveLatencyMs = await waitForNoActiveSession(effectOperation.operationId, 5_000);
  const cancellationLatencyMs = performance.now() - cancelStartedAt;
  currentOperationId = undefined;
  const keyboardReadyLatencyMs = await waitForKeyboardReady(keyboard.id, 30_000);
  const lastProcessSample = sampleProcessTree();
  addResourceSample(resources, lastProcessSample, resourceState.previous);

  const result = {
    status: 'passed',
    requestedDurationSeconds: 3_600,
    targetIntervalMs: 100,
    phases: { static: staticMetrics, sequenceSpeed10: effectMetrics },
    cancellationLatencyMs: Math.round(cancellationLatencyMs * 100) / 100,
    inactiveSessionLatencyMs: Math.round(inactiveLatencyMs * 100) / 100,
    keyboardReadyAfterCleanupMs: Math.round(keyboardReadyLatencyMs * 100) / 100,
    processResources: {
      samples: resources.samples,
      averageCpuPercent: resources.samples > 1 ? resources.cpuPercentTotal / (resources.samples - 1) : 0,
      maximumCpuPercent: resources.cpuPercentMaximum,
      initialPrivateBytes: resources.first.privateBytes,
      finalPrivateBytes: resources.last.privateBytes,
      peakPrivateBytes: resources.privateBytesMaximum,
      privateBytesGrowth: resources.last.privateBytes - resources.first.privateBytes,
      initialHandles: resources.first.handleCount,
      finalHandles: resources.last.handleCount,
      peakHandles: resources.handlesMaximum,
      handleGrowth: resources.last.handleCount - resources.first.handleCount,
      initialProcessCount: resources.first.processCount,
      finalProcessCount: resources.last.processCount,
    },
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`The 60-minute lighting soak failed: ${error instanceof Error ? error.message : 'unknown validation error'}\n`);
  process.exitCode = 1;
} finally {
  if (currentOperationId) {
    try {
      await stopOperation(currentOperationId);
      await waitForNoActiveSession(currentOperationId, 5_000);
      process.stdout.write('Cleanup stopped the active lighting session.\n');
    } catch {
      process.stderr.write('Automatic soak cleanup could not confirm that the active lighting session stopped.\n');
    }
  }
}
