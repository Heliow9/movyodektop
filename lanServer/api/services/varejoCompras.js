const { createHash } = require('node:crypto');
const { pool } = require('../db/mysql');
const Produto = require('../models/Produto');
const Insumo = require('../models/Insumo');
const Movimento = require('../models/MovimentoEstoque');
const Audit = require('../models/AuditLog');
const Fornecedor = require('../models/VarejoFornecedor');
const Lote = require('../models/VarejoLote');
const { inStoreTransaction, retailProduct, stockFor } = require('./varejoService');
const { activeLots, deductLots } = require('./varejoLotes');
const nfe = require('./varejoImportacaoNfe');
const { archiveIncoming } = require('./varejoFiscal');
const ProdutoOrigem = require('../models/VarejoProdutoOrigem');

const fail = (status, message) => Object.assign(new Error(message), { status });
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const id = /^[\da-f]{24}$/i;
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const digits = (value) => typeof value === 'string' ? value.replace(/[^\d]/g, '') : '';
const trim = (value) => typeof value === 'string' ? value.trim() : '';
const quantity = (value, minimum) => Number.isSafeInteger(value) && value >= minimum && value <= 100000000;

async function listSuppliers(store) {
  return Fornecedor.find({ restauranteId: store }).sort({ nome: 1 }).limit(500).lean();
}

async function saveSupplier(store, input, supplierId) {
  const nome = trim(input.nome);
  const documento = digits(input.documento);
  const telefone = digits(input.telefone);
  if (!nome || nome.length > 150 || (documento && ![11, 14].includes(documento.length)) || telefone.length > 20) {
    throw fail(400, 'Confira o nome, o documento e o telefone.');
  }
  try {
    if (!supplierId) return await Fornecedor.create({ restauranteId: store, nome, documento, telefone });
    const updated = await Fornecedor.findOneAndUpdate({ _id: supplierId, restauranteId: store },
      { $set: { nome, documento, telefone } }, { new: true });
    if (!updated) throw fail(404, 'Fornecedor não encontrado.');
    return updated;
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw fail(409, 'Já existe um fornecedor com esse nome.');
    throw error;
  }
}

async function inventoryOperation(store, actor, type, operationId, payload, run, documentKey, replay) {
  if (!uuid.test(String(operationId))) throw fail(400, 'Identificador de movimento inválido.');
  const reference = hash([store, type, documentKey || operationId]).slice(0, 24);
  const signature = hash([actor.id, payload]);
  return inStoreTransaction(store, async () => {
    const existing = await Audit.findById(reference).lean();
    if (existing) {
      if (replay) return replay(existing);
      if (existing.detalhes.assinatura !== signature) throw fail(409, documentKey ?
        'Já existe um recebimento para este fornecedor e referência.' : 'Este identificador já foi registrado com outros dados.');
      return existing.detalhes.resultado;
    }
    const result = await run(reference);
    await Audit.create({
      _id: reference, restauranteId: store, usuarioId: actor.id, usuarioNome: actor.nome,
      acao: `varejo.estoque.${type}`, entidade: 'estoque', entidadeId: reference,
      detalhes: { assinatura: signature, resultado: result, dados: payload }, criadoEm: new Date(),
    });
    return result;
  });
}

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value);
}

async function setBalance(store, product, stock, balance) {
  if (stock) {
    await Insumo.findByIdAndUpdate(stock._id, { $set: { quantidadeBase: balance } });
  } else {
    await Insumo.create({ _id: product._id, restauranteId: store, nome: product.nome, unidadePadrao: product.unidadeVenda,
      baseUnit: product.unidadeVenda === 'kg' ? 'g' : 'un', quantidadeBase: balance, estoqueAtualBase: balance });
  }
}

const nfeDocumentKey = (chave) => ['nfe', chave];
const nfeReceiptId = (store, chave) => hash([store, 'recebimento', nfeDocumentKey(chave)]).slice(0, 24);
const repeatedNfe = (receipt) => ({ id: receipt._id, repetida: true, itens: [] });

