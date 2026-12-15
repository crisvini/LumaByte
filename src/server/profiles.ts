import type { DeviceCapabilities } from '../shared/contracts.js';
import { verifiedLampCapabilities } from '../shared/capabilities.js';

type Access = 'rw' | 'wr';
type DataPoint = { code: string; access: Access; type: 'bool' | 'enum' | 'value' | 'string' | 'raw'; min?: number; max?: number; step?: number; scale?: number; maxLength?: number; unit?: string; values?: readonly string[] };
type Profile = { modelId: string; declared: Readonly<Partial<Record<number, DataPoint>>>; capabilities: DeviceCapabilities; physicalValidation: 'verified' | 'pending' };
const common: Record<number, DataPoint> = {
  20:{code:'switch_led',access:'rw',type:'bool'},
  21:{code:'work_mode',access:'rw',type:'enum',values:['white','colour','scene','music']},
  22:{code:'bright_value',access:'rw',type:'value',min:10,max:1000,step:1,scale:0},
  23:{code:'temp_value',access:'rw',type:'value',min:0,max:1000,step:1,scale:0},
  24:{code:'colour_data',access:'rw',type:'string',maxLength:255},
  25:{code:'scene_data',access:'rw',type:'string',maxLength:255},
  26:{code:'countdown',access:'rw',type:'value',min:0,max:86400,step:1,scale:0,unit:'s'},
  27:{code:'music_data',access:'wr',type:'string',maxLength:255},
};
const additional: Record<number, DataPoint> = {
  29:{code:'debug_data',access:'wr',type:'string',maxLength:255},
  30:{code:'rhythm_mode',access:'rw',type:'raw',maxLength:255},
  31:{code:'sleep_mode',access:'rw',type:'raw',maxLength:255},
  32:{code:'wakeup_mode',access:'rw',type:'raw',maxLength:255},
  33:{code:'power_memory',access:'rw',type:'raw',maxLength:255},
  34:{code:'do_not_disturb',access:'rw',type:'bool'},
  35:{code:'switch_gradient',access:'rw',type:'raw',maxLength:128},
  82:{code:'candle_mode_data',access:'rw',type:'raw',maxLength:128},
  209:{code:'cycle_timing',access:'rw',type:'raw',maxLength:255},
  210:{code:'random_timing',access:'rw',type:'raw',maxLength:255},
};
export const profiles: Readonly<Record<'bulb-1'|'bulb-2', Profile>> = {
  'bulb-1': {modelId:'eyjjmo',declared:{...common,28:{code:'control_data',access:'wr',type:'string',maxLength:255},...additional},capabilities:verifiedLampCapabilities['bulb-1'],physicalValidation:'verified'},
  'bulb-2': {modelId:'0000010eze',declared:{...common,28:{code:'control_data',access:'rw',type:'string',maxLength:255}},capabilities:verifiedLampCapabilities['bulb-2'],physicalValidation:'verified'},
};
type HSV = {hue:number; saturation:number; value:number};
export function decodeColor(value: string): HSV {
  if (!/^[0-9a-fA-F]{12}$/.test(value)) throw new Error('Invalid color encoding');
  const result = {hue:parseInt(value.slice(0,4),16), saturation:parseInt(value.slice(4,8),16), value:parseInt(value.slice(8,12),16)};
  if (result.hue > 360 || result.saturation > 1000 || result.value > 1000) throw new Error('Color outside range');
  return result;
}
export function encodeColor(color: HSV): string {
  if (![color.hue,color.saturation,color.value].every(Number.isInteger) || color.hue < 0 || color.hue > 360 || color.saturation < 0 || color.saturation > 1000 || color.value < 0 || color.value > 1000) throw new Error('Color outside range');
  return [color.hue,color.saturation,color.value].map(n => n.toString(16).padStart(4,'0')).join('');
}
