const { createHash } = require('node:crypto');
const Caixa = require('../models/CaixaSessao');
const Movimento = require('../models/CaixaMovimento');
const Cadastro = require('../models/VarejoCaixa');
const AuditLog = require('../models/AuditLog');
const Restaurante = require('../models/Restaurante');
const { requireApprover } = require('./varejoPin');
const { montarCaixaComTotais } = require('./caixaService');
const { formatOperationalDateISO, DEFAULT_TIME_ZONE } = require('../utils/operationalDateTime');

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const deskDto = (record) => record && ({ id: record._id, numero: record.numero, nome: `Caixa ${record.numero}` });
const openFor = (store, desk) => Caixa.findOne({ restauranteId: store, varejoCaixaId: desk, status: 'aberto' });

async function findDesk(store, device) {
  if (!uuid.test(String(device))) throw fail(400, 'O terminal precisa de uma identificação válida.');
  return Cadastro.findOne({ restauranteId: store, dispositivoHash: hash(device.toLowerCase()) }).lean();
}

function checkOperator(session, actor) {
  if (session.operadorId !== actor.id) {
    throw fail(409, `Turno aberto por ${session.operadorNome}. Entre com esse operador ou peça ao Master para fechar o turno.`, 'CAIXA_OUTRO_OPERADOR');
  }
}

async function saleSession(store, desk, sessionId, actor) {
  if (!desk) throw fail(409, 'Vincule este terminal a um caixa.', 'CAIXA_NAO_VINCULADO');
  const session = await openFor(store, desk._id).lean();
  if (!session || session._id !== sessionId) {
    throw fail(409, 'A sessão deste caixa mudou. Confira a abertura antes de finalizar.', 'CAIXA_FECHADO');
  }
  checkOperator(session, actor);
  return session;
}

async function registerDesk(store, device, inheritLegacy) {
  const current = await findDesk(store, device);
  if (current) return deskDto(current);
  const previous = await Cadastro.findOne({ restauranteId: store }).sort({ numero: -1 }).lean();
  const legacy = previous ? [] : await Caixa.find({ restauranteId: store, varejoCaixaId: null, status: 'aberto' }).limit(2);
  if (legacy.length > 1 || (legacy.length === 1 && inheritLegacy !== true)) {
    throw fail(409, legacy.length > 1 ? 'Há mais de um turno antigo aberto. Encerre os turnos na versão anterior.' :
      'Há um turno antigo aberto. Confirme a transferência desse turno para o Caixa 1.', 'CAIXA_LEGADO_ABERTO');
  }
  const created = await Cadastro.create({
    restauranteId: store, dispositivoHash: hash(device.toLowerCase()), numero: Number(previous?.numero || 0) + 1,
  });
  if (legacy.length) {
    // A sessão histórica conserva o ID e os lançamentos já associados.
    legacy[0].varejoCaixaId = created._id;
    await legacy[0].save();
  }
  return deskDto(created);
}

async function replaceDesk(store, device, deskId, actor) {
  const current = await findDesk(store, device);
  if (current?._id === deskId) return deskDto(current);
  if (current) throw fail(409, 'Este computador já está vinculado a outro caixa.');
  const target = await Cadastro.findOne({ restauranteId: store, _id: deskId });
  if (!target) throw fail(404, 'Caixa não encontrado.');
  if (await openFor(store, deskId).lean()) throw fail(409, 'Feche o turno antes de substituir o computador.');
  await Cadastro.findByIdAndUpdate(deskId, { $set: { dispositivoHash: hash(device.toLowerCase()) } });
  await AuditLog.create({ restauranteId: store, usuarioId: actor.id, usuarioNome: actor.nome, acao: 'varejo.caixa.substituido',
    entidade: 'caixa', entidadeId: deskId, detalhes: { numero: target.numero }, criadoEm: new Date() });
  return deskDto(target);
}

