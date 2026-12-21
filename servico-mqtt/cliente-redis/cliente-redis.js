const { createClient } = require('redis');
const { redisUrl } = require("../config/conexoes");

const redisClient = createClient({ url: redisUrl });

redisClient.on('error', (err) => console.error('Erro no Redis Client:', err));
redisClient.on('connect', () => console.log('Conectado ao Redis com sucesso!'));

// Inicializa a conexão (O driver do Redis gerencia a fila de comandos de forma segura)
redisClient.connect();

// Exporta o cliente usando o padrão CommonJS
module.exports = redisClient;