async function nfeReceipt(store, chave) {
  const existing = await Audit.findOne({ _id: nfeReceiptId(store, chave), restauranteId: store }).lean();
  if (existing) return existing;
  // Recebimentos manuais anteriores podiam guardar a chave no campo de referência.
  const [rows] = await pool.execute(
    `SELECT id AS _id FROM audit_logs WHERE restauranteId=? AND acao='varejo.estoque.recebimento'
      AND JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(detalhes), detalhes, '{}'), '$.dados.referencia'))=?
      LIMIT 1`, [store, chave]);
  return rows[0] || null;
}

async function receiveStock(store, actor, input) {
  const { fornecedorId, itens, idOperacao } = input;
  const referencia = trim(input.referencia);
  const chave = nfe.validKey(referencia) ? referencia : null;
  if (!id.test(String(fornecedorId)) || !referencia || referencia.length > 100 ||
      !Array.isArray(itens) || !itens.length || itens.length > (chave ? 990 : 100)) throw fail(400, 'Informe fornecedor, referência e itens.');
  const lines = itens.map((item) => {
    const { produtoId, quantidadeBase, custoCentavos } = item || {};
    const code = trim(item?.lote);
    const validade = trim(item?.validade);
    if (!id.test(String(produtoId)) || !quantity(quantidadeBase, 1) ||
      !Number.isSafeInteger(custoCentavos) || custoCentavos < 0 || custoCentavos > 99999999 ||
      code.length > 80 || (validade && !validDate(validade))) throw fail(400, 'Confira as quantidades, os custos e as validades.');
    return { produtoId, quantidadeBase, custoCentavos, code, validade };
  });
  const lineKeys = lines.map(({ produtoId, code, validade }) => [produtoId, code.toLowerCase(), validade].join("|"));
  if (new Set(lineKeys).size !== lines.length) throw fail(400, 'Agrupe as quantidades do mesmo produto e lote em uma só linha.');
  return inventoryOperation(store, actor, 'recebimento', idOperacao, { fornecedorId, referencia, lines }, async (reference) => {
    const supplier = await Fornecedor.findOne({ _id: fornecedorId, restauranteId: store }).lean();
    if (!supplier) throw fail(404, 'Fornecedor não encontrado.');
    if (chave) {
      if (String(supplier.documento || '').padStart(14, '0') !== chave.slice(6, 20)) {
        throw fail(400, 'O documento do fornecedor precisa corresponder à chave da NF-e.');
      }
      const previous = await nfeReceipt(store, chave);
      if (previous) return repeatedNfe(previous);
    }
    const result = [];
    for (const [index, line] of lines.entries()) {
      const product = await retailProduct(store, line.produtoId);
      const stock = await stockFor(store, product);
      const current = Number(stock?.quantidadeBase || 0);
      const balance = current + line.quantidadeBase;
      if (!quantity(balance, 1)) throw fail(409, 'O saldo ultrapassa o limite deste produto.');
      const previousCost = product.custoVarejo == null ? line.custoCentavos : Math.round(Number(product.custoVarejo) * 100);
      const average = Math.round((current * previousCost + line.quantidadeBase * line.custoCentavos) / balance) / 100;
      await setBalance(store, product, stock, balance);
      await Produto.findByIdAndUpdate(product._id, { $set: { custoVarejo: average } });
      if (line.code || line.validade) await Lote.create({
        restauranteId: store, produtoId: product._id, fornecedorId, referencia,
        code: line.code, validade: line.validade || null, saldo: line.quantidadeBase,
      });
      await Movimento.create({ restauranteId: store, insumoId: product._id, tipo: 'entrada',
        quantidadeBase: line.quantidadeBase, custoUnitarioBase: line.custoCentavos / (product.unidadeVenda === 'kg' ? 100000 : 100),
        origem: 'varejo-recebimento', referenciaId: hash([reference, index]).slice(0, 24),
        observacao: referencia, criadoPor: actor.id, data: new Date(),
        detalhes: { fornecedorId, recebimentoId: reference, custoUnidadeVenda: line.custoCentavos / 100, lote: line.code, validade: line.validade } });
      result.push({ produtoId: product._id, quantidadeBase: balance, custo: average });
    }
    return { id: reference, itens: result };
  }, chave ? nfeDocumentKey(chave) : [fornecedorId, referencia.toLocaleLowerCase('pt-BR')], chave && repeatedNfe);
}

