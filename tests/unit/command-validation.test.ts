import { expect, test } from 'vitest';
import * as validation from '../../src/server/api-validation.js';

type Parser = (value: unknown) => unknown;

function commandParser(): Parser | undefined {
  const parse = (validation as unknown as Record<string, unknown>)['parseLightingCommand'];
  expect(parse, 'parseLightingCommand must be exported').toBeTypeOf('function');
  return typeof parse === 'function' ? parse as Parser : undefined;
}

test('validates every individual lighting command discriminant', () => {
  const parse = commandParser();
  if (!parse) return;

  expect(parse({ type: 'power', value: true })).toEqual({ type: 'power', value: true });
  expect(parse({ type: 'color', color: { red: 255, green: 0, blue: 17 } })).toEqual({
    type: 'color', color: { red: 255, green: 0, blue: 17 },
  });
  expect(parse({ type: 'brightness', percent: 1 })).toEqual({ type: 'brightness', percent: 1 });
  expect(parse({ type: 'mode', value: 'white' })).toEqual({ type: 'mode', value: 'white' });
  expect(parse({ type: 'temperature', value: 1000 })).toEqual({ type: 'temperature', value: 1000 });
});

test('rejects malformed fields, extra keys, and values outside proven ranges', () => {
  const parse = commandParser();
  if (!parse) return;

  for (const value of [
    { type: 'power', value: 'on' },
    { type: 'power', value: true, deviceId: 'private' },
    { type: 'color', color: { red: 256, green: 0, blue: 0 } },
    { type: 'color', color: { red: 0, green: 0 } },
    { type: 'brightness', percent: 0 },
    { type: 'brightness', percent: 101 },
    { type: 'brightness', percent: 12.5 },
    { type: 'mode', value: 'scene' },
    { type: 'temperature', value: -1 },
    { type: 'temperature', value: 1001 },
    { type: 'temperature', value: Number.NaN },
    { type: 'scene', value: 'unsupported' },
    null,
    [],
  ]) {
    expect(parse(value)).toBeUndefined();
  }
});

test('validates an individual device target and rejects collective targets', () => {
  const parse = (validation as unknown as Record<string, unknown>)['parseLightingCommandRequest'];
  expect(parse, 'parseLightingCommandRequest must be exported').toBeTypeOf('function');
  if (typeof parse !== 'function') return;
  const requestParser = parse as Parser;

  expect(requestParser({
    target: { type: 'device', deviceId: '00000000-0000-4000-8000-000000000001' },
    action: { type: 'power', value: true },
  })).toEqual({
    target: { type: 'device', deviceId: '00000000-0000-4000-8000-000000000001' },
    action: { type: 'power', value: true },
  });
  for (const value of [
    { target: { type: 'group', groupId: '00000000-0000-4000-8000-000000000001' }, action: { type: 'power', value: true } },
    { target: { type: 'device', deviceId: 'not-a-uuid' }, action: { type: 'power', value: true } },
    { target: { type: 'device', deviceId: '00000000-0000-4000-8000-000000000001', host: '192.0.2.1' }, action: { type: 'power', value: true } },
    { target: { type: 'device', deviceId: '00000000-0000-4000-8000-000000000001' }, action: { type: 'power', value: true }, extra: true },
  ]) {
    expect(requestParser(value)).toBeUndefined();
  }
});
