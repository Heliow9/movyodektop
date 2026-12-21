const jwt = require('jsonwebtoken');
const { createHmac } = require('node:crypto');

function terminalKey() {
  return createHmac('sha256', process.env.JWT_SECRET).update('mv-varejo-terminal').digest();
}

function terminalTokens(user) {
  const identity = { id: String(user.restauranteId), operadorVarejoId: String(user._id), role: 'varejo_terminal' };
  return {
    token: jwt.sign({ ...identity, tipo: 'access' }, terminalKey(), { expiresIn: '12h' }),
    refreshToken: jwt.sign({ ...identity, tipo: 'refresh' }, terminalKey(), { expiresIn: '7d' }),
  };
}

function verifyTerminal(token) {
  return jwt.verify(token, terminalKey());
}

module.exports = { terminalTokens, verifyTerminal };
