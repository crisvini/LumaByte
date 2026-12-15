import { isIPv4 } from 'node:net';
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
