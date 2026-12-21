// rotas.js
const express = require("express");
const rotas = express.Router();
const path = require("path");
const crypto = require("crypto");
const { cookieSecure } = require("../config/conexoes");
const verificadorToken = require("../auth/verificador_token");
const controlador = require("../controlador/controlador");
const { Usuario, Estufa } = require("../models/models");
const redisClient = require("../controlador/cliente-redis");
const pool = require("../db/config");

// Rota Bluetooth de teste
rotas.get("/b", async (req, res) => {
    res.sendFile(path.join(__dirname, "../src/testeb.html"));
});

// Arquivos estáticos de Login e Cadastro
rotas.get("/login.css", async (req, res) => {
    res.sendFile(path.join(__dirname, "../src/login.css"));
});
rotas.get("/login.js", async (req, res) => {
    res.sendFile(path.join(__dirname, "../src/login.js"));
});
rotas.get("/cadastro", async (req, res) => {
    res.sendFile(path.join(__dirname, "../src/cadastro.html"));
});
rotas.get("/cadastro.css", async (req, res) => {
    res.sendFile(path.join(__dirname, "../src/cadastro.css"));
});
rotas.get("/cadastro.js", async (req, res) => {
    res.sendFile(path.join(__dirname, "../src/cadastro.js"));
});
rotas.get("/login", async (req, res) => {
    res.sendFile(path.join(__dirname, "../src/login.html"));
});

// PÁGINA PRINCIPAL
rotas.get("/", verificadorToken, async (req, res) => {
    res.sendFile(path.join(__dirname, "../src/index.html"));
});

// LOGIN
rotas.post("/login", async (req, res) => {
    try {
        const body = req.body || {};
        const usuario = typeof body.usuario === "string" ? body.usuario.trim() : "";
        const senha = body.senha;
        if (!usuario || typeof senha !== "string" || !senha) {
            return res.status(400).json({ msg: "Usuário e senha são obrigatórios", auth: false, cod: 0 });
        }
        const Login = await controlador.loginUsuario(usuario, senha);

        if (Login && Login.cod) {
            const NovoToken = await controlador.gerarToken(usuario, Login.contato, Login.id);
            if (usuario && senha && NovoToken) {
                res.cookie('token', NovoToken, {
                    httpOnly: true,
                    secure: cookieSecure,
                    sameSite: 'strict',
                    maxAge: 3600000
                });
                return res.status(200).json({ msg: "Logado com sucesso", auth: true, cod: 1 });
            }
        }
        res.clearCookie("token", { httpOnly: true, secure: cookieSecure, sameSite: "strict", path: "/" });
        return res.status(401).json({ msg: "Credenciais inválidas", auth: false, cod: 0 });
    } catch (err) {
        return res.status(500).json({ msg: "Não foi possível concluir o login", auth: false, cod: 0 });
    }
});

// CADASTRO DE USUÁRIO
rotas.post("/cadastro", async (req, res) => {
    try {
        const { usuario, senha, contato, endereco } = req.body || {};
        if ([usuario, senha, contato, endereco].some((valor) => typeof valor !== "string" || !valor.trim())) {
            return res.status(400).json({ cod: 0, msg: "Preencha todos os campos obrigatórios" });
        }
        const ip = req.ip;
        const cadastroCliente = await controlador.cadastrarUsuario(usuario.trim(), senha, contato.trim(), endereco.trim(), ip);
        if (cadastroCliente.cod === 1) {
            return res.status(201).json({ cod: 1, msg: "Cadastrado com sucesso" });
        }
        if (cadastroCliente.cod === 2) {
            return res.status(409).json({ cod: 2, msg: "Usuário já existente" });
        }
        return res.status(500).json({ cod: 0, msg: "Erro ao cadastrar" });
    } catch (err) {
        res.status(500).json({ cod: 0, msg: "Erro ao cadastrar" });
    }
});

// LISTAR USUÁRIOS
rotas.get("/usuarios", verificadorToken, async (req, res) => {
    try {
        const usuario = await Usuario.findById(req.usuarioLogado.id).select("-hash -ip");
        if (!usuario) return res.status(404).json({ msg: "Usuário não encontrado" });
        return res.status(200).json([usuario]);
    } catch (err) {
        res.status(500).json({ msg: "Não foi possível carregar o usuário" });
    }
});

