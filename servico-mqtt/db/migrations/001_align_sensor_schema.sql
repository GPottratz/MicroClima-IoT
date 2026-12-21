BEGIN;

CREATE TABLE IF NOT EXISTS sensores (
    id SERIAL PRIMARY KEY,
    codigo_serial VARCHAR(100) UNIQUE NOT NULL,
    id_usuario TEXT NOT NULL,
    id_estufa TEXT,
    nome_dispositivo VARCHAR(100),
    criado_em TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE sensores
    ADD COLUMN IF NOT EXISTS id_estufa TEXT;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM sensores
        WHERE id_usuario::TEXT !~ '^[0-9a-fA-F]{24}$'
    ) THEN
        RAISE EXCEPTION 'sensores contém id_usuario que não é um ObjectId Mongo de 24 caracteres; mapeie os usuários antes de migrar';
    END IF;
END $$;

ALTER TABLE sensores
    ALTER COLUMN id_usuario TYPE TEXT USING id_usuario::TEXT;

ALTER TABLE sensores
    ALTER COLUMN id_estufa TYPE TEXT USING id_estufa::TEXT;

CREATE TABLE IF NOT EXISTS leitura_sensores (
    id SERIAL PRIMARY KEY,
    codigo_serial VARCHAR(100) NOT NULL,
    id_sensor INTEGER REFERENCES sensores(id) ON DELETE CASCADE,
    temperatura NUMERIC(5, 2) NOT NULL,
    umidade NUMERIC(5, 2) NOT NULL,
    data_criacao TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE leitura_sensores
    ADD COLUMN IF NOT EXISTS data_criacao TIMESTAMP WITH TIME ZONE;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'leitura_sensores'
          AND column_name = 'data'
    ) THEN
        EXECUTE 'UPDATE leitura_sensores SET data_criacao = COALESCE(data_criacao, data, CURRENT_TIMESTAMP) WHERE data_criacao IS NULL';
    ELSE
        UPDATE leitura_sensores
        SET data_criacao = CURRENT_TIMESTAMP
        WHERE data_criacao IS NULL;
    END IF;
END $$;

ALTER TABLE leitura_sensores
    ALTER COLUMN data_criacao SET DEFAULT CURRENT_TIMESTAMP,
    ALTER COLUMN data_criacao SET NOT NULL;

CREATE INDEX IF NOT EXISTS sensores_id_usuario_idx ON sensores (id_usuario);
CREATE INDEX IF NOT EXISTS leitura_sensores_serial_data_idx ON leitura_sensores (codigo_serial, data_criacao DESC);

COMMIT;