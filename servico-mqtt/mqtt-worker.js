// mqtt-worker.js
const fs = require("fs");
const crypto = require('crypto');
const mqtt = require('mqtt');
const { createClient } = require('redis');
const { inicializarBanco } = require('./db/init_db.js');
inicializarBanco();
const pool = require('./db/config.js');
const { redisUrl, mqttUrl } = require('./config/conexoes.js');
if (!process.env.MQTT_USER || !process.env.MQTT_PASSWORD) {
    throw new Error('MQTT_USER e MQTT_PASSWORD precisam estar configurados');
}

console.log('🚀 Iniciando o Serviço Broker MQTT...');

const redisClient = createClient({
    url: redisUrl
});

redisClient.on('error', (err) => console.error(' ❌ [REDIS] Erro de conexão:', err.message));

(async () => {
    try {
        await redisClient.connect();
        console.log(' ⚡ [REDIS] Conectado e pronto para operação/PubSub!');
    } catch (err) {
        console.error(' ❌ [REDIS] Falha ao conectar ao Redis:', err.message);
    }
})();
function gerarTokenSessao() {
    return crypto.randomBytes(24).toString('hex');
}

async function notificarFrontEnd(evento, payload, idUsuario = null) {
    try {
        if (!idUsuario) {
            console.warn(` [REDIS PUB] Evento '${evento}' ignorado sem usuário associado.`);
            return;
        }
        const mensagem = JSON.stringify({
            evento: evento,
            id_usuario: idUsuario,
            payload: payload
        });
        await redisClient.publish('websocket:eventos', mensagem);
    } catch (err) {
        console.error(' ❌ [REDIS PUB] Erro ao enviar notificação:', err.message);
    }
}

async function buscarIdUsuario(codigoSerial) {
    const resultado = await pool.query(
        'SELECT id_usuario FROM sensores WHERE codigo_serial = $1',
        [codigoSerial]
    );
    return resultado.rows[0]?.id_usuario || null;
}

const mqttOptions = {
    clientId: 'api_backend_node_' + Math.random().toString(16).substring(2, 8),
    username: process.env.MQTT_USER,
    password: process.env.MQTT_PASSWORD,
    keepalive: 60,
    reconnectPeriod: 1000,
    rejectUnauthorized: true,
    ca: [fs.readFileSync('../mosquitto/certs/ca.crt')],
    cert: fs.readFileSync('../mosquitto/certs/cliente.crt'),
    key: fs.readFileSync('../mosquitto/certs/cliente.key'),
};

const mqttClient = mqtt.connect(mqttUrl, mqttOptions);

mqttClient.on('connect', () => {
    console.log(' 🟢 [MOSQUITTO] Conectado ao Broker MQTT com sucesso!');

    const topicos = [
        '/sensor/vincular',
        'sensor/vincular',
        '/sensor/dados',
        'sensor/dados',
        '/iniciar/irrigacao',
        'iniciar/irrigacao',
        '/finalizar/irrigacao',
        'finalizar/irrigacao',
        '/sensor/+/lwt',
        'sensor/+/lwt'
    ];

    topicos.forEach((topico) => {
        mqttClient.subscribe(topico, (err) => {
            if (!err) console.log(` 📡 Escutando tópico: ${topico}`);
        });
    });
});

mqttClient.on('error', (erro) => {
    console.error(' ❌ [MOSQUITTO] Erro de conexão no Broker:', erro.message);
});

async function atualizarStatusPresenca(codigoSerial, status = "ONLINE") {
    try {
        if (status === "ONLINE") {
            await redisClient.set(`sensor:status:${codigoSerial}`, "ONLINE", { EX: 90 });
            await redisClient.hSet(`sensor:meta:${codigoSerial}`, "ultimo_visto", new Date().toISOString());
        } else {
            await redisClient.set(`sensor:status:${codigoSerial}`, "OFFLINE");
            await redisClient.del(`status_regar:${codigoSerial}`);
        }
    } catch (err) {
        console.error(` ❌ [REDIS] Erro ao atualizar presença de [${codigoSerial}]:`, err.message);
    }
}

function enviarRespostaStatus(serial, status, mensagem, registroId = null, extra = {}) {
    const resposta = { status, mensagem, timestamp: new Date().toISOString(), ...extra };
    if (registroId) resposta.registro_id = registroId;

    mqttClient.publish(`sensor/${serial}/status`, JSON.stringify(resposta));
    mqttClient.publish(`/sensor/${serial}/status`, JSON.stringify(resposta));
}

