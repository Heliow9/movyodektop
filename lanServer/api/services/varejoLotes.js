const Lote = require('../models/VarejoLote');
const { formatOperationalDateISO } = require('../utils/operationalDateTime');

async function activeLots(store, product) {
  return Lote.find({ restauranteId: store, produtoId: product, saldo: { $gte: 1 } })
    .sort({ validade: 1, createdAt: 1 }).lean();
}

async function deductLots(store, product, current, units, kind, chosenId) {
  if (units <= 0) return [];
  const lots = await activeLots(store, product);
  const totalTracked = lots.reduce((sum, lot) => sum + Number(lot.saldo), 0);
  const untracked = Math.max(0, current - totalTracked);
  const today = formatOperationalDateISO();
  const usable = kind === 'venda' ? lots.filter((lot) => !lot.validade || lot.validade >= today) :
    chosenId ? lots.filter((lot) => lot._id === chosenId) : lots;
  const available = (chosenId ? 0 : untracked) + usable.reduce((sum, lot) => sum + Number(lot.saldo), 0);
  if (units > available) throw Object.assign(new Error(chosenId ? 'O lote selecionado não tem saldo suficiente.' :
    'O saldo disponível é insuficiente. Verifique os lotes e suas validades.'), { status: 409, code: 'ESTOQUE_INSUFICIENTE' });
  const ordered = usable.sort((a, b) => (a.validade || '9999').localeCompare(b.validade || '9999'));
  let remaining = units;
  const used = [];
  for (const lot of ordered) {
    if (!remaining) break;
    const amount = Math.min(remaining, Number(lot.saldo));
    await Lote.findByIdAndUpdate(lot._id, { $set: { saldo: Number(lot.saldo) - amount } });
    used.push({ id: lot._id, quantidadeBase: amount });
    remaining -= amount;
  }
  return used;
}

module.exports = { activeLots, deductLots };
