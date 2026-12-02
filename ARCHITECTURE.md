# SmartHome Database Sync

## Responsabilidade e fluxo

O processo Node.js recebe MQTT, valida JSON e encaminha alterações à Device API por HTTP. A API é a fronteira de persistência observável. O serviço não abre conexões de banco nem recebe ConnectionString.

| Mensagem                                             | Operações na ordem de execução                                                                                                                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capability                                           | PATCH do valor. Em 404, tenta criar a capability se houver tipo. Se a criação indicar dispositivo Zigbee ausente, solicita discovery. Após atualização ou criação, publica em `device/updated`. |
| Capability especial ou discovery com `type=property` | Atualiza estado por PATCH de dispositivo ou propriedade por PUT, conforme as regras existentes de estado, Wi-Fi e bateria.                                                                      |
| Discovery                                            | Consulta dispositivo. Atualiza cadastro e propriedades ou cria cadastro. Consulta e cria capabilities ausentes e publica as capabilities recebidas no tópico de entrada de estado.              |
| Métricas                                             | Achata objetos aninhados em nomes com ponto e executa um PUT por propriedade, sequencialmente.                                                                                                  |

O roteador compara tópicos por igualdade. Os validadores limitam tamanho da mensagem, identificadores e coleções de discovery. As funções em `application` coordenam as operações. `domain` concentra regras puras e `infrastructure/http` monta os caminhos sob `devices/` e classifica falhas. MQTT.js cuida da conexão, Axios do transporte HTTP e Pino dos logs correlacionados.

## Contrato de produção

Fonte: Infra-IoT, branch `spec/environment-secrets-migration`, commit `2792b7a`, arquivo `enviroments/prod/apps/stack.devices.yml`, serviço `database-sync`. Uma réplica, com política de reinício do Swarm.

| Variável                                  | Valor do manifest                                              |
| ----------------------------------------- | -------------------------------------------------------------- |
| MQTT_HOST / MQTT_PORT / MQTT_PROTOCOL     | mqtt_emqx / 1883 / mqtt                                        |
| MQTT_AUTH_MODE / MQTT_USERNAME            | username_password / smarthomeiot                               |
| MQTT_PASSWORD_FILE                        | /run/secrets/mqtt-password                                     |
| MQTT_CLIENT_ID                            | database-sync                                                  |
| MQTT_SUBSCRIBE_TOPIC / MQTT_PUBLISH_TOPIC | device/state / device/updated                                  |
| MQTT_TOPIC_SMARTHOME_DISCOVERY            | smarthome/discovery                                            |
| MQTT_TOPIC_ARDUINO_SYNC                   | device/arduino/command, declarado sem consumidor neste serviço |
| API_URL                                   | http://devices_api:8080/api/v1/                                |
| TZ / NODE_ENV                             | America/Bahia / production                                     |

O único secret montado é `devices_database_sync_mqtt_password_v1`. A aplicação lê o arquivo em UTF-8 na inicialização e remove uma quebra de linha final. Arquivo ausente, ilegível ou em branco, usuário ausente e modo incompatível impedem a conexão. A rotação requer reinício. Development aceita o mesmo contrato com arquivo local. A API recebe JSON sem credenciais adicionais. A assinatura de métricas existente usa `device/metrics`, com override histórico `MQTT_TOPIC_METRICS` fora do manifest.

## Diagnóstico e decisões

A entrada já compunha casos de uso testáveis, porém os managers antigos duplicavam discovery e capability e alguns testes só exercitavam esse caminho. Os testes de erro agora chamam o gateway em uso. A revisão eliminou o alias HTTP, o método POST de métricas exclusivo de teste e o emissor manual de discovery. O caminho ativo de métricas continua usando PUT. O princípio compartilhado com AlexaSync é concentrar validação de configuração e manter os adaptadores nas bordas. O domínio e os casos de uso existentes continuam independentes do broker.

Originalmente, o cliente aceitava senha no ambiente, o adaptador retinha o erro Axios completo, as requisições não tinham timeout e o processo não drenava trabalho ao receber sinais. A revisão fixou 15 s para o timeout HTTP. Logs de falhas de mensagens usam correlação, código e indicação de transitoriedade. A decisão de discovery Zigbee conserva somente a indicação de dispositivo ausente da resposta 404.

## Disponibilidade e integridade

- A cada conexão, inclusive após queda, o serviço solicita as três assinaturas. MQTT.js mantém sua reconexão automática. Uma assinatura recusada gera erro no log e aguarda a próxima conexão. A sessão limpa e o QoS padrão 0 não oferecem replay do intervalo offline.
- Cada mensagem tem execução assíncrona independente. JSON inválido, rejeição do handler e falha HTTP encerram aquela execução. Uma mensagem posterior pode ter sucesso quando a API retorna. O indicador `retryable` classifica o erro e não agenda nova tentativa.
- Uma falha de gravação pode perder a atualização. Em timeout, o resultado remoto pode ser desconhecido. Um sucesso HTTP representa o que a API informou. O protocolo MQTT não confirma o commit no destino.
- PUTs de métricas e operações de discovery podem parar após gravar parte dos dados. A publicação subsequente pode falhar após sucesso HTTP. Não há transação entre chamadas ou entre HTTP e MQTT.
- Duplicatas podem repetir chamadas, timestamps de discovery e eventos publicados. Mensagens concorrentes podem completar em ordem inversa. Um valor antigo pode prevalecer e duas consultas seguidas de criação podem disputar o mesmo registro. A política da API para conflitos e durabilidade interna fica fora desta verificação.
- SIGINT e SIGTERM desregistram a entrada, aguardam os handlers ativos e fecham MQTT. O prazo total de 10 s limita a drenagem e pode interromper operações em curso. Erros fatais encerram o processo com falha. Sob carga ou indisponibilidade não há limite explícito de concorrência, armazenamento durável ou recuperação do trabalho em memória.

Para decisão do Arquiteto, se houver requisito de entrega durável, definir primeiro identidade e ordenação dos eventos, idempotência na API e o ponto de confirmação. Só então avaliar armazenamento durável, reentrega e coordenação das publicações. Repetir automaticamente uma operação de resultado desconhecido pode duplicar efeitos.
