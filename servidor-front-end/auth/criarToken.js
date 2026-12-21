const jwt = require("jsonwebtoken");
require("dotenv").config();
async function criarToken(usuario, contato, id) {
    try {
        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET não configurado");
        }
        const token = jwt.sign({ id: id.toString(), usuario, contato }, process.env.JWT_SECRET, { expiresIn: "1h" });
        return token;
    } catch (err) {
        console.log("erro ao criar token", err);
        throw err;
    }
}
module.exports = criarToken;