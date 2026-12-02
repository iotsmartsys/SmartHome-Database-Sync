# Smart Home Database Sync

Sincroniza eventos MQTT de dispositivos com a Device API. O [documento de arquitetura](ARCHITECTURE.md) descreve os tópicos, o contrato de produção e as garantias de entrega.

## Desenvolvimento

Com Node.js 22.13 ou superior na linha 22, execute na raiz com um broker e uma Device API locais. Configure o broker para o usuário e a senha sintéticos do exemplo.

```sh
npm ci --prefix src
cp .env.example .local.env
mkdir -p .secrets
(umask 077 && printf '%s\n' 'local-test-password' > .secrets/mqtt-password)
make local
```

## Verificação

```sh
cd src
npm test
npm run lint
npm run format:check
```

Os testes usam mocks, sockets MQTT locais e HTTP em portas efêmeras.