// DADOS DO PAINEL (HISTÓRICO + LEITURAS POSTGRESQL)
rotas.post("/dados", verificadorToken, async (req, res) => {
    try {
        const nome = req.usuarioLogado.usuario;
        const dados = await controlador.dadosPainel(nome);
        return res.status(200).json(dados);
    } catch (err) {
        console.warn("Erro ao obter dados do painel:", err);
        if (err.message === "Usuário não encontrado") {
            return res.status(401).json({ msg: "Sessão inválida. Entre novamente." });
        }
        res.status(500).json({ msg: "Erro ao obter dados do painel" });
    }
});

rotas.get("/api/sensores/:id/leituras", verificadorToken, async (req, res) => {
    const sensorId = Number(req.params.id);
    const horas = Number(req.query.horas || 24);
    if (!Number.isSafeInteger(sensorId) || sensorId <= 0 || ![24, 168, 720].includes(horas)) {
        return res.status(400).json({ msg: "Sensor ou período inválido" });
    }

    try {
        const leituras = await pool.query(`
            SELECT l.id, l.codigo_serial, l.id_sensor, l.temperatura, l.umidade, l.data_criacao AS data
            FROM leitura_sensores l
            JOIN sensores s ON s.codigo_serial = l.codigo_serial
            WHERE s.id = $1
              AND s.id_usuario::text = $2
              AND l.data_criacao >= NOW() - ($3 * INTERVAL '1 hour')
            ORDER BY l.data_criacao ASC
            LIMIT 1000
        `, [sensorId, req.usuarioLogado.id, horas]);
        return res.status(200).json(leituras.rows);
    } catch (err) {
        console.error("Erro ao carregar histórico do sensor:", err.message);
        return res.status(500).json({ msg: "Não foi possível carregar o histórico" });
    }
});

// MUDAR USUÁRIO
rotas.post("/usuario", verificadorToken, async (req, res) => {
    try {
        const nomeUsuario = req.usuarioLogado.usuario;
        const { nome, contato, endereco } = req.body;
        const mudansas = { nome, contato, endereco };
        Object.keys(mudansas).forEach(key => mudansas[key] === undefined && delete mudansas[key]);

        const mudansa = await controlador.mudarUsuario(nomeUsuario, mudansas);
        if (!mudansa) return res.status(404).json({ msg: "Usuário não encontrado" });
        if (nome || contato) {
            const NovoToken = await controlador.gerarToken(mudansa.nome, mudansa.contato, req.usuarioLogado.id);
            res.cookie('token', NovoToken, {
                httpOnly: true,
                secure: cookieSecure,
                sameSite: 'strict',
                maxAge: 3600000
            });
            req.usuarioLogado.usuario = mudansa.nome;
            req.usuarioLogado.contato = mudansa.contato;
        }
        return res.status(200).json(mudansa);
    } catch (err) {
        res.status(500).json({ msg: "Não foi possível alterar as informações" });
    }
});

// ESTUFAS (GERENCIAMENTO)
rotas.post("/criar/estufa", verificadorToken, async (req, res) => {
    try {
        const nomeUsuario = req.usuarioLogado.usuario;
        const { nomeEstufa, plantasao, localizasao } = req.body;
        const usuarioBD = await Usuario.findOne({ nome: nomeUsuario });
        if (!usuarioBD) return res.status(404).json({ msg: "Usuário não encontrado" });

        const estufa = await controlador.criarEstufa(usuarioBD._id, nomeEstufa, plantasao, localizasao);
        if (estufa) return res.status(201).json(estufa);
        return res.status(400).json({ msg: "Dados da estufa incompletos" });
    } catch (err) {
        return res.status(500).json({ msg: "Não foi possível criar estufa" });
    }
});

rotas.post("/estufas", verificadorToken, async (req, res) => {
    try {
        const estufas = await Estufa.find({ usuarioId: req.usuarioLogado.id });
        return res.status(200).json(estufas);
    } catch (err) {
        return res.status(500).json({ msg: "Não foi possível listar as estufas" });
    }
});

rotas.post("/mudar/estufa/:id", verificadorToken, async (req, res) => {
    try {
        const idEstufa = req.params.id;
        const nomeUsuario = req.usuarioLogado.usuario;
        const { nome, localizasao, plantasao } = req.body;
        const mudansas = { nome, localizasao, plantasao };
        Object.keys(mudansas).forEach(key => mudansas[key] === undefined && delete mudansas[key]);

        const mudansa = await controlador.mudarEstufa(nomeUsuario, idEstufa, mudansas);
        if (!mudansa) return res.status(404).json({ msg: "Estufa não encontrada" });
        return res.status(200).json(mudansa);
    } catch (err) {
        return res.status(500).json({ msg: "Erro ao atualizar estufa" });
    }
});

