// servidor.js (Front-End)
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const { frontendOrigin, tlsEnabled, websocketUrl } = require("./config/conexoes");

const app = express();
const rotas = require("./rotas/rotas.js");

require("./db/config.js");

app.use(cors({ origin: frontendOrigin, credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.get("/runtime-config.js", (req, res) => {
    res.type("application/javascript").send(`window.RUNTIME_CONFIG = ${JSON.stringify({ websocketUrl })};`);
});
app.get("/socket.io/socket.io.js", (req, res) => {
    res.sendFile(path.join(__dirname, "node_modules", "socket.io", "client-dist", "socket.io.js"));
});
app.get("/chart.umd.js", (req, res) => {
    res.sendFile(path.join(__dirname, "node_modules", "chart.js", "dist", "chart.umd.js"));
});
app.get("/gerenciamento.js", (req, res) => {
    res.sendFile(path.join(__dirname, "src", "gerenciamento.js"));
});
app.use("/", rotas);

const PORTA = process.env.PORT || 8080;
const server = tlsEnabled
    ? https.createServer({
        key: fs.readFileSync(process.env.TLS_KEY_PATH || path.join(__dirname, "cert/key.pem")),
        cert: fs.readFileSync(process.env.TLS_CERT_PATH || path.join(__dirname, "cert/cert.pem"))
    }, app)
    : http.createServer(app);
server.listen(PORTA, () => console.log(`🚀 Servidor front-end HTTPS rodando na porta ${PORTA}`));

module.exports = { rotas, server };