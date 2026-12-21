const { createHmac } = require('node:crypto');
const bcrypt = require('bcryptjs');
const VarejoAutorizador = require('../models/VarejoAutorizador');

const pinPattern = /^\d{6,8}$/;
const roles = ['master', 'supervisor'];
const pinLookup = (store, pin) => createHmac('sha256', process.env.JWT_SECRET)
  .update(JSON.stringify(['varejo-pin-v1', store, pin])).digest('hex');

async function legacyMatches(restauranteId, pin, ignoreId) {
  const rows = await VarejoAutorizador.find({ restauranteId, pinLookup: null }).lean();
  const found = [];
  for (const row of rows) {
    if (row._id !== ignoreId && await bcrypt.compare(pin, row.pinHash)) found.push(row);
  }
  return found;
}

async function requireApprover(restauranteId, pin) {
  if (typeof pin === 'string' && pinPattern.test(pin)) {
    const indexed = await VarejoAutorizador.findOne({ restauranteId, pinLookup: pinLookup(restauranteId, pin) }).lean();
    const matches = indexed ? (await bcrypt.compare(pin, indexed.pinHash) ? [indexed] : []) :
      await legacyMatches(restauranteId, pin);
    if (matches.length === 1 && matches[0].ativo && roles.includes(matches[0].perfil)) {
      const { _id: id, nome, perfil } = matches[0];
      return { id, nome, perfil };
    }
  }
  throw Object.assign(new Error('Informe um PIN ativo de Master ou supervisor.'), { status: 403, code: 'PIN_VAREJO_INVALIDO' });
}

module.exports = { pinPattern, roles, pinLookup, legacyMatches, requireApprover };
