import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { StateStore } from '../dist/src/server/state-store.js';
import { loadServerConfiguration } from '../dist/src/server/runtime-config.js';
import { readKeyboardIdentityKey } from '../dist/src/server/peripherals/identity-key.js';
import { PeripheralManager } from '../dist/src/server/peripherals/peripheral-manager.js';
import { WindowsHidTransport } from '../dist/src/server/peripherals/windows-hid-transport.js';

function log(event, details = {}) {
  stdout.write(`${JSON.stringify({ event, ...details })}\n`);
}

function wait(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function isPortClosed(port) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('Development listener preflight timed out.'));
    }, 1_000);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
    socket.once('error', error => {
      clearTimeout(timer);
      if (error.code === 'ECONNREFUSED') resolve(true);
      else reject(new Error('Development listener preflight failed.'));
    });
  });
}

async function countdown(test) {
  for (let seconds = 5; seconds > 0; seconds -= 1) {
    log('visual-countdown', { test, seconds });
    await wait(1_000);
  }
}

async function waitForCheckpoint(prompt) {
  const readline = createInterface({ input: stdin, output: stdout });
  try {
    return (await readline.question(`${prompt}\n`)).trim().toUpperCase();
  } finally {
    readline.close();
  }
}

async function waitForReady(test) {
  log('ready-checkpoint-ready', { test });
  return waitForCheckpoint(`Ready to run ${test}? Confirm you can watch the keyboard and it shows blue Corrugated with normal typing. Type READY or STOP.`);
}

async function waitForObservation(test) {
  log('owner-observation-ready', { test, noFurtherReports: true });
  return waitForCheckpoint(`Observation checkpoint for ${test}: report whether the expected color was visible, blue Corrugated returned automatically, typing stayed normal, and any anomaly. Type OBSERVED only if all expected observations were clear; type STOP otherwise.`);
}

function createCounts() {
  return { reportsSubmitted: 0, reportsAcknowledged: 0, framesAcknowledged: 0 };
}

function operationSucceeded(result) {
  return result.state === 'acknowledged'
    && result.acknowledgement === 'complete'
    && result.reportsSubmitted === 7
    && result.acknowledgedReports === 7
    && result.errorCode === null;
}