rotas.delete("/deletar/estufa/:id", verificadorToken, async (req, res) => {
    try {
        const nomeUsuario = req.usuarioLogado.usuario;
        const idEstufa = req.params.id;
        const deletar = await controlador.deletarEstufa(nomeUsuario, idEstufa);
        if (!deletar?.sucesso) {
            const status = deletar?.codigo === "SENSORS_LINKED" ? 409 : deletar?.msg === "Estufa não encontrada" ? 404 : 500;
            return res.status(status).json({ msg: deletar?.msg || "Não foi possível excluir a estufa" });
        }
        return res.status(200).json(deletar.msg);
    } catch (err) {
        return res.status(500).json({ msg: "Não foi possível deletar a estufa" });
    }
});

// Cadastro físico exige configuração de rede por Bluetooth e claim de vínculo.
rotas.post("/criar/sensor/:idEstufa", verificadorToken, async (req, res) => {
    return res.status(410).json({ msg: "Use o fluxo Vincular sensor por Bluetooth para provisionar o dispositivo" });
});

rotas.post("/mudar/sensor/:id", verificadorToken, async (req, res) => {
    try {
        const idSensor = req.params.id;
        const nomeUsuario = req.usuarioLogado.usuario;
        const { nomeSensor, estufaId } = req.body || {};
        if (typeof estufaId !== "string" || (nomeSensor !== undefined && typeof nomeSensor !== "string")) {
            return res.status(400).json({ msg: "Nome ou estufa do sensor inválidos" });
        }
        const mudansas = { nomeSensor, estufaId };
        Object.keys(mudansas).forEach(key => mudansas[key] === undefined && delete mudansas[key]);

        const mudansa = await controlador.mudarSensor(idSensor, mudansas, nomeUsuario);
        if (!mudansa) return res.status(404).json({ msg: "Sensor não encontrado" });
        return res.status(200).json(mudansa);
    } catch (err) {
        return res.status(500).json({ msg: "Não foi possível mudar o sensor" });
    }
});

rotas.delete("/deletar/sensor/:id", verificadorToken, async (req, res) => {
    try {
        const nomeUsuario = req.usuarioLogado.usuario;
        const idSensor = req.params.id;
        const deletar = await controlador.deletarSensor(idSensor, nomeUsuario);
        if (!deletar) return res.status(404).json({ msg: "Sensor não encontrado" });
        return res.status(200).json(deletar);
    } catch (err) {
        return res.status(500).json({ msg: "Não foi possível deletar o sensor" });
    }
});

// GERAÇÃO DA CHAVE DE VÍNCULO (WEB)
rotas.post("/api/dispositivos/gerar-chave-vinculo", verificadorToken, async (req, res) => {
    try {
        const nomeUsuario = req.usuarioLogado.usuario;
        const usuarioBD = await Usuario.findOne({ nome: nomeUsuario });

        if (!usuarioBD) return res.status(404).json({ msg: "Usuário não encontrado" });

        const { estufaId, nomeSensor } = req.body || {};
        if (typeof estufaId !== "string" || !estufaId.trim()) {
            return res.status(400).json({ msg: "Selecione uma estufa para vincular o dispositivo" });
        }
        if (nomeSensor !== undefined && typeof nomeSensor !== "string") {
            return res.status(400).json({ msg: "Nome do dispositivo inválido" });
        }

        const estufaDoUsuario = await Estufa.exists({ _id: estufaId, usuarioId: usuarioBD._id });
        if (!estufaDoUsuario) return res.status(404).json({ msg: "Estufa não encontrada" });

        const chaveSecundaria = "CLAIM-" + crypto.randomBytes(12).toString("hex").toUpperCase();

        const dadosVinculo = {
            id_usuario: usuarioBD._id.toString(),
            id_estufa: estufaId,
            nome_dispositivo: nomeSensor && nomeSensor.trim() !== "" ? nomeSensor.trim() : null
        };

        await redisClient.set(`claim_key:${chaveSecundaria}`, JSON.stringify(dadosVinculo), { EX: 3000 });

        return res.status(200).json({ chave: chaveSecundaria });
    } catch (err) {
        console.error("Erro ao gerar chave de vínculo:", err);
        return res.status(500).json({ msg: "Erro ao gerar chave de vínculo" });
    }
});

