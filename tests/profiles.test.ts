import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { profiles, decodeColor, encodeColor } from '../src/server/profiles.js';
test('retains profile differences and marks the physically proven baseline', () => {
  assert.equal(profiles['bulb-1'].declared[28]?.access, 'wr');
  assert.equal(profiles['bulb-2'].declared[28]?.access, 'rw');
  assert.equal(profiles['bulb-1'].declared[34]?.code, 'do_not_disturb');
  assert.equal(profiles['bulb-2'].declared[34], undefined);
  assert.equal(profiles['bulb-1'].physicalValidation, 'verified');
  assert.equal(profiles['bulb-2'].physicalValidation, 'verified');
});
test('decodes observed HSV hexadecimal values and rejects malformed ranges', () => {
  assert.deepEqual(decodeColor('00e103e803e8'), {hue:225,saturation:1000,value:1000});
  assert.deepEqual(decodeColor('00e303e803e8'), {hue:227,saturation:1000,value:1000});
  assert.equal(encodeColor({hue:225,saturation:1000,value:1000}), '00e103e803e8');
  assert.throws(() => decodeColor('ffff03e803e8'));
  assert.throws(() => decodeColor('not-a-colour'));
  assert.throws(() => encodeColor({hue:361,saturation:0,value:0}));
});
