const { createClient } = require('./mqtt/client');
const { registerHandlers } = require('./mqtt/handlers');
const config = require('./utils/config');
const logger = require('./utils/logger');

function start() {
  config.validateConfig(config);
  const client = createClient();
  const drain = registerHandlers(client);
  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => {
      logger.error('Prazo de encerramento esgotado');
      process.exit(1);
    }, 10000);
    try {
      await drain();
      await client.endAsync();
    } finally {
      clearTimeout(deadline);
      process.off('SIGTERM', shutdown);
      process.off('SIGINT', shutdown);
    }
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return client;
}

// Inicia imediatamente quando executado diretamente
if (require.main === module) {
  process.on('uncaughtException', () => {
    process.stderr.write('Falha fatal no serviço\n');
    process.exit(1);
  });
  try {
    start();
  } catch (error) {
    process.stderr.write(
      config.isConfigError(error) ? error.message + '\n' : 'Falha na inicialização\n',
    );
    process.exitCode = 1;
  }
}

module.exports = { start };
