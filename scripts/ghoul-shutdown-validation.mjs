import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { buildServer } from '../dist/src/server/app.js';
import { PeripheralManager } from '../dist/src/server/peripherals/peripheral-manager.js';
import { WindowsHidTransport } from '../dist/src/server/peripherals/windows-hid-transport.js';

// Explicitly invoked, isolated Stage 2 validation. This never starts a listener.
const mode = process.argv[2];
const child = process.argv[3] === 'child';
if (!['simulation', 'physical'].includes(mode)) throw new Error('Expected simulation or physical');

class SimulatedTransport {
  connected = false;
  async discover() { return { kind: 'supported' }; }
  async open() { this.connected = true; }
  async isConnected() { return this.connected; }
  async prepareRgbOperation() { this.connected = true; }
  async transmitOutputReport(report) { return report.slice(); }
  async finishRgbOperation() { this.connected = false; }
  async close() { this.connected = false; }
  async abort() { this.connected = false; }
  async dispose() { this.connected = false; }
}

function trackedTransport(inner, counts) {
  return {
    discover: () => inner.discover(),
    open: () => inner.open(),
    isConnected: (deadline, signal) => inner.isConnected(deadline, signal),
    prepareRgbOperation: (deadline, signal) => inner.prepareRgbOperation(deadline, signal),
    async transmitOutputReport(report, timeout, signal) {
      counts.reports += 1;
      return inner.transmitOutputReport(report, timeout, signal);
    },
    finishRgbOperation: (deadline, signal) => inner.finishRgbOperation(deadline, signal),
    close: () => inner.close(),
    async abort() { await inner.abort(); counts.abortCompleted = true; },
    dispose: () => inner.dispose(),
  };
}

function makeTransport() {
  return mode === 'physical' ? new WindowsHidTransport() : new SimulatedTransport();
}

async function runChild() {
  assert.equal(typeof process.send, 'function');
  const counts = { reports: 0, abortCompleted: false };
  const inner = makeTransport();
  let complete = false;
  let waiting = false;
  let waitNotified = false;
  let shutdownAt;
  let closeHookRan = false;
  let shutdownPromise;
  const manager = new PeripheralManager({
    transport: trackedTransport(inner, counts),
    pollIntervalMs: 60_000,
    continuousRgbConfiguration: { maxOperationDurationMs: 3_000, maxFrames: 2, frameSchedulingIntervalMs: 1_200 },
    onContinuousRgbOperationChange: result => { if (result.framesAcknowledged === 1) complete = true; },
    waitUntil: (deadline, signal) => new Promise((resolve, reject) => {
      if (signal.aborted) return reject(Object.assign(new Error('cancelled'), { code: 'cancelled' }));
      waiting = true;
      const finish = () => { waiting = false; signal.removeEventListener('abort', cancel); resolve(); };
      const timer = setTimeout(finish, Math.max(0, deadline - performance.now()));
      const cancel = () => { waiting = false; clearTimeout(timer); reject(Object.assign(new Error('cancelled'), { code: 'cancelled' })); };
      signal.addEventListener('abort', cancel, { once: true });
      if (complete && !waitNotified) {
        waitNotified = true;
        process.send({ event: 'waiting', reports: counts.reports });
      }
    }),
  });
  const server = buildServer({ mode: 'development', onClose: async () => { closeHookRan = true; await manager.stop(); } });
  await server.ready();
  process.on('message', message => {
    if (message !== 'shutdown' || shutdownPromise) return;
    shutdownAt = performance.now();
    if (!complete || !waiting || counts.reports !== 7) process.exitCode = 1;
    shutdownPromise = server.close();
  });
  try {
    await manager.start();
    assert.equal(manager.snapshot.state, 'connected', 'read-only initialization did not connect');
    if (mode === 'physical') {
      assert.equal(inner.processInfo?.architecture, 'x64');
      assert.notEqual(inner.processInfo?.sessionId, 0);
    }
    const result = await manager.applyContinuousRgb({ r: 254, g: 0, b: 0 });
    assert.ok(shutdownPromise, 'IPC shutdown did not arrive during the first wait');
    await shutdownPromise;
    const cleanupMs = performance.now() - shutdownAt;
    assert.equal(process.exitCode, undefined, 'shutdown was not received during the first wait');
    assert.equal(closeHookRan, true);
    assert.equal(result.state, 'cancelled');
    assert.equal(result.stopReason, 'shutdown');
    assert.equal(result.cancellationReason, 'shutdown');
    assert.equal(result.framesAttempted, 1);
    assert.equal(result.framesAcknowledged, 1);
    assert.equal(result.reportsAcknowledged, 7);
    assert.equal(counts.reports, 7);
    assert.equal(counts.abortCompleted, true);
    assert.equal(manager.snapshot.state, 'disconnected');
    assert.ok(cleanupMs < 3_000, 'shutdown cleanup exceeded the validation bound');
    await new Promise(resolve => setTimeout(resolve, 1_300));
    assert.equal(counts.reports, 7, 'a later report was submitted');
    const restartCounts = { reports: 0, abortCompleted: false };
    const restart = new PeripheralManager({ transport: trackedTransport(makeTransport(), restartCounts), pollIntervalMs: 60_000 });
    try {
      await restart.start();
      assert.equal(restart.snapshot.state, 'connected', 'read-only reinitialization failed');
      await new Promise(resolve => setTimeout(resolve, 1_300));
      assert.equal(restartCounts.reports, 0, 'reinitialization replayed a report');
    } finally { await restart.stop(); }
    process.send({ event: 'result', mode, result: { state: result.state, stopReason: result.stopReason,
      framesAttempted: result.framesAttempted, framesAcknowledged: result.framesAcknowledged,
      reportsAcknowledged: result.reportsAcknowledged, reportsSubmitted: counts.reports,
      cleanupMs: Number(cleanupMs.toFixed(2)), transmissionMs: result.transmissionElapsedDurationMs,
      operationMs: result.actualElapsedDurationMs, readOnlyRestartReports: restartCounts.reports,
      closeHookRan, abortCompleted: counts.abortCompleted, reinitialized: true } });
  } catch (error) {
    process.exitCode = 1;
    process.send({ event: 'failure', message: error instanceof Error ? error.message : 'validation failed', reportsSubmitted: counts.reports });
  } finally {
    await server.close();
    process.disconnect();
  }
}

async function runParent() {
  const worker = fork(import.meta.filename, [mode, 'child'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], windowsHide: true });
  let requested = false;
  let result;
  worker.on('message', message => {
    if (message.event === 'waiting' && !requested) {
      assert.equal(message.reports, 7);
      requested = true;
      worker.send('shutdown');
    } else if (message.event === 'result' || message.event === 'failure') {
      result = message;
    }
  });
  const exitCode = await new Promise((resolve, reject) => {
    worker.once('error', reject);
    worker.once('exit', (code, signal) => resolve({ code, signal }));
  });
  process.stdout.write(`${JSON.stringify({ ...result, normalExit: exitCode.code === 0 && exitCode.signal === null })}\n`);
  if (!requested || result?.event !== 'result' || exitCode.code !== 0 || exitCode.signal !== null) process.exitCode = 1;
}

if (child) await runChild();
else await runParent();
