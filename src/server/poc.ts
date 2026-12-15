import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createLocalTuyaClient } from '@open-tuya/local';
import { discoverOnInterface } from './discovery.js';
import { prepareValidation } from './validation.js';
import { spawn } from 'node:child_process';
import { isPrivateOnSubnet } from './network.js';

type Alias = 'bulb-1' | 'bulb-2';
type Version = '3.1' | '3.2' | '3.3' | '3.4' | '3.5';
type Device = { id: string; cloudProductId?: string; lanProductKey?: string; host?: string; version?: Version };
type Config = { localAddress: string; netmask: string; devices: Record<Alias, Device> };
const configPath = join(process.env.LOCALAPPDATA ?? '', 'LumaByte', 'poc-devices.json');
async function loadConfig(): Promise<Config> {
  const config: unknown = JSON.parse(await readFile(configPath, 'utf8'));
  if (!config || typeof config !== 'object') throw new Error('Invalid local configuration');
  const c = config as Config;
  if (typeof c.localAddress !== 'string' || typeof c.netmask !== 'string' || !c.devices || !['bulb-1','bulb-2'].every(a => typeof c.devices[a as Alias]?.id === 'string' && c.devices[a as Alias].id.length > 6)) throw new Error('Invalid local configuration');
  return c;
}
function keyFor(alias: Alias): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(process.cwd(), 'scripts', 'Read-LumaByteLocalKey.ps1'), '-Alias', alias], { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = []; child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', () => reject(new Error('Credential helper failed')));
    child.on('close', code => { const key = Buffer.concat(chunks); for (const chunk of chunks) chunk.fill(0); if (code !== 0 || key.length !== 16) { key.fill(0); reject(new Error('Credential unavailable; reimport under this Windows account')); } else resolve(key); });
  });
}
async function main(): Promise<void> {
  const command = process.argv[2];
  if (!['discover','inspect','validate'].includes(command ?? '')) throw new Error('Usage: discover | inspect --device bulb-1|bulb-2 | validate --device bulb-1|bulb-2 | validate --both');
  const c = await loadConfig();
  if (command === 'discover') {
    const found = await discoverOnInterface(c.localAddress, c.netmask, c.devices);
    for (const alias of ['bulb-1','bulb-2'] as const) {
      const device = found.accepted.get(alias);
      const mismatch = found.mismatches.get(alias);
      const unverified = found.unverified.get(alias);
      if (!device && unverified) { console.log(`${alias}: candidate IP ${unverified.host}; protocol ${unverified.version}; LAN product key unverified; not saved automatically`); continue; }
      if (!device && mismatch) { console.log(`${alias}: candidate IP ${mismatch.host}; protocol ${mismatch.version}; product identifier mismatch; not saved automatically`); continue; }
      if (!device) { console.log(`${alias}: no matching authorized announcement`); continue; }
      c.devices[alias].host = device.host;
      c.devices[alias].version = device.version;
      console.log(`${alias}: IP ${device.host}; candidate protocol ${device.version}`);
    }
    if (found.accepted.size) {
      const temp = `${configPath}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify(c, null, 2), { flag: 'wx' });
      await rename(temp, configPath);
    }
    return;
  }
  const selected = process.argv[3] === '--device' ? process.argv[4] : undefined;
  const aliases: Alias[] = command === 'validate' && process.argv[3] === '--both' && process.argv.length === 4 ? ['bulb-1','bulb-2'] : selected === 'bulb-1' || selected === 'bulb-2' ? [selected] : [];
  if (!aliases.length || (selected && process.argv.length !== 5)) throw new Error('Specify --device bulb-1 or bulb-2, or validate --both');
  let failed = false;
  for (const alias of aliases) {
    const d = c.devices[alias];
    if (!d.host || !isPrivateOnSubnet(d.host, c.localAddress, c.netmask) || !d.version || !['3.1','3.2','3.3','3.4','3.5'].includes(d.version)) { console.error(`${alias}: verified private IP and candidate protocol required`); failed = true; continue; }
    let key: Buffer | undefined;
    let client: ReturnType<typeof createLocalTuyaClient> | undefined;
    try {
      key = await keyFor(alias);
      client = createLocalTuyaClient({ deviceId: d.id, host: d.host, version: d.version, localKey: key.toString('ascii') });
      key.fill(0);
      for (let i = 0; i < 150 && !client.connected; i++) await delay(100);
      if (!client.connected) throw new Error('Connection did not become ready');
      const points = await client.readDataPoints();
      if (command === 'inspect') {
        console.log(`${alias}: LAN read succeeded; protocol ${d.version}${d.version === '3.1' ? ' (read alone does not prove the key)' : ''}`);
        console.log(JSON.stringify(points, null, 2));
      } else {
        const prepared = prepareValidation(alias, points);
        console.log(`${alias}: snapshot is suitable for preparing ${prepared.stages.join(', ')}; no physical validation performed.`);
        console.log(`${alias}: writes blocked: product association is unresolved and physical test execution is not implemented.`);
      }
    } catch { console.error(`${alias}: read or preparation failed; no physical validation performed.`); failed = true; }
    finally { key?.fill(0); await client?.close(); }
  }
  if (failed || command === 'validate') process.exitCode = 1;
}
main().catch((error: unknown) => { const safe = error instanceof Error && /^(Usage:|Physical validation|Invalid local configuration|Discovery blocked:|Specify --device|Configure a verified|Credential unavailable|Credential helper|Connection did not become ready)/.test(error.message) ? error.message : 'PoC failed. Check local configuration, network and credentials.'; console.error(safe); process.exitCode = 1; });
