// controlador.js
const criarToken = require("../auth/criarToken.js");
const criarHash = require("../auth/criarHash.js");
const verificarHash = require("../auth/verificarHash.js");
require("dotenv").config();
const { Usuario, Estufa, Regar } = require("../models/models.js");
const redisClient = require("../controlador/cliente-redis.js");
const pool = require("../db/config.js");
const cliente = require("mqtt");
const { mqttUrl } = require("../config/conexoes");
const crypto = require('crypto');
const fs = require("fs");
const CHAVE_SECRETA_SALA = process.env.JWT_SECRET;

const mqttClient = cliente.connect(mqttUrl, {
    clientId: 'api_backend_node_' + Math.random().toString(16).substr(2, 8),
    username: process.env.MQTT_USER,
    password: process.env.MQTT_PASSWORD,
    keepalive: 60,
    rejectUnauthorized: true,
    reconnectPeriod: 1000,
    ca: fs.readFileSync('../servidor-front-end/cert/ca.crt'),
    cert: fs.readFileSync('../servidor-front-end/cert/cliente.crt'),
    key: fs.readFileSync('../servidor-front-end/cert/cliente.key')
});
mqttClient.on('connect', () => {
    console.log(' 🟢 [MOSQUITTO] Conectado ao Broker MQTT com sucesso!');
});
mqttClient.on('error', (erro) => {
    console.error(' ❌ [MOSQUITTO] Erro de conexão no Broker:', erro.message);
});

function publicarControleSensor(codigoSerial, envelope, { retain = false } = {}) {
    const topico = `/sensor/${codigoSerial}/controle`;
    const payload = JSON.stringify({
        ...envelope,
        codigo_serial: codigoSerial,
        timestamp: new Date().toISOString()
    });
    mqttClient.publish(topico, payload, { qos: 1, retain }, (err) => {
        if (err) console.error(`Erro ao publicar em ${topico}:`, err);
        else console.log(`Publicado em ${topico} (${envelope.tipo})`);
    });
}

async function cadastrarUsuario(usuario, senha, contato, endereco, ip) {
    try {
        const hashsenha = await criarHash(senha);
        const cadastro = await Usuario.create({
            nome: usuario,
            contato: contato,
            endereco: endereco,
            ip: ip,
            hash: hashsenha
        });
        if (cadastro) {
            return { cod: 1 };
        } else {
            throw new Error("Erro ao cadastrar usuario");
        }
    } catch (err) {
        if (err.code === 11000) {
            console.warn("nome de usuario ja existente");
            return { cod: 2 };
        } else {
            console.log("erro ao cadastrar ", err);
            return { cod: 0 };
        }
    }
}

async function loginUsuario(usuario, senha) {
    const usuarioBanco = await Usuario.findOne({ nome: usuario });
    if (!usuarioBanco) return false;
    const senhaValida = await verificarHash(senha, usuarioBanco.hash);
    if (!senhaValida) return false;
    return { cod: true, contato: usuarioBanco.contato, id: usuarioBanco._id.toString() };
}

async function gerarToken(usuario, contato, id) {
    const token = await criarToken(usuario, contato, id);
    return token;
}