async function main() {
  assert.equal(process.platform, 'win32', 'Stage 6 physical RGB qualification requires Windows.');
  assert.equal(await isPortClosed(4781), true, 'The isolated development listener must be stopped before HID validation.');
  const competingRgbApplications = execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    "$pattern = '(?i)(ghoul|mancer|openrgb|signalrgb|icue|razer|steelseries|armoury|aura|ghub|logitechg)'; if (Get-Process | Where-Object { $_.ProcessName -match $pattern } | Select-Object -First 1) { 'busy' } else { 'clear' }",
  ], { encoding: 'utf8', timeout: 5_000 }).trim();
  assert.equal(competingRgbApplications, 'clear', 'A possible competing RGB application is running; do not open the keyboard for writes.');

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

    const counts = createCounts();
    const trackedTransport = {
      discover: () => transport.discover(),
      open: () => transport.open(),
      isConnected: (deadline, signal) => transport.isConnected(deadline, signal),
      prepareRgbOperation: (deadline, signal) => transport.prepareRgbOperation(deadline, signal),
      async transmitOutputReport(report, timeout, signal) {
        counts.reportsSubmitted += 1;
        const reply = await transport.transmitOutputReport(report, timeout, signal);
        counts.reportsAcknowledged += 1;
        return reply;
      },
      finishRgbOperation: (deadline, signal) => transport.finishRgbOperation(deadline, signal),
      close: () => transport.close(),
      abort: () => transport.abort(),
      dispose: () => transport.dispose(),
    };

    manager = new PeripheralManager({
      transport: trackedTransport,
      pollIntervalMs: 300_000,
      continuousRgbConfiguration: {
        maxOperationDurationMs: 3_000,
        maxFrames: 2,
        frameSchedulingIntervalMs: 1_200,
      },
      rgbCapabilities: {
        temporary: true,
        supportedColors: [],
        supportedRange: { minimum: 0, maximum: 255, blackSupported: false },
      },
    });
    await manager.start();
    assert.equal(manager.snapshot.state, 'connected', 'Identity-bound read-only HID preflight did not connect.');
    assert.equal(manager.snapshot.device?.revision, '0103', 'The connected hardware revision is not qualified.');
    assert.equal(transport.processInfo?.architecture, 'x64', 'The native HID helper architecture is not qualified.');
    assert.notEqual(transport.processInfo?.sessionId, 0, 'Physical validation requires the isolated interactive session.');
    assert.equal(counts.reportsSubmitted, 0, 'Read-only initialization sent an output report.');
    log('preflight', { keyboard: 'identity-bound', revision: '0103', helper: 'x64', competingRgbApplications: false, outputReports: 0 });

    const samples = [
      ['red-upper-endpoint', { r: 255, g: 0, b: 0 }, true],
      ['green-upper-endpoint', { r: 0, g: 255, b: 0 }, true],
      ['blue-upper-endpoint', { r: 0, g: 0, b: 255 }, false],
      ['mixed-color', { r: 64, g: 128, b: 192 }, false],
      ['white-boundary', { r: 255, g: 255, b: 255 }, false],
      ['red-minimum-channel', { r: 1, g: 0, b: 0 }, false],
      ['green-minimum-channel', { r: 0, g: 1, b: 0 }, false],
      ['blue-minimum-channel', { r: 0, g: 0, b: 1 }, false],
    ];

    async function runSample(name, rgb, protocolAlreadyQualified) {
      if (await waitForReady(name) !== 'READY') {
        log('validation-stopped', { reason: 'owner-not-ready', test: name });
        process.exitCode = 1;
        return false;
      }
      await countdown(name);

      if (!protocolAlreadyQualified) {
        const submittedBefore = counts.reportsSubmitted;
        const acknowledgedBefore = counts.reportsAcknowledged;
        const protocolResult = await manager.applyTemporaryRgb(rgb);
        const submitted = counts.reportsSubmitted - submittedBefore;
        const acknowledged = counts.reportsAcknowledged - acknowledgedBefore;
        if (!operationSucceeded(protocolResult) || submitted !== 7 || acknowledged !== 7) {
          log('validation-stopped', {
            reason: 'incomplete-or-uncertain-delivery', test: name, phase: 'protocol-qualification',
            errorCode: protocolResult.errorCode,
          });
          await waitForCheckpoint('Stopped after incomplete or uncertain delivery. No retry or later sample will be sent. Record what you saw, whether blue Corrugated returned, and whether typing works; then type STOP to release the helper.');
          process.exitCode = 1;
          return false;
        }
        counts.framesAcknowledged += 1;
        log('sample-protocol-qualified', { test: name, reportsSubmitted: submitted, reportsAcknowledged: acknowledged });
      }

      const beforeReadOnlyReconnect = counts.reportsSubmitted;
      await manager.pollNow();
      const readOnlyReconnectReports = counts.reportsSubmitted - beforeReadOnlyReconnect;
      if (manager.snapshot.state !== 'connected' || readOnlyReconnectReports !== 0) {
        log('validation-stopped', { reason: 'read-only-reconnect-failed', test: name });
        await waitForCheckpoint('Stopped because the read-only reconnect did not finish cleanly. No further reports will be sent. Record what you saw, whether blue Corrugated returned, and whether typing works; then type STOP to release the helper.');
        process.exitCode = 1;
        return false;
      }
      log('sample-read-only-reconnect', { test: name, outputReports: 0 });

      const submittedBefore = counts.reportsSubmitted;
      const acknowledgedBefore = counts.reportsAcknowledged;
      const result = await manager.applyContinuousRgb(rgb);
      const expectedDuration = result.actualElapsedDurationMs >= 3_000 && result.actualElapsedDurationMs < 5_000;
      const passed = result.state === 'succeeded'
        && result.stopReason === 'duration-limit'
        && result.framesAttempted === 2
        && result.framesAcknowledged === 2
        && result.reportsAcknowledged === 14
        && result.cleanupCompletedAt !== null
        && expectedDuration;
      counts.framesAcknowledged += result.framesAcknowledged;
      await wait(1_300);
      const submitted = counts.reportsSubmitted - submittedBefore;
      const acknowledged = counts.reportsAcknowledged - acknowledgedBefore;
      const noLateReports = submitted === 14 && acknowledged === 14;
      log('bounded-sample-result', {
        test: name,
        requested: `#${rgb.r.toString(16).padStart(2, '0')}${rgb.g.toString(16).padStart(2, '0')}${rgb.b.toString(16).padStart(2, '0')}`.toUpperCase(),
        state: result.state,
        stopReason: result.stopReason,
        framesAcknowledged: result.framesAcknowledged,
        reportsSubmitted: submitted,
        reportsAcknowledged: acknowledged,
        actualElapsedDurationMs: result.actualElapsedDurationMs,
        cleanupCompleted: result.cleanupCompletedAt !== null,
        noLateReports,
      });
      if (!passed || !noLateReports) {
        log('validation-stopped', { reason: 'bounded-operation-criteria-failed', test: name, errorCode: result.errorCode });
        await waitForCheckpoint('Stopped after the bounded operation criteria failed. No later sample will be sent. Record what you saw, whether blue Corrugated returned, and whether typing works; then type STOP to release the helper.');
        process.exitCode = 1;
        return false;
      }
      return true;
    }

    const primaryBatch = samples.slice(0, 3);
    for (const [name, rgb, alreadyQualified] of primaryBatch) {
      if (!await runSample(name, rgb, alreadyQualified)) return;
    }
    if (await waitForObservation('primary-colors') !== 'OBSERVED') {
      log('validation-stopped', { reason: 'visual-observation-unconfirmed', test: 'primary-colors' });
      process.exitCode = 1;
      return;
    }

    const colorBatch = samples.slice(3);
    for (const [name, rgb, alreadyQualified] of colorBatch.slice(0, 2)) {
      if (!await runSample(name, rgb, alreadyQualified)) return;
    }
    if (await waitForObservation('mixed-and-white-colors') !== 'OBSERVED') {
      log('validation-stopped', { reason: 'visual-observation-unconfirmed', test: 'mixed-and-white-colors' });
      process.exitCode = 1;
      return;
    }

    for (const [name, rgb, alreadyQualified] of colorBatch.slice(2)) {
      if (!await runSample(name, rgb, alreadyQualified)) return;
    }
    if (await waitForObservation('minimum-channel-colors') !== 'OBSERVED') {
      log('validation-stopped', { reason: 'visual-observation-unconfirmed', test: 'minimum-channel-colors' });
      process.exitCode = 1;
      return;
    }

    await manager.pollNow();
    assert.equal(manager.snapshot.state, 'connected', 'Read-only reconnect after RGB validation failed.');
    const expectedReports = (samples.length * 2 + samples.filter(([, , alreadyQualified]) => !alreadyQualified).length) * 7;
    assert.equal(counts.reportsSubmitted, expectedReports, 'The number of physical report submissions changed during validation.');
    assert.equal(counts.reportsAcknowledged, expectedReports, 'A physical report did not receive a correlated acknowledgement.');
    log('validation-complete', {
      samples: samples.length,
      framesAcknowledged: counts.framesAcknowledged,
      reportsSubmitted: counts.reportsSubmitted,
      reportsAcknowledged: counts.reportsAcknowledged,
      readOnlyReconnectReports: 0,
    });
  } catch {
    log('validation-stopped', { reason: 'preflight-or-safe-execution-failed' });
    process.exitCode = 1;
  } finally {
    identityKey?.fill(0);
    if (manager) await manager.stop().catch(() => undefined);
    await store.close();
  }
}

await main();
