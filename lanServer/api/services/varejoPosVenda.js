const { createHash } = require('node:crypto');
const Pedido = require('../models/Pedido');
const Insumo = require('../models/Insumo');
const Estoque = require('../models/MovimentoEstoque');
const Caixa = require('../models/CaixaMovimento');
const Audit = require('../models/AuditLog');
const Sessao = require('../models/CaixaSessao');
const { inStoreTransaction, receipt } = require('./varejoService');
const { findDesk, saleSession } = require('./varejoCaixaService');
const { montarCaixaComTotais } = require('./caixaService');
const { requireApprover } = require('./varejoPin');

const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const idPattern = /^[\da-f]{24}$/i;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

async function searchSale(store, actor, number) {
  if (!/^[\da-f]{8}$/i.test(number)) throw fail(400, 'Informe os oito caracteres do número da venda.');
  const sales = await Pedido.find({
    restaurante: store, origem: 'varejo', numeroPedido: number.toUpperCase(),
    ...(actor.master ? {} : { recebidoPor: actor.id }),
  }).sort({ pagoEm: -1 }).limit(5).lean();
  return sales.map(receipt);
}

async function refundSale(store, device, actor, input) {
  const { vendaId, turnoId, idOperacao, itens } = input;
  const note = typeof input.motivo === 'string' ? input.motivo.trim() : '';
  if (!idPattern.test(String(vendaId)) || !uuid.test(String(idOperacao)) || !note || note.length > 180 ||
      !Array.isArray(itens) || itens.length < 1 || itens.length > 200 ||
      itens.some((item) => !Number.isSafeInteger(item?.linha) || item.linha < 0 ||
        !Number.isSafeInteger(item.quantidadeBase) || item.quantidadeBase <= 0 ||
        (item.reporEstoque !== undefined && typeof item.reporEstoque !== "boolean")) ||
      new Set(itens.map(({ linha }) => linha)).size !== itens.length) {
    throw fail(400, 'Informe as quantidades e o motivo da devolução.');
  }
  const desk = await findDesk(store, device);
  const reference = hash(['varejo.devolucao', store, idOperacao]).slice(0, 24);
  const signature = hash([desk?._id, actor.id, vendaId, turnoId, itens, note]);
  return inStoreTransaction(store, async () => {
    const old = await Audit.findById(reference).lean();
    if (old) {
      if (old.detalhes.assinatura !== signature) throw fail(409, 'Identificador de devolução em uso.');
      return old.detalhes.resultado;
    }
    const session = await saleSession(store, desk, turnoId, actor);
    const sale = await Pedido.findOne({ _id: vendaId, restaurante: store, origem: 'varejo', statusPagamento: 'pago' });
    if (!sale) throw fail(404, 'Venda paga não encontrada.');
    if (sale.formaPagamento !== 'dinheiro') {
      throw fail(409, 'Esta venda precisa passar pelo estorno do meio de pagamento original.', 'ESTORNO_EXTERNO_NECESSARIO');
    }
    const approver = await requireApprover(store, input.pin);
    const previous = { ...sale.pagamento?.quantidadesDevolvidas };
    const byProduct = new Map();
    let amount = 0;
    for (const { linha, quantidadeBase, reporEstoque = true } of itens) {
      const item = sale.itens[linha];
      const sold = item?.quantidadeBase;
      const returned = Number(previous[linha] || 0);
      if (!item || returned + quantidadeBase > sold || !Number.isSafeInteger(sold) || sold <= 0) {
        throw fail(409, 'A quantidade informada supera o saldo disponível para devolução.');
      }
      const net = BigInt(item.totalLiquidoCentavos ?? Math.round(Number(item.subtotal) * 100));
      const rounded = (quantity) => Number(net * BigInt(quantity) / BigInt(sold));
      amount += rounded(returned + quantidadeBase) - rounded(returned);
      previous[linha] = returned + quantidadeBase;
      if (reporEstoque) byProduct.set(item.produtoId, (byProduct.get(item.produtoId) || 0) + quantidadeBase);
    }
    const totals = await montarCaixaComTotais(session, { reconciliar: false });
    if (amount > Math.round(totals.totalEsperadoDinheiro * 100)) {
      throw fail(409, 'O caixa atual não tem dinheiro suficiente para esta devolução.');
    }
    const date = new Date();
    for (const [product, units] of byProduct) {
      const row = await Insumo.findOne({ _id: product, restauranteId: store }).lean();
      if (!row) throw fail(409, 'O estoque de um produto desta venda precisa ser regularizado.');
      await Insumo.findByIdAndUpdate(row._id, { $set: { quantidadeBase: Number(row.quantidadeBase) + units } });
      await Estoque.create({ restauranteId: store, insumoId: row._id, tipo: 'entrada', quantidadeBase: units,
        origem: 'varejo-devolucao', referenciaId: reference, observacao: note, criadoPor: actor.id, data: date });
    }
    if (amount) await Caixa.create({
      restauranteId: store, caixaSessaoId: session._id, operadorId: actor.id,
      tipo: 'estorno', valor: amount / 100, formaPagamento: 'dinheiro', origem: 'varejo',
      pedidoId: vendaId, referenciaPagamento: `varejo-estorno:${reference}`, descricao: note, data: date,
    });
    const returned = Number(sale.pagamento?.devolvidoCentavos || 0) + amount;
    sale.pagamento = { ...sale.pagamento, devolvidoCentavos: returned, quantidadesDevolvidas: previous };
    await sale.save();
    await Sessao.findByIdAndUpdate(session._id, { $set: {
      totalEsperadoDinheiro: (Math.round(totals.totalEsperadoDinheiro * 100) - amount) / 100,
    } });
    const result = { id: reference, numero: sale.numeroPedido, valor: amount / 100, devolvido: returned / 100,
      quantidades: previous, integral: sale.itens.every((item, index) => previous[index] === item.quantidadeBase) };
    await Audit.create({ _id: reference, restauranteId: store, usuarioId: actor.id, usuarioNome: actor.nome,
      entidade: 'venda', entidadeId: vendaId, acao: 'varejo.venda.devolvida',
      detalhes: { assinatura: signature, resultado: result, motivo: note, autorizador: approver, itens }, criadoEm: date });
    return result;
  });
}

module.exports = { searchSale, refundSale };