// AÇÕES DE IRRIGAÇÃO
rotas.post("/sensor/irigasao/:id_sensor", verificadorToken, async (req, res) => {
    try {
        const id_sensor = req.params.id_sensor;
        const agendamentos = req.body?.agendamentos;
        if (!Array.isArray(agendamentos)) {
            return res.status(400).json({ msg: "A lista de agendamentos é inválida" });
        }
        const configurar = await controlador.adicionarIrigasao(id_sensor, agendamentos, req.usuarioLogado.usuario);
        if (!configurar) return res.status(404).json({ msg: "Sensor não encontrado" });
        return res.status(200).json(configurar);
    } catch (err) {
        return res.status(500).json({ msg: "Não foi possível configurar a irrigação" });
    }
});

rotas.post("/sensor/irigasao/gatilho/:id_sensor", verificadorToken, async (req, res) => {
    try {
        const id_sensor = req.params.id_sensor;
        const { tipo, valor, duracao_minutos, duracao, ativo } = req.body || {};
        const duracaoFinal = Number(duracao_minutos ?? duracao);
        const valorNum = Number(valor);

        if (!["temperatura", "umidade"].includes(tipo) || !Number.isFinite(valorNum)) {
            return res.status(400).json({ msg: "Parâmetro ou valor do gatilho inválido" });
        }
        if (tipo === "umidade" && (valorNum < 0 || valorNum > 100)) {
            return res.status(400).json({ msg: "Umidade deve estar entre 0 e 100" });
        }
        if (!Number.isFinite(duracaoFinal) || duracaoFinal < 1 || duracaoFinal > 240) {
            return res.status(400).json({ msg: "Duração inválida" });
        }

        const gatilho = {
            tipo,
            valor: valorNum,
            duracao_minutos: duracaoFinal,
            ativo: ativo !== false
        };
        const resultado = await controlador.configurarGatilhoIrrigacao(id_sensor, gatilho, req.usuarioLogado.usuario);
        if (!resultado) return res.status(404).json({ msg: "Sensor não encontrado" });
        return res.status(200).json(resultado);
    } catch (err) {
        return res.status(500).json({ msg: "Não foi possível salvar a regra automática" });
    }
});

rotas.post("/iniciar/irigasao", verificadorToken, async (req, res) => {
    try {
        const nomeUsuario = req.usuarioLogado.usuario;
        const idSensor = req.body?.sensorId;
        if (!idSensor) return res.status(400).json({ msg: "Sensor obrigatório" });
        const irigar = await controlador.ligarBomba(nomeUsuario, idSensor);
        if (!irigar) return res.status(404).json({ msg: "Sensor não encontrado" });
        return res.status(200).json(irigar);
    } catch (err) {
        return res.status(500).json({ msg: "Não é possível iniciar a irrigação" });
    }
});

rotas.post("/desligar/irigasao", verificadorToken, async (req, res) => {
    try {
        const nomeUsuario = req.usuarioLogado.usuario;
        const idSensor = req.body?.sensorId;
        if (!idSensor) return res.status(400).json({ msg: "Sensor obrigatório" });
        const desligar = await controlador.desligarIrigasao(nomeUsuario, idSensor);
        if (!desligar) return res.status(404).json({ msg: "Sensor não encontrado" });
        return res.status(200).json(desligar);
    } catch (err) {
        return res.status(500).json({ msg: "Não é possível desligar a irrigação" });
    }
});

rotas.get("/deslogar", async (req, res) => {
    res.clearCookie("token", { httpOnly: true, secure: cookieSecure, sameSite: "strict", path: "/" });
    return res.redirect(302, "/login");
});

// RESET DE STATUS DOS SENSORES NO STARTUP
async function resetarStatusSensoresParaInativo() {
    try {
        const queryPG = 'SELECT codigo_serial FROM sensores';
        const resPG = await pool.query(queryPG);

        for (const sensor of resPG.rows) {
            await redisClient.set(`sensor:status:${sensor.codigo_serial}`, "OFFLINE");
        }
        console.log(`🔄 Servidor iniciado: ${resPG.rows.length} sensores ajustados como OFFLINE no Redis.`);
    } catch (error) {
        console.error('Erro ao resetar status dos sensores:', error);
    }
}

resetarStatusSensoresParaInativo();

module.exports = rotas;