async function cashPolicy(store, input) {
  const limit = input.limiteSangriaCentavos;
  if (limit !== null) checkAmount(limit, 0);
  await Restaurante.findByIdAndUpdate(store, { $set: { limiteSangriaVarejoCentavos: limit } });
  return { limiteSangriaCentavos: limit };
}

async function cashStatus(store, device, actor) {
  const desk = await findDesk(store, device);
  const session = desk ? await openFor(store, desk._id).lean() : null;
  const legacy = !desk && actor.master && await openFor(store, null).lean();
  const settings = await Restaurante.findById(store).select('limiteSangriaVarejoCentavos').lean();
  return {
    terminal: deskDto(desk), aberto: Boolean(session), operador: actor.nome,
    mesmoOperador: session?.operadorId === actor.id,
    turno: session && { id: session._id, operador: session.operadorNome, abertura: session.abertoEm },
    turnoAnteriorAberto: Boolean(legacy), horaServidor: new Date().toISOString(), fuso: DEFAULT_TIME_ZONE,
    limiteSangriaCentavos: settings?.limiteSangriaVarejoCentavos ?? null,
  };
}

async function cashHistory(store, device, actor) {
  const desk = await findDesk(store, device);
  if (!desk) return [];
  const sessions = await Caixa.find({
    restauranteId: store, varejoCaixaId: desk._id, ...(actor.master ? {} : { operadorId: actor.id }),
  }).sort({ abertoEm: -1 }).limit(12).lean();
  if (!sessions.length) return [];
  const movements = await Movimento.find({
    restauranteId: store, caixaSessaoId: { $in: sessions.map((session) => session._id) },
    tipo: { $in: ['sangria', 'suprimento'] },
  }).sort({ data: -1 }).limit(50).lean();
  const operators = new Map(sessions.map((session) => [session._id, session.operadorNome]));
  return movements.map((movement) => ({
    id: movement._id, tipo: movement.tipo, valor: movement.valor, motivo: movement.descricao,
    data: movement.data, operador: operators.get(movement.caixaSessaoId),
  }));
}

async function cashOverview(store) {
  const desks = await Cadastro.find({ restauranteId: store }).sort({ numero: 1 }).lean();
  const open = desks.length ? await Caixa.find({
    restauranteId: store, varejoCaixaId: { $in: desks.map((desk) => desk._id) }, status: 'aberto',
  }).lean() : [];
  const sessions = new Map(open.map((session) => [session.varejoCaixaId, session]));
  return desks.map((desk) => {
    const session = sessions.get(desk._id);
    return { ...deskDto(desk), aberto: Boolean(session), operador: session?.operadorNome, abertura: session?.abertoEm };
  });
}

function checkAmount(value, minimum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > 99999999999) {
    throw fail(400, 'Informe um valor válido.');
  }
}

