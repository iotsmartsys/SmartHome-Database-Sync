const assert = require('node:assert/strict');
const test = require('node:test');

const { createConfig, validateConfig } = require('../../src/app/utils/config');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbsync-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, 'password');
fs.writeFileSync(file, ' synthetic password \r\n');

function validEnvironment(overrides = {}) {
  return {
    MQTT_HOST: 'broker.local',
    MQTT_PORT: '8883',
    MQTT_PROTOCOL: 'mqtts',
    MQTT_USERNAME: 'service',
    MQTT_AUTH_MODE: 'username_password',
    MQTT_PASSWORD_FILE: file,
    API_URL: 'https://api.example.com',
    ...overrides,
  };
}

test('configuração é normalizada, validada e imutável', () => {
  const config = createConfig(validEnvironment());

  assert.equal(config.host_port_mqtt, 8883);
  assert.equal(config.mqtt_topic, 'device/state');
  assert.equal(validateConfig(config), config);
  assert.equal(Object.isFrozen(config), true);
});

test('configuração acumula erros e falha antes da inicialização', () => {
  const config = createConfig({
    MQTT_PORT: 'invalid',
    MQTT_PROTOCOL: 'tcp',
    API_URL: 'ftp://api.example.com',
  });

  assert.throws(
    () => validateConfig(config),
    (error) => {
      assert.match(error.message, /MQTT_HOST é obrigatório/);
      assert.match(error.message, /MQTT_PORT deve ser um número inteiro/);
      assert.match(error.message, /MQTT_PROTOCOL deve ser um de/);
      assert.match(error.message, /API_URL deve ser uma URL HTTP ou HTTPS válida/);
      return true;
    },
  );
});

test('secret local preserva espaços e remove o terminador de linha', () => {
  assert.equal(createConfig(validEnvironment()).mqtt_password, ' synthetic password ');
});

test('Production rejeita credenciais antigas, modo incorreto e usuário ausente', () => {
  for (const invalid of [
    { MQTT_PASSWORD_FILE: undefined, MQTT_PASSWORD: 'synthetic' },
    { MQTT_USERNAME: undefined, MQTT_USER_NAME: 'legacy' },
    { MQTT_AUTH_MODE: 'anonymous' },
  ]) {
    assert.throws(
      () => validateConfig(createConfig(validEnvironment({ NODE_ENV: 'production', ...invalid }))),
      /Configuração inválida/,
    );
  }
});

test('arquivo ausente, vazio ou ilegível gera apenas diagnóstico estático', () => {
  const empty = path.join(dir, 'empty');
  fs.writeFileSync(empty, '  \n');
  for (const invalid of [empty, dir, path.join(dir, 'missing')]) {
    assert.throws(() => createConfig(validEnvironment({ MQTT_PASSWORD_FILE: invalid })), {
      message: 'MQTT_PASSWORD_FILE vazio ou ilegível',
    });
  }
});

test('entrada de produção rejeita senha legada antes de tentar MQTT', () => {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, [require.resolve('../../src/app/app')], {
    encoding: 'utf8',
    env: {
      ...validEnvironment(),
      NODE_ENV: 'production',
      MQTT_PASSWORD_FILE: '',
      MQTT_PASSWORD: 'legacy-private-value',
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MQTT_PASSWORD_FILE/);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.includes('legacy-private-value'), false);
});
