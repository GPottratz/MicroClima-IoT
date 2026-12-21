const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const runtime = process.env.APP_RUNTIME || "local";

if (runtime !== "local" && runtime !== "docker") {
    throw new Error("APP_RUNTIME deve ser 'local' ou 'docker'");
}

const emDocker = runtime === "docker";
const postgres = {
    host: process.env.POSTGRES_HOST || (emDocker ? "relacional" : "127.0.0.1"),
    port: Number(process.env.POSTGRES_PORT || (emDocker ? 5432 : 5556))
};
const redisUrl = process.env.REDIS_URL || `redis://${emDocker ? "cache-redis" : "127.0.0.1"}:${process.env.REDIS_PORT || 6379}`;
const mqttUrl = process.env.MQTT_URL || `mqtts://${emDocker ? "broker-mqtt" : "localhost"}:${process.env.MQTT_PORT || 8885}`;

module.exports = { postgres, redisUrl, mqttUrl };