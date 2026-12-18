import { isIPv4 } from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import type { AuthorizedNetwork } from './state-schema.js';

function numberOf(ip: string): number { return ip.split('.').reduce((n, x) => ((n << 8) | Number(x)) >>> 0, 0); }
export function isPrivateOnSubnet(ip: string, local: string, mask: string): boolean {
  if (!isIPv4(ip) || !isIPv4(local) || !isIPv4(mask)) return false;
  const n = numberOf(ip), l = numberOf(local), m = numberOf(mask), host = (n & ~m) >>> 0;
  const privateIp = (n >>> 24) === 10 || (n >>> 20) === 0xac1 || (n >>> 16) === 0xc0a8;
  return privateIp && (n & m) === (l & m) && host !== 0 && host !== ((~m) >>> 0);
}
export function allInterfacesAuthorized(ips: string[], local: string, mask: string): boolean {
  return ips.length > 0 && ips.every(ip => isPrivateOnSubnet(ip, local, mask));
}

export interface EthernetAddress {
  readonly interfaceIndex: number;
  readonly address: string;
  readonly prefixLength: number;
}

/** Fail closed on ambiguous physical Ethernet matches or a changed interface. */
export function selectAuthorizedEthernet(network: AuthorizedNetwork, addresses: readonly EthernetAddress[], pinnedIndex?: number): EthernetAddress | undefined {
  const prefix = network.netmask.split('.').reduce((sum, part) => sum + Number(part).toString(2).replace(/0/g, '').length, 0);
  const matches = addresses.filter(item => Number.isInteger(item.interfaceIndex) && item.interfaceIndex > 0 &&
    item.prefixLength === prefix && isPrivateOnSubnet(item.address, network.localAddress, network.netmask));
  if (matches.length !== 1 || (pinnedIndex !== undefined && matches[0]!.interfaceIndex !== pinnedIndex)) return undefined;
  return matches[0];
}

const execute = promisify(execFile);
export interface PhysicalAdapter {
  readonly interfaceIndex: number;
  readonly name: string;
  readonly mac: string;
}
let adapterCache: readonly PhysicalAdapter[] = [];
let adapterCacheExpiresAt = 0;
let adapterRefresh: Promise<readonly PhysicalAdapter[]> | undefined;

async function physicalAdapters(): Promise<readonly PhysicalAdapter[]> {
  if (Date.now() < adapterCacheExpiresAt) return adapterCache;
  if (adapterRefresh) return adapterRefresh;
  adapterRefresh = (async () => {
    const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = "$ErrorActionPreference='Stop'; $r=@(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' -and $_.HardwareInterface -and $_.MediaType -eq '802.3' -and $_.NdisPhysicalMedium -ne 9 } | ForEach-Object { @{interfaceIndex=[int]$_.ifIndex;name=$_.Name;mac=$_.MacAddress} }); ConvertTo-Json -InputObject $r -Compress";
    try {
      const { stdout } = await execute(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20_000, maxBuffer: 65536 });
      const result: unknown = JSON.parse(stdout);
      if (!Array.isArray(result)) throw new Error('Adapter enumeration unavailable');
      adapterCache = result.filter((item): item is PhysicalAdapter => typeof item === 'object' && item !== null &&
        typeof item.interfaceIndex === 'number' && typeof item.name === 'string' && typeof item.mac === 'string');
      adapterCacheExpiresAt = Date.now() + (adapterCache.length > 0 ? 30_000 : 2_500);
      return adapterCache;
    } catch {
      adapterCache = [];
      adapterCacheExpiresAt = 0;
      return [];
    }
  })().finally(() => { adapterRefresh = undefined; });
  return adapterRefresh;
}

export async function physicalEthernetAddresses(): Promise<readonly EthernetAddress[]> {
  if (process.platform !== 'win32') return [];
  return addressesForPhysicalAdapters(await physicalAdapters(), networkInterfaces());
}

export function addressesForPhysicalAdapters(adapters: readonly PhysicalAdapter[], interfaces: ReturnType<typeof networkInterfaces>): readonly EthernetAddress[] {
  return adapters.flatMap(adapter => (interfaces[adapter.name] ?? []).flatMap(address => {
    if (address.family !== 'IPv4' || address.internal ||
        address.mac.replace(/[:-]/g, '').toLowerCase() !== adapter.mac.replace(/[:-]/g, '').toLowerCase()) return [];
    const bits = address.netmask.split('.').map(part => Number(part).toString(2).padStart(8, '0')).join('');
    if (!/^1+0+$/.test(bits)) return [];
    return [{ interfaceIndex: adapter.interfaceIndex, address: address.address, prefixLength: bits.indexOf('0') }];
  }));
}