async function dadosPainel(nome) {
    try {
        const usuario = await Usuario.findOne({ nome: nome });
        if (!usuario) {
            console.error(`[ERRO PAINEL] Usuário '${nome}' não encontrado no MongoDB.`);
            throw new Error("Usuário não encontrado");
        }

        const usuarioIdStr = usuario._id.toString();
        const estufas = await Estufa.find({ usuarioId: usuario._id });
        const sensores = [];
        const dadosSensores = [];

        const pgSensoresRes = await pool.query(
            'SELECT * FROM sensores WHERE id_usuario::text = $1',
            [usuarioIdStr]
        );
        const sensoresPostgres = pgSensoresRes.rows;

        const idEstufaPadrao = estufas.length > 0 ? estufas[0]._id.toString() : null;

        for (const sensor1 of sensoresPostgres) {
            const codigoSerial = sensor1.codigo_serial;

            let statusRedis = "OFFLINE";
            let statusRegarRedis = null;
            try {
                statusRedis = await redisClient.get(`sensor:status:${codigoSerial}`);
                statusRegarRedis = await redisClient.get(`status_regar:${codigoSerial}`);
            } catch (errRedis) {
                console.warn("[WARN REDIS]:", errRedis.message);
            }

            const estufaIdValida = sensor1.id_estufa ? sensor1.id_estufa.toString() : idEstufaPadrao;
            const sensorIdStr = sensor1.id ? sensor1.id.toString() : `pg_${codigoSerial}`;

            const sensorFormatado = {
                _id: sensorIdStr,
                nome: sensor1.nome_dispositivo || `Sensor ${codigoSerial}`,
                estufaId: estufaIdValida,
                codigo_serial: codigoSerial,
                status: statusRedis || "OFFLINE",
                irigando: statusRegarRedis ? "Ativado" : "Desativado",
                agendamentos: [],
                gatilho: null
            };

            try {
                const agendamentosRaw = await redisClient.get(`regar:${codigoSerial}`);
                if (agendamentosRaw) {
                    sensorFormatado.agendamentos = JSON.parse(agendamentosRaw);
                }
            } catch (e) {
                sensorFormatado.agendamentos = [];
            }

            try {
                const gatilhoRaw = await redisClient.get(`gatilho:${codigoSerial}`);
                if (gatilhoRaw) {
                    sensorFormatado.gatilho = JSON.parse(gatilhoRaw);
                }
            } catch (e) {
                sensorFormatado.gatilho = null;
            }

            sensores.push(sensorFormatado);

            try {
                const pgLeiturasQuery = 'SELECT id, codigo_serial, id_sensor, temperatura, umidade, data_criacao AS data FROM leitura_sensores WHERE codigo_serial = $1 ORDER BY data_criacao DESC LIMIT 50';
                const pgLeiturasRes = await pool.query(pgLeiturasQuery, [codigoSerial]);

                for (const leitura of pgLeiturasRes.rows) {
                    dadosSensores.push({
                        id: leitura.id ? leitura.id.toString() : null,
                        codigo_serial: leitura.codigo_serial,
                        id_sensor: leitura.id_sensor ? leitura.id_sensor.toString() : sensorFormatado._id,
                        temperatura: leitura.temperatura,
                        umidade: leitura.umidade,
                        data: leitura.data
                    });
                }
            } catch (errLeituras) {
                console.error(`[ERRO PG Leituras] Para serial ${codigoSerial}:`, errLeituras.message);
            }
        }

        return {
            usuario: {
                nome: usuario.nome,
                contato: usuario.contato,
                endereco: usuario.endereco
            },
            estufas: estufas || [],
            sensores: sensores || [],
            dados: dadosSensores || []
        };

    } catch (errorGeral) {
        console.error("❌ [FALHA CRÍTICA dadosPainel]:", errorGeral);
        throw errorGeral;
    }
}

async function mudarUsuario(nome, mudansas) {
    try {
        const usuario = await Usuario.findOne({ nome: nome }).select("_id");
        if (!usuario) return null;
        return await Usuario.findByIdAndUpdate(usuario._id, { $set: mudansas }, { returnDocument: "after", runValidators: true })
            .select("-hash -ip");
    } catch (err) {
        throw err;
    }
}

async function criarEstufa(id, nomeEstufa, plantasao, localizasao) {
    if (!id || !nomeEstufa || !plantasao || !localizasao) return null;
    return Estufa.create({
        usuarioId: id,
        nome: nomeEstufa,
        plantasao: plantasao,
        localizasao: localizasao,
    });
}

async function mudarEstufa(nomeUsuario, idEstufa, mudansas) {
    try {
        const usuarioBanco = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
        if (!usuarioBanco) return null;
        return await Estufa.findOneAndUpdate(
            { _id: idEstufa, usuarioId: usuarioBanco._id },
            { $set: mudansas },
            { returnDocument: "after", runValidators: true }
        );
    } catch (err) {
        throw err;
    }
}

