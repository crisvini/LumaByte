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
