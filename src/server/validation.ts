import { decodeColor } from './profiles.js';
type Snapshot = {'20': boolean; '21':'white'|'colour'; '22':number; '23':number; '24':string};
export function prepareValidation(alias: 'bulb-1'|'bulb-2', points: Record<string, unknown>): {alias:string; original:Snapshot; writeAllowed:false; stages:readonly string[]} {
  const power = points['20'], mode = points['21'], brightness = points['22'], temperature = points['23'], color = points['24'];
  if (typeof power !== 'boolean' || (mode !== 'white' && mode !== 'colour') || typeof brightness !== 'number' || !Number.isInteger(brightness) || brightness < 10 || brightness > 1000 || typeof temperature !== 'number' || !Number.isInteger(temperature) || temperature < 0 || temperature > 1000 || typeof color !== 'string') throw new Error('Snapshot incomplete or cannot be restored safely');
  decodeColor(color);
  return {alias, original:{'20':power,'21':mode,'22':brightness,'23':temperature,'24':color}, writeAllowed:false, stages:['power','color','brightness','white','temperature','restore']};
}

type WritableSnapshot = Partial<Snapshot>;
type ValidationClient = {readDataPoints():Promise<Record<string,unknown>>; writeDataPoints(points:WritableSnapshot):Promise<void>};
type PhysicalPrompt = (message:string)=>Promise<boolean>;
/** Must be invoked only after identity is verified; the caller supplies an interactive authorization prompt. */
export async function runPhysicalValidation(alias:'bulb-1'|'bulb-2', client:ValidationClient, authorize:PhysicalPrompt, observe:PhysicalPrompt, identityVerified = false, signal?: AbortSignal):Promise<void> {
  if (!identityVerified) throw new Error('Product identity is unresolved');
  const original = prepareValidation(alias, await client.readDataPoints()).original;
  if (!await authorize(`${alias}: authorize reversible physical validation and restoration?`)) throw new Error('Physical validation not authorized');
  let attempted = false;
  let error: unknown;
  async function apply(values:WritableSnapshot, observation:string):Promise<void> {
    signal?.throwIfAborted();
    attempted = true;
    try { await client.writeDataPoints(values); }
    catch (error) {
      const actual = await client.readDataPoints();
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'REQUEST_TIMED_OUT') || !Object.entries(values).every(([id,value]) => actual[id] === value)) throw error;
    }
    const actual = await client.readDataPoints();
    if (!Object.entries(values).every(([id,value]) => actual[id] === value)) throw new Error('Readback did not confirm requested state');
    if (!await observe(observation)) throw new Error('Physical effect was not confirmed');
    signal?.throwIfAborted();
  }
  try {
    await apply({'20':false}, 'Confirm light is off');
    await apply({'20':true}, 'Confirm light is on');
    await apply({'21':'colour','24':'000003e803e8'}, 'Confirm red');
    await apply({'24':'007803e803e8'}, 'Confirm green');
    await apply({'24':'00f003e803e8'}, 'Confirm blue');
    await apply({'24':'00f003e801f4'}, 'Confirm lower color brightness');
    await apply({'21':'white','22':1000}, 'Confirm native white and higher brightness');
    await apply({'22':10}, 'Confirm minimum white brightness is distinguishable from off');
    await apply({'23':0}, 'Observe temperature endpoint 0');
    await apply({'23':1000}, 'Observe temperature endpoint 1000');
  } catch (e) { error = e; }
  if (attempted) {
    const failures: unknown[] = [];
    try { await client.readDataPoints(); } catch (e) { failures.push(e); }
    // Restore state values individually; never write scene, timer or auxiliary DPs.
    for (const values of [{'20':true},{'21':'colour'},{'24':original['24']},{'21':'white'},{'22':original['22']},{'23':original['23']},{'21':original['21']},{'20':original['20']}] satisfies WritableSnapshot[]) {
      try { await client.writeDataPoints(values); } catch (e) { failures.push(e); try { await client.readDataPoints(); } catch { /* The final readback below decides whether restoration succeeded. */ } }
    }
    let restored = false;
    for (let attempt = 0; attempt < 3 && !restored; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, 500));
      try {
        const actual = await client.readDataPoints();
        restored = Object.entries(original).every(([id,value]) => actual[id] === value);
      } catch (e) { failures.push(e); }
    }
    if (!restored) throw new AggregateError(failures, 'Restoration could not be confirmed', {cause:error});
  }
  if (error) throw error;
}