async function previewNfeReceipt(store, input) {
  const { chave } = nfe.inputRows(input, false);
  const previous = await nfeReceipt(store, chave);
  if (previous) return repeatedNfe(previous);
  return { itens: await nfe.preview(store, input) };
}

async function receiveNfe(store, actor, input, xml) {
  const { chave, documento, lines } = nfe.inputRows(input, false);
  const name = trim(input.fornecedor).slice(0, 150);
  if (!name) throw fail(400, 'O XML precisa informar o nome do emitente.');
  return inStoreTransaction(store, async () => {
    if (xml) await archiveIncoming(store, xml, chave);
    const previous = await nfeReceipt(store, chave);
    if (previous) return repeatedNfe(previous);
    const requestedNew=lines.filter((row,index)=>!row.produtoId&&input.itens[index]?.criarProduto===true);
    if(requestedNew.length){
      const newItems=requestedNew.map(row=>{
        const original=input.itens.find(item=>item.codigo===row.codigo);
        return {...row,preco:original.preco,custo:original.custo};
      });
      await nfe.confirm(store,{chave,documento,itens:newItems});
    }
    const { linked, byId, byBarcode } = await nfe.matchesFor(store, documento, lines);
    const items = new Map();
    const productsToLink = [];
    for (const [index, row] of lines.entries()) {
      const linkedId = linked.get(row.codigo);
      const gtinId = byBarcode.get(row.codigoBarras)?._id;
      const productId = row.produtoId || linkedId || gtinId;
      const product = byId.get(productId);
      if (!product?.ativo || !['kg', 'un'].includes(product.unidadeVenda) ||
          (linkedId && linkedId !== productId) || (gtinId && gtinId !== productId)) {
        throw fail(409, `Vincule o item ${row.codigo} a um produto compatível no catálogo.`);
      }
      const { quantidade, totalCentavos, fator = 1 } = input.itens[index];
      const converted = quantidade * fator * (product.unidadeVenda === 'kg' ? 1000 : 1);
      const base = Math.round(converted);
      if ((row.unidadeVenda !== product.unidadeVenda && input.itens[index].fator === undefined) ||
          !Number.isFinite(quantidade) || quantidade <= 0 || !Number.isFinite(fator) || fator <= 0 ||
          !quantity(base, 1) || Math.abs(base - converted) > 0.000001 ||
          !Number.isSafeInteger(totalCentavos) || totalCentavos < 0 || totalCentavos > 999999999999) {
        throw fail(400, `Confira a quantidade, o custo e a conversão do item ${row.codigo}.`);
      }
      const group = items.get(productId) || { produtoId: productId, quantidadeBase: 0, totalCentavos: 0, unidade: product.unidadeVenda };
      group.quantidadeBase += base;
      group.totalCentavos += totalCentavos;
      items.set(productId, group);
      productsToLink.push({ produtoId:productId,codigo:row.codigo,ncm:row.ncm,fiscalEntrada:row.fiscalEntrada,linkedId });
    }
    const sourceDocument = trim(input.documento);
    const suppliers = await Fornecedor.find({ restauranteId: store, documento: { $in: [...new Set([sourceDocument, documento])] } }).lean();
    if (suppliers.length > 1) throw fail(409, 'Há fornecedores duplicados com o documento do emitente.');
    let supplier = suppliers[0];
    if (!supplier) {
      const sameName = await Fornecedor.findOne({ restauranteId: store, nome: name }).lean();
      supplier = await Fornecedor.create({ restauranteId: store, documento: sourceDocument,
        nome: sameName ? `${name.slice(0, 130)} (${sourceDocument})` : name });
    }
    const result = await receiveStock(store, actor, { fornecedorId: supplier._id, referencia: chave,
      idOperacao: input.idOperacao, itens: [...items.values()].map(({ produtoId, quantidadeBase, totalCentavos, unidade }) => ({
        produtoId, quantidadeBase, custoCentavos: Math.round(totalCentavos / (quantidadeBase / (unidade === 'kg' ? 1000 : 1))),
      })) });
    if (!result.repetida) {
      for (const item of productsToLink) {
        const {linkedId,...fields}=item;
        if(!linkedId) await ProdutoOrigem.create({...fields,restauranteId:store,documento,chaveNfe:chave});
        else if(fields.fiscalEntrada) await ProdutoOrigem.findOneAndUpdate({restauranteId:store,documento,codigo:fields.codigo},{$set:{fiscalEntrada:fields.fiscalEntrada,chaveNfe:chave,ncm:fields.ncm}});
        if(fields.fiscalEntrada){
          const product=await Produto.findById(fields.produtoId).lean();
          const fiscal=require('./varejoCadastroFiscal').fiscalFromEntry(fields,product.fiscalVarejo||{});
          await Produto.findByIdAndUpdate(fields.produtoId,{$set:{fiscalVarejo:fiscal}});
        }
      }
    }
    return { ...result, fornecedor: { _id: supplier._id, nome: supplier.nome, documento: supplier.documento } };
  });
}

