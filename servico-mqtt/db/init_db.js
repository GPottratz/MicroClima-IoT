// db/init-db.js
const pool = require("./config.js");

const SQL_CRIAR_TABELAS = `
  CREATE TABLE IF NOT EXISTS sensores (
    id SERIAL PRIMARY KEY,
    codigo_serial VARCHAR(120) NOT NULL UNIQUE,
    id_usuario TEXT NOT NULL,
    id_estufa TEXT,
    nome_dispositivo VARCHAR(160),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_sensores_id_usuario
    ON sensores (id_usuario);

  CREATE INDEX IF NOT EXISTS idx_sensores_id_estufa
    ON sensores (id_estufa);

  CREATE TABLE IF NOT EXISTS leitura_sensores (
    id SERIAL PRIMARY KEY,
    codigo_serial VARCHAR(120) NOT NULL,
    id_sensor INTEGER REFERENCES sensores(id) ON DELETE SET NULL,
    temperatura DOUBLE PRECISION,
    umidade DOUBLE PRECISION,
    data_criacao TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_leitura_sensores_serial_data
    ON leitura_sensores (codigo_serial, data_criacao DESC);
`;

async function listarTabelasPublic(client) {
  const res = await client.query(
    `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `
  );
  return res.rows.map((r) => r.table_name);
}

async function inicializarBanco({ forcarGarantia = false } = {}) {
  const client = await pool.connect();
  try {
    const tabelasExistentes = await listarTabelasPublic(client);

    if (tabelasExistentes.length > 0 && !forcarGarantia) {
      console.log(
        `[DB] Tabelas já detectadas no schema public (${tabelasExistentes.join(", ")}). Nenhuma criação inicial executada.`
      );
      return { criado: false, tabelas: tabelasExistentes };
    }

    await client.query("BEGIN");
    await client.query(SQL_CRIAR_TABELAS);
    await client.query("COMMIT");

    const tabelasFinais = await listarTabelasPublic(client);
    console.log(
      `[DB] Estrutura verificada/criada com sucesso (${tabelasFinais.join(", ")}).`
    );
    return { criado: true, tabelas: tabelasFinais };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => { });
    console.error("[DB] Falha ao inicializar tabelas:", err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  const forcarGarantia = process.argv.includes("--ensure");
  inicializarBanco({ forcarGarantia })
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}

module.exports = { inicializarBanco };