async function operateCash(store, device, actor, action, input) {
  const { idOperacao, turnoId, valorCentavos, tipo } = input;
  const motivo = typeof input.motivo === 'string' ? input.motivo.trim() : '';
  const noteLimit = 180;
  if (!uuid.test(String(idOperacao)) || motivo.length > noteLimit ||
      (action === 'movimento' && (!['sangria', 'suprimento'].includes(tipo) || !motivo))) {
    throw fail(400, 'Confira o tipo e informe o motivo do lançamento (até 180 caracteres).');
  }
  checkAmount(valorCentavos, action === 'movimento' ? 1 : 0);
  const desk = await findDesk(store, device);
  if (!desk) throw fail(409, 'Vincule este terminal a um caixa.', 'CAIXA_NAO_VINCULADO');
  const auditId = hash(['varejo.caixa', store, idOperacao]).slice(0, 24);
  const signature = hash([desk._id, actor.id, action, turnoId, valorCentavos, tipo, motivo]);
  const existing = await AuditLog.findById(auditId).lean();
  if (existing) {
    if (existing.detalhes?.assinatura !== signature) throw fail(409, 'Esse código já foi usado em outra operação.');
    return existing.detalhes.resultado;
  }

  let session = await openFor(store, desk._id);
  const date = new Date();
  const valor = valorCentavos / 100;
  let result;
  let approver;
  if (action === 'abrir') {
    if (session) throw fail(409, 'Este caixa já tem um turno aberto.');
    session = await Caixa.create({
      restauranteId: store, varejoCaixaId: desk._id, operadorId: actor.id, operadorNome: actor.nome,
      saldoInicial: valor, totalEsperadoDinheiro: valor, dataOperacional: formatOperationalDateISO(date),
      abertoEm: date, observacaoAbertura: motivo,
    });
    result = { turnoId: session._id, abertura: date };
  } else {
    if (!session || session._id !== turnoId) throw fail(409, 'O turno deste caixa mudou. Confira o caixa e tente de novo.');
    if (!(actor.master && action === 'fechar')) checkOperator(session, actor);
    const totals = await montarCaixaComTotais(session, { reconciliar: false });
    if (action === 'movimento') {
      const saldo = Math.round(totals.totalEsperadoDinheiro * 100);
      if (tipo === 'sangria' && valorCentavos > saldo) throw fail(409, 'A sangria supera o dinheiro disponível neste caixa.');
      if (tipo === 'sangria') {
        const config = await Restaurante.findById(store).select('limiteSangriaVarejoCentavos').lean();
        const limit = config?.limiteSangriaVarejoCentavos;
        if (limit != null && valorCentavos > limit) approver = await requireApprover(store, input.pin);
      }
      const movement = await Movimento.create({
        restauranteId: store, caixaSessaoId: session._id, operadorId: actor.id, tipo, valor,
        formaPagamento: 'dinheiro', origem: 'varejo', descricao: motivo, data: date,
      });
      const updated = await montarCaixaComTotais(session, { reconciliar: false });
      await Caixa.findByIdAndUpdate(session._id, { $set: {
        totalSangrias: updated.totalSangrias, totalSuprimentos: updated.totalSuprimentos,
        totalEsperadoDinheiro: updated.totalEsperadoDinheiro,
      } });
      result = { id: movement._id, tipo, valor, motivo, operador: actor.nome, data: date };
    } else {
      await Caixa.findByIdAndUpdate(session._id, { $set: {
        status: 'fechado', fechadoEm: date, fechadoPor: actor.id, saldoFinalInformado: valor,
        observacaoFechamento: motivo, totalEsperadoDinheiro: totals.totalEsperadoDinheiro,
        totalSangrias: totals.totalSangrias, totalSuprimentos: totals.totalSuprimentos,
        totalDinheiro: totals.totalDinheiro, totalPix: totals.totalPix, totalDebito: totals.totalDebito,
        totalCredito: totals.totalCredito, totalVendas: totals.totalVendas, totalPedidos: totals.totalPedidos,
        totalOnline: totals.totalOnline, totalOutros: totals.totalOutros,
      } });
      result = {
        turnoId, contado: valor, esperado: totals.totalEsperadoDinheiro,
        diferenca: (valorCentavos - Math.round(totals.totalEsperadoDinheiro * 100)) / 100,
        fundo: totals.saldoInicial, dinheiro: totals.totalDinheiro, pix: totals.totalPix,
        debito: totals.totalDebito, credito: totals.totalCredito,
        sangrias: totals.totalSangrias, suprimentos: totals.totalSuprimentos,
      };
    }
  }
  await AuditLog.create({
    _id: auditId, restauranteId: store, usuarioId: actor.id, usuarioNome: actor.nome,
    role: actor.master ? 'restaurante' : 'varejo_terminal', entidade: 'caixa', entidadeId: session._id,
    acao: `varejo.caixa.${tipo || action}`, detalhes: { assinatura: signature, resultado: result, numero: desk.numero, motivo,
      ...(approver && { autorizador: approver }) },
    criadoEm: date,
  });
  return result;
}

module.exports = { findDesk, saleSession, registerDesk, cashStatus, cashOverview, cashHistory, operateCash, replaceDesk, cashPolicy };
