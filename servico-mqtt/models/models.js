const pool = require('../db/config.js');

const LeituraRepository = {
    /**
     * Registra a associação entre o Sensor e o Usuário no banco relacional
     */
    async vincularSensor(codigoSerial, idUsuario) {
        const nomeFinal = `Dispositivo ${codigoSerial}`;
        const queryTexto = `
            INSERT INTO sensores (codigo_serial, id_usuario, nome_dispositivo) 
            VALUES ($1, $2, $3)
            ON CONFLICT (codigo_serial) 
            DO UPDATE SET id_usuario = EXCLUDED.id_usuario
            RETURNING *;
        `;
        const resultado = await pool.query(queryTexto, [codigoSerial, idUsuario, nomeFinal]);
        return resultado.rows[0];
    },

    /**
     * Salva a leitura do sensor
     */
    async salvarLeitura(codigoSerial, temperatura, umidade, idSensor) {
        const queryTexto = `
            INSERT INTO leitura_sensores (codigo_serial, temperatura, umidade, id_sensor, data_criacao) 
            VALUES ($1, $2, $3, $4, NOW())
            RETURNING *;
        `;
        const valores = [codigoSerial, temperatura, umidade, idSensor];
        const resultado = await pool.query(queryTexto, valores);
        return resultado.rows[0];
    }
};

module.exports = LeituraRepository;