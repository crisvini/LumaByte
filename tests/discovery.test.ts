import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { authorizedAnnouncement, subnetBroadcast } from '../src/server/discovery.js';
const device = { deviceId: 'id-1', host: '192.168.70.5', productKey: 'product-1', version: '3.3' as const };
test('uses the Ethernet subnet broadcast', () => assert.equal(subnetBroadcast('192.168.68.72', '255.255.252.0'), '192.168.71.255'));
test('matches identity, product, source and authorized subnet', () => {
  const expected = { id: 'id-1', lanProductKey: 'product-1' };
  assert.equal(authorizedAnnouncement(device, '192.168.70.5', expected, '192.168.68.72', '255.255.252.0'), true);
  assert.equal(authorizedAnnouncement(device, '192.168.70.6', expected, '192.168.68.72', '255.255.252.0'), false);
  assert.equal(authorizedAnnouncement(device, '192.168.70.5', {...expected, lanProductKey:'other'}, '192.168.68.72', '255.255.252.0'), false);
  assert.equal(authorizedAnnouncement(device, '192.168.70.5', {...expected, id:'other'}, '192.168.68.72', '255.255.252.0'), false);
  assert.equal(authorizedAnnouncement({...device, host:'172.22.240.5'}, '172.22.240.5', expected, '192.168.68.72', '255.255.252.0'), false);
});

test('reports a product mismatch without accepting the candidate', async () => {
  const { classifyAnnouncement } = await import('../src/server/discovery.js');
  assert.equal(classifyAnnouncement(device, '192.168.70.5', {id:'id-1', lanProductKey:'different'}, '192.168.68.72', '255.255.252.0'), 'product-mismatch');
  assert.equal(classifyAnnouncement(device, '192.168.70.6', {id:'id-1', lanProductKey:'different'}, '192.168.68.72', '255.255.252.0'), 'ignore');
});

test('keeps cloud and LAN product identifiers separate and requires a pinned LAN identifier', async () => {
  const { classifyAnnouncement } = await import('../src/server/discovery.js');
  assert.equal(classifyAnnouncement(device, '192.168.70.5', {id:'id-1', cloudProductId:'cloud-id'}, '192.168.68.72', '255.255.252.0'), 'product-unverified');
  assert.equal(classifyAnnouncement(device, '192.168.70.5', {id:'id-1', cloudProductId:'cloud-id', lanProductKey:'product-1'}, '192.168.68.72', '255.255.252.0'), 'accepted');
});

test('matches previously observed device identity without equating cloud and LAN products', async () => {
  const { matchesKnownDevice } = await import('../src/server/discovery.js');
  const expected = {id:'id-1', cloudProductId:'cloud-id', observedProductKey:'product-1', host:'192.168.70.5', version:'3.3'};
  assert.equal(matchesKnownDevice(device, expected), true);
  assert.equal(matchesKnownDevice({...device, productKey:'changed'}, expected), false);
  assert.equal(matchesKnownDevice({...device, host:'192.168.70.6'}, expected), false);
});
