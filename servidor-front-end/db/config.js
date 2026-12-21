const mongoose = require("mongoose");
const { Pool } = require('pg');
const conexoes = require("../config/conexoes");
const pool = new Pool({
    user: process.env.POSTGRES_USER,
    host: conexoes.postgres.host,
    database: process.env.POSTGRES_DB,
    password: process.env.POSTGRES_PASSWORD,
    port: conexoes.postgres.port,
    max: 20, // Mantém até 20 conexões prontas na memória
    idleTimeoutMillis: 30000
});
// Substitua pela sua string de conexão (local ou MongoDB Atlas)
const MONGO_URI = conexoes.mongoUri;
// Configura os ouvintes de eventos ANTES de conectar
mongoose.connection.on('connected', () => {
    console.log('Conexão estabelecida com o MongoDB com sucesso!');
});

mongoose.connection.on('error', (err) => {
    console.error('Erro na conexão com o MongoDB:', err.message);
});

mongoose.connection.on('disconnected', () => {
    console.log('Conexão com o MongoDB foi interrompida.');
});

// Executa a conexão
mongoose.connect(MONGO_URI)
    .then(() => console.log('Inicialização do banco concluída.'))
    .catch((err) => console.error('Falha crítica ao iniciar o banco:', err.message));
module.exports = pool;