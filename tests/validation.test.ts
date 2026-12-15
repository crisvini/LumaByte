import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { prepareValidation } from '../src/server/validation.js';
test('prepares reversible stages only with a complete readable snapshot', () => {
  const p = prepareValidation('bulb-1', {'20':true,'21':'colour','22':10,'23':0,'24':'00e103e803e8'});
  assert.deepEqual(p.original, {'20':true,'21':'colour','22':10,'23':0,'24':'00e103e803e8'});
  assert.equal(p.writeAllowed, false);
  assert.deepEqual(p.stages, ['power','color','brightness','white','temperature','restore']);
  assert.throws(() => prepareValidation('bulb-1', {'20':true}));
  assert.throws(() => prepareValidation('bulb-2', {'20':true,'21':'scene','22':1000,'23':0,'24':'bad'}));
});

test('restores initial state after an authorized test failure and never writes excluded DPs', async () => {
  const { runPhysicalValidation } = await import('../src/server/validation.js');
  const original = {'20':true,'21':'colour','22':10,'23':0,'24':'00e103e803e8'};
  const state: Record<string, unknown> = {...original};
  const writes: Record<string, unknown>[] = [];
  const client = {readDataPoints:async()=>({...state}), writeDataPoints:async(points:Record<string,unknown>)=>{writes.push(points); Object.assign(state,points);}};
  await assert.rejects(runPhysicalValidation('bulb-1', client, async () => true, async () => { throw new Error('observation unavailable'); }, true));
  assert.deepEqual(state, original);
  assert.ok(writes.length > 0);
  assert.ok(writes.every(w => Object.keys(w).every(id => ['20','21','22','23','24'].includes(id))));
});
test('does not write when physical authorization is denied', async () => {
  const { runPhysicalValidation } = await import('../src/server/validation.js');
  let writes = 0;
  const client = {readDataPoints:async()=>({'20':true,'21':'white','22':1000,'23':0,'24':'00e303e803e8'}),writeDataPoints:async()=>{writes++;}};
  await assert.rejects(runPhysicalValidation('bulb-2', client, async () => false, async () => true, true));
  assert.equal(writes,0);
});

test('blocks writes while product identity remains unresolved even if authorization is given', async () => {
  const { runPhysicalValidation } = await import('../src/server/validation.js');
  let writes = 0;
  const client = {readDataPoints:async()=>({'20':true,'21':'white','22':1000,'23':0,'24':'00e303e803e8'}),writeDataPoints:async()=>{writes++;}};
  await assert.rejects(runPhysicalValidation('bulb-2', client, async () => true, async () => true, false));
  assert.equal(writes,0);
});
