const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const runtime = process.env.APP_RUNTIME || "local";

if (runtime !== "local" && runtime !== "docker") {
    throw new Error("APP_RUNTIME deve ser 'local' ou 'docker'");
}

const emDocker = runtime === "docker";
const tlsEnabled = process.env.TLS_ENABLED === "true";
const frontendOrigin = (process.env.FRONTEND_ORIGIN || `${tlsEnabled ? "https" : "http"}://localhost:8080`)
    .split(",")
    .map((origin) => origin.trim());
const cookieSecure = process.env.COOKIE_SECURE === undefined
    ? runtime !== "local"
    : process.env.COOKIE_SECURE === "true";
const postgres = {
    host: process.env.POSTGRES_HOST || (emDocker ? "relacional" : "127.0.0.1"),
    port: Number(process.env.POSTGRES_PORT || 5556)
};
const redisUrl = process.env.REDIS_URL || `redis://${emDocker ? "cache-redis" : "127.0.0.1"}:${process.env.REDIS_PORT || 6379}`;
const mqttUrl = process.env.MQTT_URL || `mqtts://${emDocker ? "broker-mqtt" : "127.0.0.1"}:${process.env.MQTT_PORT || 8885}`;
const websocketUrl = process.env.WEBSOCKET_PUBLIC_URL ||
    `${tlsEnabled ? "https" : "http"}://localhost:${process.env.WEBSOCKET_PORT || 3001}`;

const mongoUser = encodeURIComponent(process.env.MONGO_MONGO_USER || "");
const mongoPassword = encodeURIComponent(process.env.MONGO_MONGO_PASSWORD || "");
const mongoHost = process.env.MONGO_HOST || (emDocker ? "localhost" : "127.0.0.1");
const mongoPort = process.env.MONGO_PORT || 27017;
const mongoUri = process.env.MONGO_URI ||
    `mongodb://${mongoUser}:${mongoPassword}@${mongoHost}:${mongoPort}/saas_estufas?authSource=admin`;

module.exports = { postgres, redisUrl, mqttUrl, mongoUri, frontendOrigin, cookieSecure, tlsEnabled, websocketUrl };