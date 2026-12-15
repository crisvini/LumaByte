import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceCommandQueue } from '../src/server/command-queue.js';

test('bounds outstanding commands and still replaces a queued slider value at capacity', async () => {
  const started: string[] = [];
  const superseded: string[] = [];
  let releaseActive: (() => void) | undefined;
  let signalStart: (() => void) | undefined;
  const activeStarted = new Promise<void>(resolve => { signalStart = resolve; });
  const queue = new DeviceCommandQueue<string>({
    intervalMs: 0,
    maximumOutstanding: 2,
    canSend: () => true,
    execute: async command => {
      started.push(command.commandId);
      if (command.commandId === 'active') {
        signalStart?.();
        await new Promise<void>(resolve => { releaseActive = resolve; });
      }
    },
    onSuperseded: commandId => superseded.push(commandId),
    onUnavailable: () => assert.fail('available queue rejected work as unavailable'),
  });

  try {
    assert.equal(queue.enqueue({ commandId: 'active', value: 'power' }), 'queued');
    await activeStarted;
    assert.equal(queue.enqueue({ commandId: 'slider-old', value: 'old', coalesceKey: 'brightness' }), 'queued');
    assert.equal(queue.enqueue({ commandId: 'slider-final', value: 'final', coalesceKey: 'brightness' }), 'queued');
    assert.deepEqual(superseded, ['slider-old']);
    assert.equal(queue.enqueue({ commandId: 'overflow', value: 'other' }), 'full');
    assert.deepEqual(started, ['active']);

    releaseActive?.();
    for (let attempt = 0; attempt < 50 && started.length < 2; attempt += 1) await new Promise(resolve => setTimeout(resolve, 5));
    assert.deepEqual(started, ['active', 'slider-final']);
  } finally {
    releaseActive?.();
    queue.close();
  }
});
