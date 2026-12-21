const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");
require("dotenv").config();

const cookie = require("cookie");
const jwt = require("jsonwebtoken");
const { createClient } = require("redis");
const { Server } = require("socket.io");

const jwtSecret = "wewciU348qdiu2q&wEk2$fH";//process.env.JWT_SECRET;
if (!jwtSecret) throw new Error("JWT_SECRET não configurado");

const runtime = process.env.APP_RUNTIME || "local";
if (runtime !== "local" && runtime !== "docker") {
    throw new Error("APP_RUNTIME deve ser 'local' ou 'docker'");
}
const tlsEnabled = process.env.TLS_ENABLED === "true";
const frontendOrigin = (process.env.FRONTEND_ORIGIN || `${tlsEnabled ? "https" : "http"}://localhost:8080`)
    .split(",")
    .map((origin) => origin.trim());

const redisUrl = process.env.REDIS_URL ||
    `redis://${runtime === "docker" ? "cache-redis" : "127.0.0.1"}:${process.env.REDIS_PORT || 6379}`;
const keyPath = process.env.TLS_KEY_PATH || path.join(__dirname, "..", "servidor-front-end", "cert", "key.pem");
const certPath = process.env.TLS_CERT_PATH || path.join(__dirname, "..", "servidor-front-end", "cert", "cert.pem");
const port = Number(process.env.PORT || 3001);

function gerarNomeSalaSegura(idUsuario) {
    return "sala_" + crypto
        .createHmac("sha256", jwtSecret)
        .update(idUsuario)
        .digest("hex")
        .substring(0, 32);
}

const server = tlsEnabled
    ? https.createServer({ key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) })
    : http.createServer();

const io = new Server(server, {
    cors: {
        origin: frontendOrigin,
        credentials: true
    }
});

io.use((socket, next) => {
    try {
        const token = cookie.parse(socket.handshake.headers.cookie || "").token;
        if (!token) return next(new Error("Autenticação necessária"));

        const decoded = jwt.verify(token, jwtSecret);
        if (typeof decoded.id !== "string" || !decoded.id) {
            return next(new Error("Identificador de usuário inválido"));
        }

        socket.id_usuario = decoded.id;
        return next();
    } catch {
        return next(new Error("Token inválido ou expirado"));
    }
});

io.on("connection", async (socket) => {
    const salaSegura = gerarNomeSalaSegura(socket.id_usuario);
    console.log(`Alguem esta logando em: ${salaSegura}`);
    await redisSubscriber.set(`sala:${socket.id_usuario}`, salaSegura);
    socket.join(salaSegura);
});

const redisSubscriber = createClient({ url: redisUrl });
redisSubscriber.on("error", (err) => console.error("[REDIS SUB]", err.message));

async function iniciar() {
    await redisSubscriber.connect();
    await redisSubscriber.subscribe("websocket:eventos", async (message) => {
        try {
            console.log(message);
            const { evento, id_usuario, payload } = JSON.parse(message);
            if (typeof evento !== "string" || typeof id_usuario !== "string" || !id_usuario) return;

            const salaSegura = await redisSubscriber.get(`sala:${id_usuario}`);
            console.log("enviando para sala segura:", salaSegura, "evento:", evento, "payload:", payload);
            io.to(salaSegura).emit(evento, payload);
        } catch (err) {
            console.error("[REDIS SUB] Evento inválido:", err.message);
        }
    });

    server.listen(port, () => console.log(`WebSocket HTTPS ouvindo na porta ${port}`));
}

async function encerrar() {
    io.close();
    if (redisSubscriber.isOpen) await redisSubscriber.quit();
}

process.once("SIGINT", () => encerrar().finally(() => process.exit(0)));
process.once("SIGTERM", () => encerrar().finally(() => process.exit(0)));

iniciar().catch((err) => {
    console.error("Falha ao iniciar o WebSocket:", err.message);
    process.exitCode = 1;
});