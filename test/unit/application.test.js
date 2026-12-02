const assert = require('node:assert/strict');
const test = require('node:test');

const { NotFoundError } = require('../../src/app/utils/errors');
const { createApplication } = require('../../src/app/application/create-application');

function createLogger() {
  return { info() {}, warn() {}, error() {}, debug() {} };
}

test('caso de uso de discovery cria dispositivo e retorna eventos sem MQTT', async () => {
  const calls = [];
  const application = createApplication({
    logger: createLogger(),
    clock: () => '2026-07-13 12:34:56',
    platformResolver: () => 'ESP32',
    deviceApi: {
      getDevice: async () => {
        throw new NotFoundError('not found');
      },
      createDevice: async (device) => {
        calls.push({ type: 'createDevice', device });
        return { status: 201 };
      },
      getCapability: async () => {
        throw new NotFoundError('not found');
      },
      createCapabilities: async (_deviceId, capabilities) => {
        calls.push({ type: 'createCapabilities', capabilities });
        return { status: 201 };
      },
    },
  });

  const result = await application.processDiscovery({
    device_id: 'device-01',
    properties: [],
    capabilities: [{ capability_name: 'on_off', type: 'boolean', value: false }],
  });

  assert.equal(calls[0].type, 'createDevice');
  assert.equal(calls[0].device.platform, 'ESP32');
  assert.equal(calls[1].capabilities[0].value, false);
  assert.deepEqual(result.events, [
    {
      type: 'capability_received',
      payload: { device_id: 'device-01', capability_name: 'on_off', type: 'boolean', value: false },
    },
  ]);
});

test('caso de uso de capability retorna evento após atualização persistida', async () => {
  const application = createApplication({
    logger: createLogger(),
    deviceApi: {
      updateCapabilityValue: async () => ({ status: 200 }),
    },
  });

  const result = await application.processCapabilityUpdate({
    device_id: 'device-01',
    capability_name: 'on_off',
    value: true,
  });

  assert.deepEqual(result, {
    action: 'capability_updated',
    events: [
      { type: 'capability_updated', deviceId: 'device-01', capabilityName: 'on_off', value: true },
    ],
  });
});

test('caso de uso de propriedade trata device_state como patch de dispositivo', async () => {
  let patches;
  const application = createApplication({
    logger: createLogger(),
    deviceApi: {
      updateDevice: async (_deviceId, receivedPatches) => {
        patches = receivedPatches;
        return { status: 200 };
      },
    },
  });

  const result = await application.processPropertyUpdate({
    deviceId: 'device-01',
    propertyName: 'device_state',
    value: 'online',
  });

  assert.deepEqual(patches, [{ op: 'replace', path: 'state', value: 'online' }]);
  assert.equal(result.action, 'device_updated');
});

test('caso de uso de métricas transforma dinamicamente cada campo em propriedade', async () => {
  const persisted = [];
  const application = createApplication({
    logger: createLogger(),
    deviceApi: {
      upsertProperty: async (deviceId, property) => {
        persisted.push({ deviceId, property });
        return { status: 200 };
      },
    },
  });

  const result = await application.processDeviceMetrics({
    device_id: 'esp32c6-FFFE17',
    uptime_ms: 432758344,
    cpu_cores: 1,
    cpu_percent: 99.8,
    memory_percent: 34.9,
    temperature_c: 52.6,
    frequency_mhz: 160,
    new_metric: true,
    network: {
      rssi: -46,
      last_desconnected: 176666,
      desconnected_rason: 0,
      connection_count: 2,
    },
  });

  assert.deepEqual(
    persisted.map(({ property }) => property),
    [
      { name: 'uptime_ms', description: 'uptime_ms', value: '432758344' },
      { name: 'cpu_cores', description: 'cpu_cores', value: '1' },
      { name: 'cpu_percent', description: 'cpu_percent', value: '99.8' },
      { name: 'memory_percent', description: 'memory_percent', value: '34.9' },
      { name: 'temperature_c', description: 'temperature_c', value: '52.6' },
      { name: 'frequency_mhz', description: 'frequency_mhz', value: '160' },
      { name: 'new_metric', description: 'new_metric', value: 'true' },
      { name: 'network.rssi', description: 'network.rssi', value: '-46' },
      {
        name: 'network.last_desconnected',
        description: 'network.last_desconnected',
        value: '176666',
      },
      {
        name: 'network.desconnected_rason',
        description: 'network.desconnected_rason',
        value: '0',
      },
      {
        name: 'network.connection_count',
        description: 'network.connection_count',
        value: '2',
      },
    ],
  );
  assert.ok(persisted.every(({ deviceId }) => deviceId === 'esp32c6-FFFE17'));
  assert.deepEqual(result, { action: 'device_metrics_persisted' });
});

test('falha no segundo PUT mantém o primeiro e permite nova mensagem após recuperação', async () => {
  const writes = [];
  let available = false;
  const application = createApplication({
    logger: createLogger(),
    deviceApi: {
      async upsertProperty(_id, property) {
        if (property.name === 'second' && !available) throw new Error('unavailable');
        writes.push(property.name);
      },
    },
  });
  await assert.rejects(
    () => application.processDeviceMetrics({ device_id: 'd', first: 1, second: 2, third: 3 }),
    /unavailable/,
  );
  available = true;
  await application.processDeviceMetrics({ device_id: 'd', next: 4 });
  assert.deepEqual(writes, ['first', 'next']);
});
