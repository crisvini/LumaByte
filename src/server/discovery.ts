import { createSocket, type Socket } from 'node:dgram';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { decodeBroadcast, encodeDiscoveryRequest, type DiscoveredTuyaDevice } from '@open-tuya/local';
import { isPrivateOnSubnet } from './network.js';

type Expected = { id: string; cloudProductId?: string; lanProductKey?: string };
export function subnetBroadcast(ip: string, mask: string): string {
  return ip.split('.').map((part, i) => Number(part) | (255 ^ Number(mask.split('.')[i]))).join('.');
}
export function classifyAnnouncement(device: DiscoveredTuyaDevice, source: string, expected: Expected, local: string, mask: string): 'accepted' | 'product-mismatch' | 'product-unverified' | 'ignore' {
  if (device.deviceId !== expected.id || device.host !== source || !isPrivateOnSubnet(source, local, mask)) return 'ignore';
  if (!expected.lanProductKey || !device.productKey) return 'product-unverified';
  return expected.lanProductKey === device.productKey ? 'accepted' : 'product-mismatch';
}
export function authorizedAnnouncement(device: DiscoveredTuyaDevice, source: string, expected: Expected, local: string, mask: string): boolean {
  return classifyAnnouncement(device, source, expected, local, mask) === 'accepted';
}
export async function discoverOnInterface(local: string, mask: string, expected: Record<string, Expected>): Promise<{ accepted: Map<string, DiscoveredTuyaDevice>; mismatches: Map<string, DiscoveredTuyaDevice>; unverified: Map<string, DiscoveredTuyaDevice> }> {
  const active = Object.values(networkInterfaces()).flatMap(a => a ?? []).some(a => a.family === 'IPv4' && !a.internal && a.address === local && a.netmask === mask);
  if (!active || !isPrivateOnSubnet(local, local, mask)) throw new Error('Configured Ethernet address or netmask is not active');
  const sockets: Socket[] = [];
  const results = new Map<string, DiscoveredTuyaDevice>();
  const mismatches = new Map<string, DiscoveredTuyaDevice>();
  const unverified = new Map<string, DiscoveredTuyaDevice>();
  try {
    for (const port of [6666, 6667, 7000]) {
      const socket = createSocket({ type: 'udp4', reuseAddr: true });
      sockets.push(socket);
      socket.on('message', (packet, remote) => {
        const device = decodeBroadcast(packet);
        if (!device) return;
        for (const [alias, candidate] of Object.entries(expected)) {
          const status = classifyAnnouncement(device, remote.address, candidate, local, mask);
          if (status === 'accepted') results.set(alias, device);
          if (status === 'product-mismatch') mismatches.set(alias, device);
          if (status === 'product-unverified') unverified.set(alias, device);
        }
      });
      await new Promise<void>((resolve, reject) => { socket.once('error', reject); socket.bind(port, local, () => { socket.removeListener('error', reject); resolve(); }); });
      socket.on('error', () => {});
    }
    const sender = sockets[2];
    sender.setBroadcast(true);
    const send = () => new Promise<void>((resolve, reject) => sender.send(encodeDiscoveryRequest(local, randomBytes(12)), 7000, subnetBroadcast(local, mask), error => error ? reject(error) : resolve()));
    for (let i = 0; i < 4; i++) { await send(); await delay(i === 3 ? 2000 : 6000); }
    return { accepted: results, mismatches, unverified };
  } finally {
    await Promise.all(sockets.map(socket => new Promise<void>(resolve => { try { socket.close(() => resolve()); } catch { resolve(); } })));
  }
}

export function matchesKnownDevice(device: DiscoveredTuyaDevice, expected: {id:string; observedProductKey?:string; host?:string; version?:string}): boolean {
  return Boolean(expected.observedProductKey) && device.deviceId === expected.id && device.productKey === expected.observedProductKey && device.host === expected.host && device.version === expected.version;
}
