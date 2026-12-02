const assert = require('node:assert/strict');
const test = require('node:test');

const { formatDate } = require('../../src/app/utils/date');
const { buildZigbeeDiscoveryPayload } = require('../../src/app/domain/capability-rules');
const { createConnectionLogContext } = require('../../src/app/mqtt/client');

test('contexto de log MQTT não expõe credenciais', () => {
  const context = createConnectionLogContext({
    host: 'broker.local',
    port: 8883,
    protocol: 'mqtts',
    username: 'user',
    password: 'secret',
    clientId: 'database-sync',
    rejectUnauthorized: true,
  });

  assert.deepEqual(context, {
    host: 'broker.local',
    port: 8883,
    protocol: 'mqtts',
    clientId: 'database-sync',
    rejectUnauthorized: true,
    authenticated: true,
  });
  assert.equal(JSON.stringify(context).includes('secret'), false);
  assert.equal(Object.hasOwn(context, 'password'), false);
  assert.equal(Object.hasOwn(context, 'username'), false);
});

test('datas usam um único formato', () => {
  assert.equal(formatDate(new Date(2026, 6, 13, 12, 34, 56)), '2026-07-13 12:34:56');

  const discovery = buildZigbeeDiscoveryPayload('zigbee-AABBCCDDEEFF', '2026-07-13 12:34:56');
  assert.equal(discovery.last_active, '2026-07-13 12:34:56');
  assert.equal(discovery.mac_address, 'AA:BB:CC:DD:EE:FF');
});
