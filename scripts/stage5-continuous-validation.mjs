import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { createConnection } from 'node:net';
import { StateStore } from '../dist/src/server/state-store.js';
import { loadServerConfiguration } from '../dist/src/server/runtime-config.js';
import { readKeyboardIdentityKey } from '../dist/src/server/peripherals/identity-key.js';
import { PeripheralManager } from '../dist/src/server/peripherals/peripheral-manager.js';
import { WindowsHidTransport } from '../dist/src/server/peripherals/windows-hid-transport.js';

const profile = Object.freeze({
  maxOperationDurationMs: 3_000,
  maxFrames: 2,
  frameSchedulingIntervalMs: 1_200,
});
const acknowledgementDelayMs = 200;
const noLateReportWindowMs = 1_300;
const naturalRestorationWindowMs = 1_500;

function log(event, details = {}) {
  stdout.write(`${JSON.stringify({ event, ...details })}\n`);
}

function isPortClosed(port) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('A local backend port did not respond within the preflight bound.'));
    }, 1_000);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
    socket.once('error', error => {
      clearTimeout(timer);
      if (error.code === 'ECONNREFUSED') resolve(true);
      else reject(new Error('A local backend port could not be checked safely.'));
    });
  });
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function countdown(scenario) {
  for (let seconds = 5; seconds > 0; seconds -= 1) {
    log('visual-countdown', { scenario, seconds });
    await wait(1_000);
  }
}

async function waitForCheckpoint(message) {
  const readline = createInterface({ input: stdin, output: stdout });
  try {
    return (await readline.question(`${message}\n`)).trim().toUpperCase();
  } finally {
    readline.close();
  }
}

function newCounts() {
  return { reportsSubmitted: 0, reportsAcknowledged: 0, frameStarts: [], abortCalls: 0, abortCompleted: false };
}