function publicarControleSensor(codigoSerial, envelope, { retain = false } = {}) {
    const topico = `/sensor/${codigoSerial}/controle`;
    const payload = JSON.stringify({
        ...envelope,
        codigo_serial: codigoSerial,
        timestamp: new Date().toISOString()
    });
    mqttClient.publish(topico, payload, { qos: 1, retain });
}

mqttClient.on('message', async (topic, message) => {
    let codigo_serial = null;
    try {
        const payloadString = message.toString();

        // 1. TRATAMENTO DE QUEDA DO DISPOSITIVO (LWT)
        if (topic.endsWith('/lwt')) {
            const partes = topic.split('/');
            const serialExtraido = partes[partes.length - 2];
            const idUsuario = await buscarIdUsuario(serialExtraido);
            if (!idUsuario) {
                console.warn(` [LWT] Serial desconhecido ignorado: ${serialExtraido}`);
                return;
            }
            await atualizarStatusPresenca(serialExtraido, "OFFLINE");

            await notificarFrontEnd('dispositivo_status', {
                codigo_serial: serialExtraido,
                online: false
            }, idUsuario);

            console.warn(` 🔴 [LWT] SENSOR DESCONECTADO: [${serialExtraido}]`);
            return;
        }

        const dadosDoSensor = JSON.parse(payloadString);
        codigo_serial = dadosDoSensor.codigo_serial;

        if (typeof codigo_serial !== 'string' || !/^[A-Za-z0-9_:-]{1,100}$/.test(codigo_serial)) {
            return;
        }

        // 2. FLUXO DE VÍNCULO DE HARDWARE
        if (topic === '/sensor/vincular' || topic === 'sensor/vincular') {
            console.log("tentativa de vinculo");
            const chave = dadosDoSensor.chave || dadosDoSensor.chave_secundaria;

            if (!chave) {
                enviarRespostaStatus(codigo_serial, "erro", "Chave de vinculo ausente.");
                return;
            }

            const vinculoUsuarioRaw = await redisClient.getDel(`claim_key:${chave}`);
            if (!vinculoUsuarioRaw) {
                enviarRespostaStatus(codigo_serial, "erro", "Chave de vinculo invalida ou expirada.");
                return;
            }

            const { id_usuario, id_estufa, nome_dispositivo } = JSON.parse(vinculoUsuarioRaw);
            const nomeFinal = nome_dispositivo || `Sensor ${codigo_serial}`;

            const queryPG = `
                INSERT INTO sensores (codigo_serial, id_usuario, id_estufa, nome_dispositivo)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (codigo_serial)
                DO UPDATE SET id_estufa = $3, nome_dispositivo = $4
                WHERE sensores.id_usuario::text = EXCLUDED.id_usuario::text
                RETURNING *;
            `;
            const resPG = await pool.query(queryPG, [codigo_serial, id_usuario, id_estufa, nomeFinal]);
            const sensorVinculado = resPG.rows[0];
            if (!sensorVinculado) {
                enviarRespostaStatus(codigo_serial, "erro", "Serial já vinculado a outro usuário.");
                await notificarFrontEnd('dispositivo_vinculado', {
                    sucesso: false,
                    mensagem: "Este dispositivo já está vinculado a outra conta."
                }, id_usuario);
                return;
            }

            await atualizarStatusPresenca(codigo_serial, "ONLINE");

            const dadosSensorRedis = {
                id_sensor: sensorVinculado.id,
                id_usuario: id_usuario,
                id_estufa: id_estufa,
                codigo_serial: codigo_serial
            };
            await redisClient.set(`sensor_ativo:${codigo_serial}`, JSON.stringify(dadosSensorRedis));

            enviarRespostaStatus(codigo_serial, "sucesso", "Dispositivo vinculado com sucesso!", null);

            await notificarFrontEnd('dispositivo_vinculado', {
                sucesso: true,
                mensagem: "Dispositivo vinculado com sucesso!",
                dispositivo: {
                    id: sensorVinculado.id,
                    codigo_serial: codigo_serial,
                    nome_dispositivo: sensorVinculado.nome_dispositivo,
                    id_estufa: sensorVinculado.id_estufa
                }
            }, id_usuario);

            console.log(` 🟢 [VÍNCULO OK] Sensor [${codigo_serial}] -> Usuário [${id_usuario}] | Estufa [${id_estufa}] | Nome [${nomeFinal}]`);
            return;
        }

        // 3. TELEMETRIA COM VALIDAÇÃO
        if (topic === '/sensor/dados' || topic === 'sensor/dados') {
            const { temperatura, umidade, codigo_serial } = dadosDoSensor;
            const valorTemperatura = Number(temperatura);
            const valorUmidade = Number(umidade);

            if (!Number.isFinite(valorTemperatura) || !Number.isFinite(valorUmidade) || valorUmidade < 0 || valorUmidade > 100) {
                enviarRespostaStatus(codigo_serial, "ERROR", "Leitura de temperatura/umidade inválida.");
                return;
            }

            let id_usuario = null;
            let id_sensor = null;

            const sensorRedis = await redisClient.get(`sensor_ativo:${codigo_serial}`);
            if (sensorRedis) {
                const parsed = JSON.parse(sensorRedis);
                id_usuario = parsed.id_usuario;
                id_sensor = parsed.id_sensor;
            } else {
                const resPG = await pool.query('SELECT id, id_usuario FROM sensores WHERE codigo_serial = $1', [codigo_serial]);
                if (resPG.rows.length > 0) {
                    id_usuario = resPG.rows[0].id_usuario;
                    id_sensor = resPG.rows[0].id;
                }
            }

            if (!id_usuario || !id_sensor) {
                enviarRespostaStatus(codigo_serial, "ERROR", "Dispositivo ainda não está vinculado a uma conta.");
                return;
            }

            await atualizarStatusPresenca(codigo_serial, "ONLINE");

            const queryInsert = `
                INSERT INTO leitura_sensores (codigo_serial, temperatura, umidade, id_sensor)
                VALUES ($1, $2, $3, $4)
                RETURNING id, data_criacao AS data;
            `;
            const resLeitura = await pool.query(queryInsert, [codigo_serial, valorTemperatura, valorUmidade, id_sensor]);
            const novaLeitura = resLeitura.rows[0];

            await notificarFrontEnd('nova_leitura', {
                id_sensor: id_sensor,
                codigo_serial: codigo_serial,
                temperatura: valorTemperatura,
                umidade: valorUmidade,
                data: novaLeitura.data
            }, id_usuario);

            enviarRespostaStatus(codigo_serial, "APPROVED", "Dados salvos.", novaLeitura.id);
            return;
        }

        // 4. COMANDO DE INICIAR IRRIGAÇÃO (TÓPICO ÚNICO /sensor/<serial>/controle)
        if (topic === '/iniciar/irrigacao' || topic === 'iniciar/irrigacao') {
            const idUsuario = await buscarIdUsuario(codigo_serial);
            if (!idUsuario) {
                enviarRespostaStatus(codigo_serial, "ERROR", "Dispositivo não vinculado.");
                return;
            }
            await atualizarStatusPresenca(codigo_serial, "ONLINE");
            await redisClient.set(`status_regar:${codigo_serial}`, "Ativado");

            publicarControleSensor(codigo_serial, {
                tipo: "COMANDO_MANUAL",
                comando: "LIGAR_VALVULA"
            }, { retain: false });

            await notificarFrontEnd('status_irrigacao', {
                codigo_serial: codigo_serial,
                estado: "ATIVADO"
            }, idUsuario);

            enviarRespostaStatus(codigo_serial, "SUCCESS", "Irrigação iniciada.");
            return;
        }

        // 5. COMANDO DE FINALIZAR IRRIGAÇÃO (TÓPICO ÚNICO /sensor/<serial>/controle)
        if (topic === '/finalizar/irrigacao' || topic === 'finalizar/irrigacao') {
            const idUsuario = await buscarIdUsuario(codigo_serial);
            if (!idUsuario) {
                enviarRespostaStatus(codigo_serial, "ERROR", "Dispositivo não vinculado.");
                return;
            }
            await atualizarStatusPresenca(codigo_serial, "ONLINE");
            await redisClient.del(`status_regar:${codigo_serial}`);

            publicarControleSensor(codigo_serial, {
                tipo: "COMANDO_MANUAL",
                comando: "DESLIGAR_VALVULA"
            }, { retain: false });

            await notificarFrontEnd('status_irrigacao', {
                codigo_serial: codigo_serial,
                estado: "DESATIVADO"
            }, idUsuario);

            enviarRespostaStatus(codigo_serial, "SUCCESS", "Irrigação encerrada.");
            return;
        }

    } catch (erro) {
        console.error(` ❌ Erro inesperado no tópico [${topic}]:`, erro.message);
        if (codigo_serial) enviarRespostaStatus(codigo_serial, "ERROR", "Erro interno no processamento.");
    }
});

module.exports = mqttClient;