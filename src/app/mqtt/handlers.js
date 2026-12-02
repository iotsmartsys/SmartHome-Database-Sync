const { ApplicationError } = require('../utils/errors');
const { mqtt_topic, mqtt_topic_discovery, mqtt_topic_metrics } = require('../utils/config');
const { publish, publishCapabilityUpdate } = require('./publisher');
const correlation = require('../utils/correlation');
const logger = require('../utils/logger');
const { deviceApi } = require('../infrastructure/http/device-api');
const { createApplication } = require('../application/create-application');
const { createMessageRouter } = require('../interfaces/mqtt/message-router');
const { createMqttEventPublisher } = require('../interfaces/mqtt/event-publisher');
const payloadValidator = require('../interfaces/mqtt/payload-validator');

const defaultApplication = createApplication({ deviceApi, logger });
const defaultTopics = {
  capability: mqtt_topic,
  discovery: mqtt_topic_discovery,
  metrics: mqtt_topic_metrics,
};

function createHandlers({
  application = defaultApplication,
  topics = defaultTopics,
  appLogger = logger,
  correlationContext = correlation,
  validator = payloadValidator,
} = {}) {
  async function handleDiscoveryMessage(client, message) {
    const payload = validator.validateDiscoveryPayload(validator.parseJsonMessage(message));
    if (payload.type === 'property') {
      return application.processPropertyUpdate({
        deviceId: payload.device_id,
        propertyName: payload.property_name,
        value: payload.value,
        description: payload.property_name,
      });
    }
    const result = await application.processDiscovery(payload);
    await createMqttEventPublisher({
      client,
      topics,
      publish,
      publishCapabilityUpdate,
    }).publishEvents(result.events || []);
    return result;
  }

  async function handleCapabilityMessage(client, message) {
    const payload = validator.validateCapabilityPayload(validator.parseJsonMessage(message));
    const result = await application.processCapabilityUpdate(payload);
    await createMqttEventPublisher({
      client,
      topics,
      publish,
      publishCapabilityUpdate,
    }).publishEvents(result.events || []);
    return result;
  }

  async function handleMetricsMessage(_client, message) {
    const payload = validator.validateMetricsPayload(validator.parseJsonMessage(message));
    return application.processDeviceMetrics(payload);
  }

  const router = createMessageRouter({
    topics,
    logger: appLogger,
    handlers: {
      capability: handleCapabilityMessage,
      discovery: handleDiscoveryMessage,
      metrics: handleMetricsMessage,
    },
  });

  function registerHandlers(client) {
    const pending = new Set();
    function onConnect() {
      for (const topic of Object.values(topics)) subscribe(client, topic, appLogger);
    }
    function onMessage(topic, message) {
      const task = correlationContext.runWithId(correlationContext.generateId(), async () => {
        try {
          await router.route(client, topic, message);
        } catch (err) {
          appLogger.error(
            {
              code: err instanceof ApplicationError ? err.code : 'HANDLER_ERROR',
              retryable: err instanceof ApplicationError && err.retryable,
            },
            'Erro no processamento da mensagem',
          );
        }
      });
      pending.add(task);
      task.then(() => pending.delete(task));
    }
    client.on('connect', onConnect);
    client.on('message', onMessage);
    return async function drain() {
      client.off('message', onMessage);
      client.off('connect', onConnect);
      await Promise.all(pending);
    };
  }

  return {
    registerHandlers,
    handleMessage: router.route,
    handleDiscoveryMessage,
    handleCapabilityMessage,
    handleMetricsMessage,
  };
}

function subscribe(client, topic, appLogger) {
  client.subscribe(topic, (err, granted) => {
    if (err || granted?.some(({ qos }) => qos >= 128))
      appLogger.error({ topic }, 'Erro ao subscrever ao tópico');
    else appLogger.info({ topic }, 'Subscrito ao tópico');
  });
}

const defaultHandlers = createHandlers();

module.exports = {
  createHandlers,
  ...defaultHandlers,
};