async function main() {
  assert.equal(process.platform, 'win32', 'Physical continuous RGB qualification requires Windows.');
  assert.equal(await isPortClosed(4781), true, 'The development backend must be stopped before isolated HID validation.');

  const configuration = loadServerConfiguration({
    ...process.env,
    LUMABYTE_MODE: 'development',
    LUMABYTE_HOST: '127.0.0.1',
    LUMABYTE_PORT: '4781',
  });
  const store = await StateStore.open({
    directory: configuration.dataDirectory,
    server: { mode: 'development', host: '127.0.0.1', port: 4781 },
  });
  let manager;
  let identityKey;
  try {
    const registrations = store.snapshot.peripherals.filter(item => item.model === 'Mancer Ghoul MK2');
    assert.equal(registrations.length, 1, 'One registered Ghoul MK2 is required for identity-bound validation.');
    const registration = registrations[0];
    assert.ok(registration && /^hmac-sha256:[0-9a-f]{64}$/i.test(registration.identityFingerprint));
    identityKey = await readKeyboardIdentityKey(false);

    const transport = new WindowsHidTransport();
    transport.setIdentityBinding(identityKey, registration.identityFingerprint.toLowerCase());
    identityKey.fill(0);
    identityKey = undefined;

    let counts = newCounts();
    let scenario = 'duration';
    let lastLoggedFrame = 0;
    let cancellationController;
    let cancellationTimer;
    let cancellationRequestedAt;
    const trackedTransport = {
      discover: () => transport.discover(),
      open: () => transport.open(),
      isConnected: (deadline, signal) => transport.isConnected(deadline, signal),
      prepareRgbOperation: (deadline, signal) => transport.prepareRgbOperation(deadline, signal),
      async transmitOutputReport(report, timeout, signal) {
        if (counts.reportsSubmitted % 7 === 0) counts.frameStarts.push(performance.now());
        counts.reportsSubmitted += 1;
        const reply = await transport.transmitOutputReport(report, timeout, signal);
        counts.reportsAcknowledged += 1;
        return reply;
      },
      finishRgbOperation: (deadline, signal) => transport.finishRgbOperation(deadline, signal),
      close: () => transport.close(),
      async abort() {
        counts.abortCalls += 1;
        await transport.abort();
        counts.abortCompleted = true;
      },
      dispose: () => transport.dispose(),
    };

    manager = new PeripheralManager({
      transport: trackedTransport,
      pollIntervalMs: 60_000,
      continuousRgbConfiguration: profile,
      onContinuousRgbOperationChange(result) {
        if (scenario === 'duration' && result.framesAcknowledged > lastLoggedFrame && result.state === 'running') {
          lastLoggedFrame = result.framesAcknowledged;
          log('frame-acknowledged', {
            framesAcknowledged: result.framesAcknowledged,
            reportsAcknowledged: result.reportsAcknowledged,
          });
        } else if (scenario === 'cancellation' && result.framesAcknowledged === 1 &&
            result.state === 'running' && cancellationTimer === undefined) {
          log('cancellation-frame-ready', { reportsAcknowledged: result.reportsAcknowledged });
          cancellationTimer = setTimeout(() => {
            cancellationRequestedAt = performance.now();
            cancellationController.abort();
            log('cancellation-requested', { delayAfterCompleteFrameMs: acknowledgementDelayMs });
          }, acknowledgementDelayMs);
        }
      },
    });
    await manager.start();
    assert.equal(manager.snapshot.state, 'connected', 'Identity-bound read-only HID preflight did not connect.');
    assert.equal(transport.processInfo?.architecture, 'x64', 'The native HID helper architecture is not qualified.');
    assert.notEqual(transport.processInfo?.sessionId, 0, 'Stage 5 must not validate production Session 0 keyboard access.');
    log('preflight', { keyboard: 'connected', outputReports: 0, profile });
    const baselineGate = await waitForCheckpoint(
      'Observe the keyboard baseline now: record the visible effect and color, and verify normal typing. Type READY only when the baseline is clear and typing works; type STOP otherwise. No output report has been sent.',
    );
    if (baselineGate !== 'READY') {
      log('duration-skipped', { reason: 'owner-did-not-confirm-baseline-and-normal-typing' });
      process.exitCode = 1;
      return;
    }

    counts = newCounts();
    await countdown('natural-duration');
    const naturalStartedAt = performance.now();
    const natural = await manager.applyContinuousRgb({ r: 254, g: 0, b: 0 });
    const naturalWallDurationMs = performance.now() - naturalStartedAt;
    const frameCadenceMs = counts.frameStarts.length === 2
      ? counts.frameStarts[1] - counts.frameStarts[0] : null;
    const naturalValid = natural.state === 'succeeded'
      && natural.stopReason === 'duration-limit'
      && natural.framesAttempted === 2
      && natural.framesAcknowledged === 2
      && natural.reportsAcknowledged === 14
      && counts.reportsSubmitted === 14
      && counts.reportsAcknowledged === 14
      && frameCadenceMs !== null && frameCadenceMs >= 1_050 && frameCadenceMs <= 1_350
      && natural.actualElapsedDurationMs >= profile.maxOperationDurationMs
      && natural.actualElapsedDurationMs < 5_000
      && natural.cleanupCompletedAt !== null;
    log('duration-result', {
      passed: naturalValid,
      state: natural.state,
      stopReason: natural.stopReason,
      framesAttempted: natural.framesAttempted,
      framesAcknowledged: natural.framesAcknowledged,
      reportsAcknowledged: natural.reportsAcknowledged,
      reportsSubmitted: counts.reportsSubmitted,
      frameCadenceMs: frameCadenceMs === null ? null : Number(frameCadenceMs.toFixed(1)),
      actualElapsedDurationMs: natural.actualElapsedDurationMs,
      transmissionElapsedDurationMs: natural.transmissionElapsedDurationMs,
      cleanupCompleted: natural.cleanupCompletedAt !== null,
      wallDurationMs: Number(naturalWallDurationMs.toFixed(1)),
    });
    if (!naturalValid) {
      process.exitCode = 1;
      await waitForCheckpoint('Natural duration criteria failed or delivery was uncertain. No cancellation frame will be sent. Inspect and report the physical result. Press Enter here after observations to close the validation process.');
      return;
    }

    await wait(noLateReportWindowMs + naturalRestorationWindowMs);
    const reportsAfterNaturalWindow = counts.reportsSubmitted;
    assert.equal(reportsAfterNaturalWindow, 14, 'A report was submitted after natural frame-limit completion.');
    await manager.pollNow();
    assert.equal(manager.snapshot.state, 'connected', 'Read-only reconnect before cancellation did not complete.');
    assert.equal(counts.reportsSubmitted, 14, 'Read-only reconnect replayed a lighting report.');
    log('natural-observation-window', {
      elapsedAfterOperationMs: noLateReportWindowMs + naturalRestorationWindowMs,
      noLateReports: reportsAfterNaturalWindow === 14,
      readOnlyReconnectReports: 0,
    });

    const gate = await waitForCheckpoint(
      'Observe the natural run before continuing: note the baseline effect/color, whether #FE0000 stayed visible for the full 3,000 ms, whether the baseline returned naturally, and normal typing. Type CONTINUE only if the baseline effect returned and typing is normal; type STOP otherwise. No output is sent while this checkpoint is open.',
    );
    if (gate !== 'CONTINUE') {
      log('cancellation-skipped', { reason: 'owner-did-not-confirm-safe-natural-restoration' });
      process.exitCode = 1;
      return;
    }

    scenario = 'cancellation';
    counts = newCounts();
    cancellationController = new AbortController();
    cancellationTimer = undefined;
    cancellationRequestedAt = undefined;
    await countdown('inter-frame-cancellation');
    const cancellation = await manager.applyContinuousRgb({ r: 254, g: 0, b: 0 }, { signal: cancellationController.signal });
    if (cancellationTimer) clearTimeout(cancellationTimer);
    const cleanupDurationMs = cancellationRequestedAt === undefined
      ? null : performance.now() - cancellationRequestedAt;
    log('cancellation-result', {
      passed: cancellation.state === 'cancelled'
        && cancellation.stopReason === 'cancelled'
        && cancellation.cancellationReason === 'requested'
        && cancellation.framesAttempted === 1
        && cancellation.framesAcknowledged === 1
        && cancellation.reportsAcknowledged === 7
        && counts.reportsSubmitted === 7
        && counts.reportsAcknowledged === 7
        && counts.abortCalls > 0 && counts.abortCompleted
        && cleanupDurationMs !== null && cleanupDurationMs < 3_000
        && cancellation.cleanupCompletedAt !== null,
      state: cancellation.state,
      stopReason: cancellation.stopReason,
      cancellationReason: cancellation.cancellationReason,
      framesAttempted: cancellation.framesAttempted,
      framesAcknowledged: cancellation.framesAcknowledged,
      reportsAcknowledged: cancellation.reportsAcknowledged,
      reportsSubmitted: counts.reportsSubmitted,
      abortCompleted: counts.abortCompleted,
      cleanupDurationMs: cleanupDurationMs === null ? null : Number(cleanupDurationMs.toFixed(1)),
      cleanupCompleted: cancellation.cleanupCompletedAt !== null,
    });
    await wait(profile.maxOperationDurationMs + noLateReportWindowMs);
    const noPostCancelReports = counts.reportsSubmitted === 7;
    log('post-cancellation-observation-window', {
      elapsedAfterCancellationMs: profile.maxOperationDurationMs + noLateReportWindowMs,
      reportsSubmitted: counts.reportsSubmitted,
      noPostCancelReports,
    });

    const allProtocolCriteriaPass = cancellation.state === 'cancelled'
      && cancellation.stopReason === 'cancelled'
      && cancellation.cancellationReason === 'requested'
      && cancellation.framesAttempted === 1
      && cancellation.framesAcknowledged === 1
      && cancellation.reportsAcknowledged === 7
      && counts.reportsSubmitted === 7
      && counts.reportsAcknowledged === 7
      && counts.abortCalls > 0 && counts.abortCompleted
      && cleanupDurationMs !== null && cleanupDurationMs < 3_000
      && cancellation.cleanupCompletedAt !== null
      && noPostCancelReports;
    log('protocol-qualification', { passed: allProtocolCriteriaPass, profile });
    if (!allProtocolCriteriaPass) process.exitCode = 1;
    await waitForCheckpoint(
      'Observe the cancellation result and natural restoration. Report what was visible during the cancelled frame, when the original effect returned, and whether normal typing works now. The keyboard remains untouched until you report the observation.',
    );
  } finally {
    if (identityKey) identityKey.fill(0);
    await manager?.stop().catch(() => undefined);
    await store.close();
  }
}

main().catch(() => {
  log('validation-stopped', { reason: 'preflight-or-validation-failed; inspect the local test console without sharing private device data' });
  process.exitCode = 1;
});
