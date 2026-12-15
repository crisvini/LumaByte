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

test('validates red, green and blue and restores the original snapshot', async () => {
  const { runPhysicalValidation } = await import('../src/server/validation.js');
  const original = {'20':false,'21':'white','22':400,'23':200,'24':'00e303e803e8'};
  const state: Record<string, unknown> = {...original};
  const writes: Record<string,unknown>[] = [];
  const client = {readDataPoints:async()=>({...state}),writeDataPoints:async(p:Record<string,unknown>)=>{writes.push(p);Object.assign(state,p);}};
  await runPhysicalValidation('bulb-1', client, async()=>true, async()=>true, true);
  const colors = writes.map(w=>w['24']);
  assert.ok(colors.includes('000003e803e8'));
  assert.ok(colors.includes('007803e803e8'));
  assert.ok(colors.includes('00f003e803e8'));
  assert.deepEqual(state, original);
});

test('interrupting the test restores state and stops further stages', async () => {
  const { runPhysicalValidation } = await import('../src/server/validation.js');
  const controller = new AbortController();
  const original = {'20':true,'21':'white','22':1000,'23':0,'24':'00e303e803e8'};
  const state: Record<string,unknown> = {...original};
  let observations=0;
  const client = {readDataPoints:async()=>({...state}),writeDataPoints:async(p:Record<string,unknown>)=>{Object.assign(state,p);}};
  await assert.rejects(runPhysicalValidation('bulb-2', client, async()=>true, async()=>{observations++;controller.abort();return true;}, true, controller.signal));
  assert.equal(observations,1);
  assert.deepEqual(state,original);
});

test('reconciles a timed-out write by reading the applied state before proceeding', async () => {
  const { runPhysicalValidation } = await import('../src/server/validation.js');
  const state: Record<string,unknown> = {'20':true,'21':'white','22':1000,'23':0,'24':'00e303e803e8'};
  let once = true;
  const client = {readDataPoints:async()=>({...state}),writeDataPoints:async(p:Record<string,unknown>)=>{Object.assign(state,p);if(once){once=false;throw Object.assign(new Error('timeout'), {code:'REQUEST_TIMED_OUT'});}}};
  await runPhysicalValidation('bulb-2',client,async()=>true,async()=>true,true);
  assert.equal(state['20'],true);
});

test('accepts restoration when a restore write times out but final read confirms the snapshot', async () => {
  const { runPhysicalValidation } = await import('../src/server/validation.js');
  const original = {'20':true,'21':'colour','22':10,'23':0,'24':'00e103e803e8'};
  const state:Record<string,unknown> = {...original};
  let count=0;
  const client={readDataPoints:async()=>({...state}),writeDataPoints:async(p:Record<string,unknown>)=>{count++;Object.assign(state,p);if(count===11)throw Object.assign(new Error('timeout'),{code:'REQUEST_TIMED_OUT'});}};
  await runPhysicalValidation('bulb-1',client,async()=>true,async()=>true,true);
  assert.deepEqual(state,original);
});
