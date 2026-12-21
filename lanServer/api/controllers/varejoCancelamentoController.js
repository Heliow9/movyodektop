const { createHash, randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const AuditLog = require('../models/AuditLog');
const Produto = require('../models/Produto');
const VarejoAutorizador = require('../models/VarejoAutorizador');
const { inStoreTransaction } = require('../services/varejoService');
const { pinPattern, roles, pinLookup, legacyMatches, requireApprover } = require('../services/varejoPin');

const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const publicRecord = ({ _id, nome, perfil, ativo }) => ({ id: _id, nome, perfil, ativo });

function duplicatePin(res) {
  return res.status(409).json({ mensagem: 'Este PIN já pertence a um autorizador. Escolha outro código.' });
}

async function listApprovers(req, res) {
  const users = await VarejoAutorizador.find({ restauranteId: req.restauranteId })
    .select('nome perfil ativo').sort({ nome: 1 }).lean();
  return res.json(users.map(publicRecord));
}

async function saveApprover(req, res) {
  const nome = String(req.body?.nome || '').trim();
  const perfil = req.body?.perfil;
  const pin = String(req.body?.pin || '');
  if (!nome || nome.length > 120 || !roles.includes(perfil) || !pinPattern.test(pin)) {
    return res.status(400).json({ mensagem: 'Informe o nome do autorizador, o perfil e um PIN de 6 a 8 dígitos.' });
  }
  if ((await legacyMatches(req.restauranteId, pin)).length) return duplicatePin(res);
  try {
    const result = await VarejoAutorizador.create({ restauranteId: req.restauranteId,
      usuario: randomUUID(), nome, perfil, pinHash: await bcrypt.hash(pin, 10),
      pinLookup: pinLookup(req.restauranteId, pin) });
    return res.status(201).json(publicRecord(result));
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return duplicatePin(res);
    throw error;
  }
}

async function updateApprover(req, res) {
  const pin = req.body?.pin;
  const ativo = req.body?.ativo;
  if ((pin !== undefined && (typeof pin !== 'string' || !pinPattern.test(pin))) ||
      (ativo !== undefined && typeof ativo !== 'boolean') || (pin === undefined && ativo === undefined)) {
    return res.status(400).json({ mensagem: 'Informe um PIN de 6 a 8 dígitos ou o status do usuário.' });
  }
  const changes = {};
  if (pin !== undefined) {
    if ((await legacyMatches(req.restauranteId, pin, req.params.id)).length) return duplicatePin(res);
    changes.pinHash = await bcrypt.hash(pin, 10);
    changes.pinLookup = pinLookup(req.restauranteId, pin);
  }
  if (ativo !== undefined) changes.ativo = ativo;
  try {
    const result = await VarejoAutorizador.findOneAndUpdate(
      { _id: req.params.id, restauranteId: req.restauranteId }, { $set: changes }, { new: true }
    );
    return result ? res.json(publicRecord(result)) : res.status(404).json({ mensagem: 'Autorizador não encontrado.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return duplicatePin(res);
    throw error;
  }
}

async function authorizeItemCancellation(req, res) {
  const { idLinha, produtoId, quantidadeBase } = req.body || {};
  const pin = String(req.body?.pin || '');
  if (!uuidPattern.test(String(idLinha)) || !/^[\da-f]{24}$/i.test(String(produtoId)) || !pinPattern.test(pin) ||
      !Number.isSafeInteger(quantidadeBase) || quantidadeBase <= 0 || quantidadeBase > 1000000) {
    return res.status(400).json({ mensagem: 'Confira o item e informe o PIN de cancelamento.' });
  }
  const restauranteId = req.restauranteId;
  let approver;
  try { approver = await requireApprover(restauranteId, pin); }
  catch (error) {
    if (error.code !== 'PIN_VAREJO_INVALIDO') throw error;
    return res.status(error.status).json({ mensagem: error.message, code: error.code });
  }
  const product = await Produto.findOne({ _id: produtoId, restaurante: restauranteId, unidadeVenda: { $in: ['un', 'kg'] } }).lean();
  if (!product) return res.status(404).json({ mensagem: 'Produto fora do catálogo deste varejo.' });

  const usuarioId = req.operadorVarejo?.id || restauranteId;
  const auditId = createHash('sha256').update(JSON.stringify(['varejo.cancelar-item', restauranteId, usuarioId, idLinha]))
    .digest('hex').slice(0, 24);
  const audit = await inStoreTransaction(restauranteId, async () => {
    const existing = await AuditLog.findById(auditId).lean();
    if (existing) return existing;
    return AuditLog.create({
      _id: auditId, restauranteId, usuarioId, usuarioNome: req.operadorVarejo?.nome || req.restaurante.nome,
      role: req.role, entidade: 'varejo_item_carrinho', entidadeId: idLinha, acao: 'varejo.item_cancelado',
      metodo: req.method, rota: req.originalUrl,
      detalhes: { produtoId, nome: product.nome, quantidadeBase, unidadeVenda: product.unidadeVenda,
        autorizadorId: approver.id, autorizador: approver.nome, perfilAutorizador: approver.perfil },
      criadoEm: new Date(),
    });
  });
  if (audit.detalhes?.produtoId !== produtoId || audit.detalhes?.quantidadeBase !== quantidadeBase) {
    return res.status(409).json({ mensagem: 'Esta linha já tem um cancelamento registrado com outros dados.' });
  }
  return res.json({ autorizado: true, idLinha });
}

module.exports = { listApprovers, saveApprover, updateApprover, authorizeItemCancellation };
