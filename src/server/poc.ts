import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { discoverDevices, createLocalTuyaClient } from '@open-tuya/local';
import { spawn } from 'node:child_process';
import { allInterfacesAuthorized, isPrivateOnSubnet } from './network.js';

type Alias = 'bulb-1' | 'bulb-2';
type Version = '3.1' | '3.2' | '3.3' | '3.4' | '3.5';
type Device = { id: string; productKey?: string; host?: string; version?: Version };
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
  if (command === 'validate') throw new Error('Physical validation is not yet implemented; no commands were sent.');
  const c = await loadConfig();
  if (command === 'discover') {
    const ips = Object.values(networkInterfaces()).flatMap(a => a ?? []).filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address);
    if (!allInterfacesAuthorized(ips, c.localAddress, c.netmask)) throw new Error('Discovery blocked: at least one active IPv4 interface is outside the configured authorized subnet.');
    const discovery = await discoverDevices();
    try {
      await delay(20_000);
      for (const alias of ['bulb-1','bulb-2'] as const) {
        const expected = c.devices[alias], device = discovery.devices.get(expected.id);
        if (!device || !isPrivateOnSubnet(device.host, c.localAddress, c.netmask) || (expected.productKey && expected.productKey !== device.productKey)) { console.log(`${alias}: no matching authorized announcement`); continue; }
        console.log(`${alias}: IP ${device.host}; candidate protocol ${device.version}; product ${device.productKey}`);
      }
    } finally { await discovery.close(); }
    return;
  }
  const alias = process.argv[3] === '--device' ? process.argv[4] : undefined;
  if (alias !== 'bulb-1' && alias !== 'bulb-2') throw new Error('Specify --device bulb-1 or bulb-2');
  const d = c.devices[alias];
  if (!d.host || !isPrivateOnSubnet(d.host, c.localAddress, c.netmask) || !d.version || !['3.1','3.2','3.3','3.4','3.5'].includes(d.version)) throw new Error('Configure a verified private IP and candidate protocol for this device');
  const key = await keyFor(alias);
  let client: ReturnType<typeof createLocalTuyaClient> | undefined;
  try {
    client = createLocalTuyaClient({ deviceId: d.id, host: d.host, version: d.version, localKey: key.toString('ascii') });
    key.fill(0);
    for (let i = 0; i < 150 && !client.connected; i++) await delay(100);
    if (!client.connected) throw new Error('Connection did not become ready');
    const points = await client.readDataPoints();
    console.log(`${alias}: LAN read succeeded; protocol ${d.version}${d.version === '3.1' ? ' (read alone does not prove the key)' : ''}`);
    console.log(JSON.stringify(points, null, 2));
  } finally { key.fill(0); await client?.close(); }
}
main().catch((error: unknown) => { const safe = error instanceof Error && /^(Usage:|Physical validation|Invalid local configuration|Discovery blocked:|Specify --device|Configure a verified|Credential unavailable|Credential helper|Connection did not become ready)/.test(error.message) ? error.message : 'PoC failed. Check local configuration, network and credentials.'; console.error(safe); process.exitCode = 1; });