async function countOrLoss(store, actor, input) {
  const { produtoId, quantidadeBase, saldoEsperadoBase, operacao, loteId, idOperacao } = input;
  const motivo = trim(input.motivo);
  const count = operacao === 'inventario';
  if (!['inventario', 'perda'].includes(operacao) || !id.test(String(produtoId)) ||
      !motivo || motivo.length > 180 || !quantity(quantidadeBase, count ? 0 : 1) ||
      (count && !quantity(saldoEsperadoBase, 0)) || (loteId && (count || !id.test(loteId)))) {
    throw fail(400, 'Informe a contagem ou a perda, o produto e o motivo.');
  }
  return inventoryOperation(store, actor, operacao, idOperacao, { produtoId, quantidadeBase, saldoEsperadoBase, loteId, motivo }, async (reference) => {
    const product = await retailProduct(store, produtoId);
    const stock = await stockFor(store, product);
    const current = Number(stock?.quantidadeBase || 0);
    if (count && current !== saldoEsperadoBase) throw fail(409, 'Houve movimento desde a consulta. Atualize o saldo e confira a contagem.');
    const balance = count ? quantidadeBase : current - quantidadeBase;
    if (!quantity(balance, 0)) throw fail(409, 'A perda supera o saldo.');
    const difference = balance - current;
    const lots = difference < 0 ? await deductLots(store, produtoId, current, -difference, operacao, loteId) : [];
    if (difference) {
      await setBalance(store, product, stock, balance);
      await Movimento.create({ restauranteId: store, insumoId: product._id,
        tipo: difference > 0 ? 'entrada' : 'saida', quantidadeBase: Math.abs(difference), origem: `varejo-${operacao}`,
        referenciaId: reference, observacao: motivo, criadoPor: actor.id, data: new Date(), detalhes: { saldoAnterior: current, lotes: lots } });
    }
    return { id: reference, produtoId, quantidadeBase: balance, diferenca: difference };
  });
}

async function inventoryHistory(store, produtoId) {
  const [history, lots] = await Promise.all([
    Movimento.find({ restauranteId: store, insumoId: produtoId }).sort({ data: -1 }).limit(50).lean(),
    activeLots(store, produtoId),
  ]);
  return { movimentos: history, lotes: lots };
}

module.exports = { listSuppliers, saveSupplier, receiveStock, countOrLoss, inventoryHistory, receiveNfe, previewNfeReceipt };
