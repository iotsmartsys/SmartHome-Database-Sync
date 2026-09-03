const { buildPropertyUpdate } = require('../domain/device-mapper');
const { validateDeviceId } = require('./validation');

function createProcessDeviceMetrics({ deviceApi, logger }) {
  return async function processDeviceMetrics(payload) {
    const deviceId = payload.device_id;
    validateDeviceId(deviceId);

    const properties = Object.entries(payload)
      .filter(([name]) => name !== 'device_id')
      .flatMap(([name, value]) => flattenProperty(name, value));

    for (const [name, value] of properties) {
      await deviceApi.upsertProperty(deviceId, buildPropertyUpdate(name, value));
    }

    logger.info(
      { device_id: deviceId, property_count: properties.length },
      'Métricas do dispositivo persistidas como propriedades',
    );
    return { action: 'device_metrics_persisted' };
  };
}

function flattenProperty(name, value) {
  if (isPlainObject(value) && Object.keys(value).length > 0) {
    return Object.entries(value).flatMap(([childName, childValue]) =>
      flattenProperty(`${name}.${childName}`, childValue),
    );
  }

  return [[name, serializePropertyValue(value)]];
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function serializePropertyValue(value) {
  if (typeof value === 'string') return value;
  if (value === undefined) return 'undefined';
  return JSON.stringify(value);
}

module.exports = { createProcessDeviceMetrics, flattenProperty };
