const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const packet = createRequire(require.resolve('../../src/package.json'))('mqtt-packet');

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`cliente reassina após queda e encerra com ${signal}`, { timeout: 12000 }, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mqtt-sync-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'password');
    const password = 'synthetic-test-password';
    fs.writeFileSync(file, password);
    const sessions = [];
    const sockets = new Set();
    let disconnected = false;
    const broker = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => {});
      const parser = packet.parser();
      const topics = [];
      sessions.push(topics);
      socket.on('data', (data) => parser.parse(data));
      parser.on('packet', (msg) => {
        if (msg.cmd === 'connect') {
          assert.equal(msg.password.toString(), password);
          socket.write(packet.generate({ cmd: 'connack', returnCode: 0 }));
        } else if (msg.cmd === 'subscribe') {
          topics.push(...msg.subscriptions.map((sub) => sub.topic));
          socket.write(packet.generate({ cmd: 'suback', messageId: msg.messageId, granted: [0] }));
          if (topics.length === 3) {
            if (sessions.length === 1) socket.destroy();
            else child.kill(signal);
          }
        } else if (msg.cmd === 'disconnect') disconnected = true;
      });
    });
    broker.listen(0, '127.0.0.1');
    await once(broker, 'listening');
    t.after(() => {
      for (const socket of sockets) socket.destroy();
      broker.close();
    });
    const child = spawn(process.execPath, [require.resolve('../../src/app/app')], {
      env: {
        NODE_ENV: 'production',
        MQTT_HOST: '127.0.0.1',
        MQTT_PORT: String(broker.address().port),
        MQTT_AUTH_MODE: 'username_password',
        MQTT_USERNAME: 'technical',
        MQTT_PASSWORD_FILE: file,
        MQTT_SUBSCRIBE_TOPIC: 'custom/state',
        API_URL: 'http://127.0.0.1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    t.after(() => child.kill('SIGKILL'));
    let output = '';
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk) => {
        output += chunk;
      });
    const [code] = await once(child, 'close');
    assert.equal(code, 0);
    assert.deepEqual(
      sessions,
      Array.from({ length: 2 }, () => ['custom/state', 'smarthome/discovery', 'device/metrics']),
    );
    assert.equal(disconnected, true);
    assert.equal(output.includes(password), false);
  });
}