async function deletarEstufa(nomeUsuario, idEstufa) {
    try {
        const usuario = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
        if (!usuario) return { sucesso: false, msg: "Estufa não encontrada" };
        const sensoresVinculados = await pool.query(
            'SELECT count(*)::integer AS total FROM sensores WHERE id_estufa = $1 AND id_usuario::text = $2',
            [idEstufa, usuario._id.toString()]
        );
        if (sensoresVinculados.rows[0].total > 0) {
            return { sucesso: false, codigo: "SENSORS_LINKED", msg: "Transfira ou exclua os sensores antes de excluir a estufa" };
        }
        const estufa = await Estufa.findOneAndDelete({ _id: idEstufa, usuarioId: usuario._id });
        if (estufa) {
            const queryPG = 'UPDATE sensores SET id_estufa = NULL WHERE id_estufa = $1';
            await pool.query(queryPG, [idEstufa]);

            return { sucesso: true, msg: "Estufa deletada com sucesso" };
        } else {
            return { sucesso: false, msg: "Estufa não encontrada" };
        }
    } catch (err) {
        throw err;
    }
}

async function cadastrarSensor(nomeUsuario, idEstufa, codigo_serial, nomeSensor, chave, qtd_ciclos_dados) {
    try {
        const usuario = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
        if (!usuario) return { codigo: "USER_NOT_FOUND", msg: "Usuário não encontrado" };
        const estufa = await Estufa.exists({ _id: idEstufa, usuarioId: usuario._id });
        if (!estufa) return { codigo: "GREENHOUSE_NOT_FOUND", msg: "Estufa não encontrada" };

        const queryPG = `
            INSERT INTO sensores (codigo_serial, id_usuario, id_estufa, nome_dispositivo)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (codigo_serial) 
            DO UPDATE SET id_estufa = $3, nome_dispositivo = $4
            WHERE sensores.id_usuario::text = EXCLUDED.id_usuario::text
            RETURNING *;
        `;
        const resPG = await pool.query(queryPG, [codigo_serial, usuario._id.toString(), idEstufa, nomeSensor]);
        return resPG.rows[0] || { codigo: "SERIAL_IN_USE", msg: "Código serial já pertence a outro usuário" };
    } catch (err) {
        throw err;
    }
}

async function mudarSensor(idSensor, mudansas, nomeUsuario) {
    try {
        const usuario = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
        if (!usuario) return null;
        const estufa = await Estufa.exists({ _id: mudansas.estufaId, usuarioId: usuario._id });
        if (!estufa) return null;
        const queryPG = `
            UPDATE sensores
            SET nome_dispositivo = COALESCE($1, nome_dispositivo), id_estufa = $2
            WHERE id = $3 AND id_usuario::text = $4
            RETURNING *
        `;
        const resPG = await pool.query(queryPG, [mudansas.nomeSensor || null, mudansas.estufaId, idSensor, usuario._id.toString()]);
        return resPG.rows[0];
    } catch (err) {
        throw err;
    }
}

async function deletarSensor(idSensor, nomeUsuario) {
    const usuario = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
    if (!usuario) return null;

    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const sensor = await client.query(
            'SELECT codigo_serial FROM sensores WHERE id = $1 AND id_usuario::text = $2 FOR UPDATE',
            [idSensor, usuario._id.toString()]
        );
        if (sensor.rows.length === 0) {
            await client.query("ROLLBACK");
            return null;
        }

        const serial = sensor.rows[0].codigo_serial;
        await client.query('DELETE FROM leitura_sensores WHERE codigo_serial = $1', [serial]);
        await client.query('DELETE FROM sensores WHERE id = $1 AND id_usuario::text = $2', [idSensor, usuario._id.toString()]);
        await client.query("COMMIT");

        await Promise.all([
            redisClient.del(`sensor:status:${serial}`),
            redisClient.del(`sensor_ativo:${serial}`),
            redisClient.del(`status_regar:${serial}`),
            redisClient.del(`regar:${serial}`),
            redisClient.del(`gatilho:${serial}`)
        ]).catch(err => console.warn("Falha limpando cache do sensor removido:", err.message));
        return { msg: "Sensor e histórico deletados com sucesso" };
    } catch (err) {
        await client.query("ROLLBACK").catch(() => { });
        throw err;
    } finally {
        client.release();
    }
}

