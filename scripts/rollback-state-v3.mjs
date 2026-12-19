import { join } from 'node:path';
import { activateV2Rollback } from '../dist/src/server/state-store.js';

const localAppData = process.env.LOCALAPPDATA;
if (!localAppData) throw new Error('Local AppData is unavailable');
await activateV2Rollback(join(localAppData, 'LumaByte', 'production'));
process.stdout.write('The Stage 7-compatible state projection is ready; Stage 8 data was preserved locally.\n');
