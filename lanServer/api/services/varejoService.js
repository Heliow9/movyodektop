const { createHash } = require('node:crypto');
const { pool } = require('../db/mysql');
const { currentMysqlConnection, withMysqlConnection } = require('../db/transactionContext');
const Produto = require('../models/Produto');
const Insumo = require('../models/Insumo');
const Movimento = require('../models/MovimentoEstoque');
const Pedido = require('../models/Pedido');
const AuditLog = require('../models/AuditLog');
const VendaSuspensa = require('../models/VarejoVendaSuspensa');
const { requireApprover } = require('./varejoPin');
const { deductLots } = require('./varejoLotes');
const { registrarMovimentoVenda } = require('./caixaService');
const { findDesk, saleSession } = require('./varejoCaixaService');

const payments = new Set(['dinheiro', 'pix', 'debito', 'credito']);
const idPattern = /^[0-9a-f]{24}$/;
const saleKeyPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

async function inStoreTransaction(store, run) {
  async function locked() {
    await pool.execute('SELECT id FROM restaurantes WHERE id=? FOR UPDATE', [store]);
    return run();
  }
  if (currentMysqlConnection()) return locked();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const value = await withMysqlConnection(connection, locked);
    await connection.commit();
    return value;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function retailProduct(store, id) {
  const found = idPattern.test(id) && await Produto.findOne({
    _id: id, restaurante: store, ativo: true, unidadeVenda: { $in: ['un', 'kg'] },
  }).lean();
  if (!found) throw fail(404, 'Produto fora do catálogo de varejo.');
  return found;
}

async function stockFor(store, product) {
  return Insumo.findOne({ _id: product._id, restauranteId: store });
}

async function adjustStock(store, input, actor) {
  const units = Number(input.quantidadeBase);
  const kind = input.tipo;
  const note = String(input.motivo || '').trim();
  if (!Number.isSafeInteger(units) || units <= 0 || units > 100000000 ||
      !['entrada', 'saida'].includes(kind) || !note || note.length > 180) {
    throw fail(400, 'Informe uma quantidade válida e o motivo.');
  }
  return inStoreTransaction(store, async () => {
    const product = await retailProduct(store, String(input.produtoId));
    let stock = await stockFor(store, product);
    const current = Number(stock?.quantidadeBase || 0);
    const balance = current + (kind === 'entrada' ? units : -units);
    if (balance < 0) throw fail(409, 'A quantidade supera o saldo em estoque.');
    const lots = kind === 'saida' ? await deductLots(store, product._id, current, units, 'ajuste') : [];
    if (!stock) {
      stock = await Insumo.create({
        _id: product._id, restauranteId: store, nome: product.nome,
        baseUnit: product.unidadeVenda === 'kg' ? 'g' : 'un', unidadePadrao: product.unidadeVenda,
        quantidadeBase: balance, estoqueAtualBase: balance,
      });
    } else {
      await Insumo.findByIdAndUpdate(stock._id, { $set: { quantidadeBase: balance } });
    }
    await Movimento.create({
      restauranteId: store, insumoId: stock._id, tipo: kind, quantidadeBase: units,
      origem: 'varejo-ajuste', observacao: note, criadoPor: actor, data: new Date(), detalhes: { lotes: lots },
    });
    return { produtoId: product._id, quantidadeBase: balance };
  });
}

function saleLines(itens) {
  if (!Array.isArray(itens) || !itens.length || itens.length > 200) throw fail(400, 'Informe de 1 a 200 itens.');
  return itens.map((item) => {
    const { produtoId, quantidadeBase } = item || {};
    if (!idPattern.test(String(produtoId)) || !Number.isSafeInteger(quantidadeBase) ||
        quantidadeBase <= 0 || quantidadeBase > 1000000) {
      throw fail(400, 'Quantidade ou peso inválido.');
    }
    return { produtoId, quantidadeBase };
  });
}

function saleInput(input) {
  const { idOperacao, formaPagamento, totalCentavos, recebidoCentavos, descontoCentavos = 0, suspensaId, trocaId } = input;
  if (!saleKeyPattern.test(String(idOperacao)) ||
      !Number.isSafeInteger(totalCentavos) || totalCentavos <= 0 || totalCentavos > 999999999999 ||
      !Number.isSafeInteger(descontoCentavos) || descontoCentavos < 0 || descontoCentavos > 999999999999 ||
      (suspensaId && !idPattern.test(suspensaId)) || (trocaId && !idPattern.test(trocaId))) {
    throw fail(400, 'Confira o total, o desconto e a referência da venda.');
  }
  const split = input.pagamentos !== undefined;
  const parts = split ? input.pagamentos : [{ forma: formaPagamento, centavos: totalCentavos }];
  if (!Array.isArray(parts) || parts.length < (split ? 2 : 1) || parts.length > payments.size ||
      parts.some((part) => !payments.has(part?.forma) || !Number.isSafeInteger(part.centavos) ||
        part.centavos <= 0 || part.centavos > totalCentavos) ||
      new Set(parts.map(({ forma }) => forma)).size !== parts.length ||
      parts.reduce((sum, { centavos }) => sum + centavos, 0) !== totalCentavos) {
    throw fail(400, 'A soma das formas de pagamento deve ser igual ao total da venda.');
  }
  const cash = parts.find(({ forma }) => forma === 'dinheiro')?.centavos || 0;
  const received = cash ? recebidoCentavos : totalCentavos;
  if (cash && (!Number.isSafeInteger(received) || received < cash || received > 999999999999)) {
    throw fail(400, 'Confira o valor recebido em dinheiro.');
  }
  return { idOperacao, totalCentavos, descontoCentavos, suspensaId, trocaId, split, parts, cash,
    formaPagamento: split ? 'misto' : formaPagamento, recebidoCentavos: received, lines: saleLines(input.itens) };
}

function receipt(order) {
  return { id: order._id || order.id, numero: order.numeroPedido, total: Number(order.total) || Number(order.valorPago) || 0,
    pagamento: order.formaPagamento, recebido: order.pagamento?.recebido, troco: order.pagamento?.troco,
    pagamentos: order.pagamento?.formas, desconto: Number(order.descontoValor || 0),
    devolvido: Number(order.pagamento?.devolvidoCentavos || 0) / 100,
    quantidadesDevolvidas: order.pagamento?.quantidadesDevolvidas || {},
    trocaDe: order.pagamento?.trocaDe,
    itens: order.itens, data: order.pagoEm, operador: order.recebidoPorNome };
}

async function suspendSale(store, actor, input) {
  const { idOperacao } = input;
  if (!saleKeyPattern.test(String(idOperacao))) throw fail(400, 'Identificador da suspensão inválido.');
  const reference = typeof input.referencia === 'string' ? input.referencia.trim() : '';
  if (reference.length > 100) throw fail(400, 'Use até 100 caracteres na referência.');
  const lines = saleLines(input.itens);
  const id = createHash('sha256').update(JSON.stringify([store, actor.id, idOperacao])).digest('hex').slice(0, 24);
  return inStoreTransaction(store, async () => {
    const existing = await VendaSuspensa.findById(id).lean();
    if (existing) {
      if (existing.referencia !== reference || JSON.stringify(existing.itens) !== JSON.stringify(lines)) {
        throw fail(409, 'Esta suspensão já foi registrada com outros dados.');
      }
      return { id, status: existing.status };
    }
    for (const line of lines) await retailProduct(store, line.produtoId);
    await VendaSuspensa.create({ _id: id, restauranteId: store, operadorId: actor.id, operadorNome: actor.nome,
      referencia: reference, itens: lines, status: 'suspensa' });
    return { id, status: 'suspensa' };
  });
}

async function listSuspended(store, actor) {
  return VendaSuspensa.find({ restauranteId: store, status: 'suspensa',
    ...(actor.master ? {} : { operadorId: actor.id }) }).sort({ createdAt: -1 }).limit(50).lean();
}

async function checkout(store, input, operator, device, actor) {
  const { idOperacao, formaPagamento, totalCentavos, recebidoCentavos, descontoCentavos,
    suspensaId, trocaId, split, parts, cash, lines } = saleInput(input);
  const signatureFields = [formaPagamento, totalCentavos, recebidoCentavos, lines, operator?.id || 'master'];
  const signature = (fields) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  return inStoreTransaction(store, async () => {
    const requestId = 'varejo:' + idOperacao;
    const existing = await Pedido.findOne({ restaurante: store, origem: 'varejo', clientRequestId: requestId }).lean();
    const desk = device ? await findDesk(store, device) : null;
    const extras = split || descontoCentavos || suspensaId ? [parts, descontoCentavos, suspensaId] : [];
    const signed = signature([...signatureFields, desk?._id, input.turnoId, ...extras, ...(trocaId ? [trocaId] : [])]);
    if (existing) {
      const legacyRetry = !extras.length && !trocaId && !input.turnoId && existing.pagamento?.assinatura === signature(signatureFields);
      if (!legacyRetry && existing.pagamento?.assinatura !== signed) throw fail(409, 'Esta operação já foi usada com outros dados.');
      return { ...receipt(existing), repetida: true };
    }
    const caixa = await saleSession(store, desk, input.turnoId, actor);
    const exchange = trocaId ? await AuditLog.findOne({ _id: trocaId, restauranteId: store,
      acao: 'varejo.venda.devolvida', ...(actor.master ? {} : { usuarioId: actor.id }) }).lean() : null;
    if (trocaId && (!exchange || exchange.detalhes.novaVendaId)) {
      throw fail(409, 'Esta devolução já está vinculada a uma troca ou está indisponível.', 'TROCA_INDISPONIVEL');
    }
    if (suspensaId) {
      const draft = await VendaSuspensa.findOne({ _id: suspensaId, restauranteId: store,
        ...(actor.master ? {} : { operadorId: actor.id }), status: 'suspensa' }).lean();
      if (!draft) throw fail(409, 'Esta venda suspensa já foi finalizada ou está indisponível.', 'VENDA_SUSPENSA_INDISPONIVEL');
    }
    const approver = descontoCentavos ? await requireApprover(store, input.pinDesconto) : null;
    const balances = new Map();
    const items = [];
    let actualTotal = 0;
    for (const line of lines) {
      let state = balances.get(line.produtoId);
      if (!state) {
        const product = await retailProduct(store, line.produtoId);
        const stock = await stockFor(store, product);
        state = { product, balance: Number(stock?.quantidadeBase || 0), outgoing: 0 };
        balances.set(line.produtoId, state);
      }
      state.outgoing += line.quantidadeBase;
      if (state.outgoing > state.balance) throw fail(409, `Estoque insuficiente para ${state.product.nome}.`, 'ESTOQUE_INSUFICIENTE');
      const price = Math.round(Number(state.product.preco) * 100);
      const weighted = state.product.unidadeVenda === 'kg';
      const subtotal = Math.round(price * line.quantidadeBase / (weighted ? 1000 : 1));
      actualTotal += subtotal;
      items.push({ produtoId: line.produtoId, nome: state.product.nome, unidadeVenda: state.product.unidadeVenda,
        quantidade: weighted ? line.quantidadeBase / 1000 : line.quantidadeBase, quantidadeBase: line.quantidadeBase,
        preco: price / 100, subtotal: subtotal / 100 });
    }
    if (actualTotal - descontoCentavos !== totalCentavos) throw fail(409, 'Confira os preços e o desconto da venda.', 'PRECO_ALTERADO');
    let accumulated = 0n;
    let allocated = 0;
    for (const item of items) {
      accumulated += BigInt(Math.round(item.subtotal * 100));
      const share = Number(accumulated * BigInt(descontoCentavos) / BigInt(actualTotal));
      item.totalLiquidoCentavos = Math.round(item.subtotal * 100) - (share - allocated);
      allocated = share;
    }
    const change = cash ? (recebidoCentavos - cash) / 100 : 0;
    const date = new Date();
    const order = await Pedido.create({
      restaurante: store, origem: 'varejo', canalVenda: 'varejo', clientRequestId: requestId,
      numeroPedido: idOperacao.slice(0, 8).toUpperCase(), itens: items, total: totalCentavos / 100,
      totalBruto: actualTotal / 100, descontoValor: descontoCentavos / 100, valorTotal: totalCentavos / 100,
      valorPago: totalCentavos / 100, formaPagamento, status: 'concluido',
      statusPagamento: 'pago', criadoEm: date, pagoEm: date, caixaSessaoId: caixa._id,
      operadorCaixaId: caixa.operadorId, operadorCaixaNome: caixa.operadorNome,
      recebidoPor: operator?.id || null, recebidoPorNome: operator?.nome || caixa.operadorNome,
      dataOperacional: caixa.dataOperacional,
      pagamento: { recebido: recebidoCentavos / 100, troco: change, assinatura: signed,
        formas: parts.map(({ forma, centavos }) => ({ forma, valor: centavos / 100 })),
        ...(exchange && { trocaDe: exchange.detalhes.resultado.numero, devolucaoId: trocaId }),
        ...(approver && { autorizadorDesconto: approver }) },
    });
    for (const [productId, state] of balances) {
      const lots = await deductLots(store, productId, state.balance, state.outgoing, 'venda');
      await Insumo.findByIdAndUpdate(productId, { $set: { quantidadeBase: state.balance - state.outgoing } });
      await Movimento.create({
        restauranteId: store, insumoId: productId, tipo: 'saida', quantidadeBase: state.outgoing,
        origem: 'varejo-venda', referenciaId: order._id, criadoPor: actor.id, data: date, detalhes: { lotes: lots },
      });
    }
    for (const part of parts) {
      const payment = await registrarMovimentoVenda({
        pedido: order, caixa, restauranteId: store,
        pagamento: { metodo: part.forma, valor: part.centavos / 100,
          idPagamento: split ? `${requestId}:${store}:${part.forma}` : `${requestId}:${store}` },
      });
      if (!payment) throw new Error('Movimento de caixa não registrado.');
    }
    if (suspensaId) await VendaSuspensa.findByIdAndUpdate(suspensaId, { $set: { status: 'finalizada', vendaId: order._id } });
    if (exchange) await AuditLog.findByIdAndUpdate(trocaId, { $set: { detalhes: { ...exchange.detalhes, novaVendaId: order._id } } });
    return receipt(order);
  });
}

module.exports = { inStoreTransaction, adjustStock, checkout, receipt, listSuspended, suspendSale, retailProduct, stockFor };