async function adicionarIrigasao(id_sensor, agendamentos, nomeUsuario) {
    try {
        const usuario = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
        if (!usuario) return null;
        const queryPG = 'SELECT codigo_serial FROM sensores WHERE id = $1 AND id_usuario::text = $2';
        const resPG = await pool.query(queryPG, [id_sensor, usuario._id.toString()]);
        if (resPG.rows.length === 0) return null;

        const codigo_serial = resPG.rows[0].codigo_serial;
        await redisClient.set(`regar:${codigo_serial}`, JSON.stringify(agendamentos));

        publicarControleSensor(codigo_serial, {
            tipo: "AGENDAMENTO",
            agendamentos
        }, { retain: true });
        return { msg: "Irrigação adicionada com sucesso" };
    } catch (err) {
        throw err;
    }
}

async function configurarGatilhoIrrigacao(id_sensor, gatilho, nomeUsuario) {
    try {
        const usuario = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
        if (!usuario) return null;
        const queryPG = 'SELECT codigo_serial FROM sensores WHERE id = $1 AND id_usuario::text = $2';
        const resPG = await pool.query(queryPG, [id_sensor, usuario._id.toString()]);
        if (resPG.rows.length === 0) return null;

        const codigo_serial = resPG.rows[0].codigo_serial;
        await redisClient.set(`gatilho:${codigo_serial}`, JSON.stringify(gatilho));

        publicarControleSensor(codigo_serial, {
            tipo: "GATILHO",
            gatilho
        }, { retain: true });
        return { msg: "Regra automática salva com sucesso", gatilho };
    } catch (err) {
        throw err;
    }
}

async function ligarBomba(nomeUsuario, idSensor) {
    try {
        const usuario = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
        if (!usuario) return null;
        const queryPG = 'SELECT codigo_serial FROM sensores WHERE id = $1 AND id_usuario::text = $2';
        const resPG = await pool.query(queryPG, [idSensor, usuario._id.toString()]);
        if (resPG.rows.length === 0) return null;

        const codigo_serial = resPG.rows[0].codigo_serial;
        const agendamento = {
            sensorId: idSensor,
            horario_regar: "-1",
            duracao_regar: "-1",
            tipo_regar: "Manual"
        };
        await redisClient.set(`status_regar:${codigo_serial}`, "Ativado");
        publicarControleSensor(codigo_serial, {
            tipo: "COMANDO_MANUAL",
            comando: "LIGAR_VALVULA"
        }, { retain: false });

        return agendamento;
    } catch (err) {
        throw err;
    }
}

async function desligarIrigasao(nomeUsuario, idSensor) {
    try {
        const usuario = await Usuario.findOne({ nome: nomeUsuario }).select("_id");
        if (!usuario) return null;
        const queryPG = 'SELECT codigo_serial FROM sensores WHERE id = $1 AND id_usuario::text = $2';
        const resPG = await pool.query(queryPG, [idSensor, usuario._id.toString()]);
        if (resPG.rows.length === 0) return null;

        const codigo_serial = resPG.rows[0].codigo_serial;
        await redisClient.del(`status_regar:${codigo_serial}`);
        publicarControleSensor(codigo_serial, {
            tipo: "COMANDO_MANUAL",
            comando: "DESLIGAR_VALVULA"
        }, { retain: false });

        return { msg: "Irrigação desligada" };
    } catch (err) {
        throw err;
    }
}

function gerarNomeSalaSegura(idUsuario) {
    return 'sala_' + crypto
        .createHmac('sha256', CHAVE_SECRETA_SALA)
        .update(idUsuario.toString())
        .digest('hex')
        .substring(0, 32);
}

module.exports = {
    cadastrarUsuario,
    loginUsuario,
    gerarToken,
    dadosPainel,
    criarEstufa,
    mudarEstufa,
    deletarEstufa,
    mudarUsuario,
    cadastrarSensor,
    mudarSensor,
    deletarSensor,
    adicionarIrigasao,
    configurarGatilhoIrrigacao,
    ligarBomba,
    desligarIrigasao,
    gerarNomeSalaSegura
};