import { expect, test } from 'vitest';
import { isSuccessfulTypeScriptBuild } from '../../src/server/dev-watch.js';

test('recognizes the timestamped successful TypeScript watch status', () => {
  expect(isSuccessfulTypeScriptBuild('16:44:13 - Found 0 errors. Watching for file changes.')).toBe(true);
});

test('does not restart the backend for a compiler failure or a build start', () => {
  expect(isSuccessfulTypeScriptBuild('16:44:13 - Found 1 error. Watching for file changes.')).toBe(false);
  expect(isSuccessfulTypeScriptBuild('16:44:13 - File change detected. Starting incremental compilation...')).toBe(false);
});
