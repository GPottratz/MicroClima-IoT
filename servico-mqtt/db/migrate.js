const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const conexoes = require('../config/conexoes');

const pool = new Pool({
    user: process.env.POSTGRES_USER,
    host: conexoes.postgres.host,
    database: process.env.POSTGRES_DB,
    password: process.env.POSTGRES_PASSWORD,
    port: conexoes.postgres.port
});

async function migrate() {
    const client = await pool.connect();

    try {
        const migration = fs.readFileSync(path.join(__dirname, 'migrations', '001_align_sensor_schema.sql'), 'utf8');
        await client.query(migration);
        console.log(' [POSTGRESQL] -> Migração 001 aplicada com sucesso.');
    } catch (err) {
        console.error(' [POSTGRESQL] -> Falha na migração:', err.message);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
}

migrate().catch(async (err) => {
    console.error(' [POSTGRESQL] -> Não foi possível conectar para migrar:', err.message);
    process.exitCode = 1;
    await pool.end();
});