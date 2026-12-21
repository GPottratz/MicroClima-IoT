const { Pool } = require('pg');
const conexoes = require("../config/conexoes");

const pool = new Pool({
    user: process.env.POSTGRES_USER,
    host: conexoes.postgres.host,
    database: process.env.POSTGRES_DB,
    password: process.env.POSTGRES_PASSWORD,
    port: conexoes.postgres.port,
    max: 20,
    idleTimeoutMillis: 30000
});
pool.on('connect', () => {
    console.log(' ⚡ [POSTGRES] Conectado ao banco de dados PostgreSQL!');
});

pool.on('error', (err) => {
    console.error(' ❌ [POSTGRES] Erro de conexão com o PostgreSQL:', err.message);
});

module.exports = pool;