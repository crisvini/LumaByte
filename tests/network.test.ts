import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { isPrivateOnSubnet, allInterfacesAuthorized } from '../src/server/network.js';
test('accepts only usable private IPv4 addresses on the expected subnet', () => {
  assert.equal(isPrivateOnSubnet('192.168.68.42', '192.168.68.72', '255.255.255.0'), true);
  for (const address of ['192.168.69.1', '8.8.8.8', '192.168.68.255', '192.168.68.0', '192.168.68.999']) assert.equal(isPrivateOnSubnet(address, '192.168.68.72', '255.255.255.0'), false);
});
test('rejects discovery when any active IPv4 interface is outside the authorized subnet', () => {
  assert.equal(allInterfacesAuthorized(['192.168.68.72', '172.22.240.1'], '192.168.68.72', '255.255.255.0'), false);
  assert.equal(allInterfacesAuthorized(['192.168.68.72'], '192.168.68.72', '255.255.255.0'), true);
});

test('selects a unique physical Ethernet address within the authorized subnet and pins its interface', async () => {
  const { selectAuthorizedEthernet } = await import('../src/server/network.js');
  const authorized = { localAddress: '192.168.68.72', netmask: '255.255.252.0' };
  const ethernet = { interfaceIndex: 5, address: '192.168.69.10', prefixLength: 22 };
  assert.deepEqual(selectAuthorizedEthernet(authorized, [ethernet]), ethernet);
  assert.deepEqual(selectAuthorizedEthernet(authorized, [ethernet], 5), ethernet);
  assert.equal(selectAuthorizedEthernet(authorized, [ethernet], 6), undefined);
  assert.equal(selectAuthorizedEthernet(authorized, [ethernet, { ...ethernet, interfaceIndex: 6 }]), undefined);
  assert.equal(selectAuthorizedEthernet(authorized, [{ ...ethernet, address: '192.168.72.1' }]), undefined);
  assert.equal(selectAuthorizedEthernet(authorized, [{ ...ethernet, prefixLength: 24 }]), undefined);
});

test('binds Tuya TCP connections to the requested local interface address', async () => {
  const { createServer } = await import('node:net');
  const { openConnection } = await import('@open-tuya/local');
  let resolvePeer!: (address: string | undefined) => void;
  const peer = new Promise<string | undefined>(resolve => { resolvePeer = resolve; });
  const server = createServer(socket => { resolvePeer(socket.remoteAddress); socket.on('error', () => undefined); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const connection = await openConnection({ host: '127.0.0.1', port: address.port, localAddress: '127.0.0.2', version: '3.3',
      localKey: '1234567890abcdef', onFrame() {}, onDroppedFrame() {}, onClose() {} });
    assert.equal(await peer, '127.0.0.2');
    await connection.close();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('uses only the current addresses of the verified physical adapter', async () => {
  const { addressesForPhysicalAdapters } = await import('../src/server/network.js');
  const ethernet = { address: '192.168.69.20', netmask: '255.255.252.0', family: 'IPv4' as const,
    mac: '00:11:22:33:44:55', internal: false, cidr: '192.168.69.20/22' };
  const adapters = [{ interfaceIndex: 5, name: 'Ethernet', mac: '00-11-22-33-44-55' }];
  assert.deepEqual(addressesForPhysicalAdapters(adapters, { Ethernet: [ethernet], Virtual: [{ ...ethernet, address: '192.168.69.21' }] }),
    [{ interfaceIndex: 5, address: '192.168.69.20', prefixLength: 22 }]);
  assert.deepEqual(addressesForPhysicalAdapters(adapters, { Ethernet: [{ ...ethernet, mac: '00:11:22:33:44:66' }] }), []);
  assert.deepEqual(addressesForPhysicalAdapters(adapters, { Ethernet: [{ ...ethernet, netmask: '255.0.255.0' }] }), []);
});
