const Produto = require('../models/Produto');
const Origem = require('../models/VarejoProdutoOrigem');
const { inStoreTransaction } = require('./varejoService');
const { validKey } = require('./varejoFiscalXml');
const { entryValues,fiscalFromEntry }=require('./varejoCadastroFiscal');

const fail = (status, message) => Object.assign(new Error(message), { status });
const trim = (value) => typeof value === 'string' ? value.trim() : '';

function inputRows(input, confirm) {
  const chave = trim(input.chave);
  const sourceDocument = trim(input.documento);
  const documento = sourceDocument.padStart(14, '0');
  if (!validKey(chave) || !/^(?:\d{11}|\d{14})$/.test(sourceDocument) || chave.slice(6, 20) !== documento) {
    throw fail(400, 'A chave da NF-e e o documento do emitente precisam ser válidos e corresponder entre si.');
  }
  if (!Array.isArray(input.itens) || !input.itens.length || input.itens.length > 990) {
    throw fail(400, 'Selecione de 1 a 990 produtos da NF-e.');
  }
  const lines = input.itens.map((item) => {
    const codigo = trim(item?.codigo);
    const codigoBarras = trim(item?.codigoBarras);
    const nome = trim(item?.nome);
    const ncm = trim(item?.ncm);
    const unidadeVenda = trim(item?.unidadeVenda);
    const produtoId = trim(item?.produtoId);
    const { preco, custo } = item || {};
    if (!codigo || codigo.length > 60 || !nome || nome.length > 150 ||
        (codigoBarras && !/^\d{4,32}$/.test(codigoBarras)) || (ncm && !/^(?:\d{8}|00)$/.test(ncm)) ||
        (produtoId && !/^[\da-f]{24}$/i.test(produtoId)) ||
        (confirm && !produtoId && (!['kg', 'un'].includes(unidadeVenda) ||
          !Number.isFinite(preco) || preco < 0.01 || preco > 999999.99 ||
          (custo != null && (!Number.isFinite(custo) || custo < 0 || custo > 999999.99))))) {
      throw fail(400, `Confira os dados do item ${codigo || 'sem código'}.`);
    }
    return { codigo, codigoBarras, nome, ncm, unidadeVenda, produtoId, preco, custo, fiscalEntrada:entryValues(item.fiscalEntrada) };
  });
  if (new Set(lines.map(({ codigo }) => codigo)).size !== lines.length) throw fail(400, 'Há códigos do fornecedor repetidos.');
  return { chave, documento, lines };
}

async function matchesFor(store, documento, lines) {
  const codes = lines.map(({ codigo }) => codigo);
  const barcodes = [...new Set(lines.map(({ codigoBarras }) => codigoBarras).filter(Boolean))];
  const existing = await Origem.find({ restauranteId: store, documento, codigo: { $in: codes } }).lean();
  const linked = new Map(existing.map((row) => [row.codigo, row.produtoId]));
  const predicates = [
    { _id: { $in: [...new Set([...linked.values(), ...lines.map((line) => line.produtoId).filter(Boolean)])] } },
    { codigoBarras: { $in: barcodes } },
  ];
  const products = await Produto.find({ restaurante: store, $or: predicates }).lean();
  const byId = new Map(products.map((product) => [product._id, product]));
  const byBarcode = new Map(products.filter((product) => product.codigoBarras).map((product) => [product.codigoBarras, product]));
  return { linked, byId, byBarcode };
}

async function preview(store, input) {
  const { documento, lines } = inputRows(input, false);
  const { linked, byId, byBarcode } = await matchesFor(store, documento, lines);
  return lines.map((line) => {
    const linkedId = linked.get(line.codigo);
    const barcode = byBarcode.get(line.codigoBarras);
    const found = linkedId ? byId.get(linkedId) : barcode;
    return { codigo: line.codigo, produtoId: found?._id || null, nome: found?.nome,
      motivo: linkedId ? 'Código do fornecedor já vinculado' : found ? 'Código de barras já cadastrado' : '',
      bloqueado: Boolean((linkedId && barcode && linkedId !== barcode._id) ||
        ((linkedId || found) && (!found?.ativo || !['un', 'kg'].includes(found.unidadeVenda)))) };
  });
}

async function confirm(store, input) {
  const { chave, documento, lines } = inputRows(input, true);
  return inStoreTransaction(store, async () => {
    const { linked, byId, byBarcode } = await matchesFor(store, documento, lines);
    let created = 0;
    for (const line of lines) {
      const linkedId = linked.get(line.codigo);
      const barcodeMatch = byBarcode.get(line.codigoBarras);
      const selected = line.produtoId || linkedId || barcodeMatch?._id;
      if ((linkedId && linkedId !== selected) || (barcodeMatch && barcodeMatch._id !== selected)) {
        throw fail(409, `O código do fornecedor ou o código de barras do item ${line.codigo} está vinculado a outro produto.`);
      }
      let product = byId.get(selected);
      if (selected && (!product?.ativo || !['kg', 'un'].includes(product.unidadeVenda))) {
        throw fail(409, `O produto vinculado ao item ${line.codigo} está indisponível no catálogo de varejo.`);
      }
      if (product && !line.produtoId && line.unidadeVenda && line.unidadeVenda !== product.unidadeVenda) {
        throw fail(409, `O código de barras do item ${line.codigo} está cadastrado com outra unidade de venda.`);
      }
      if (!product) {
        product = await Produto.create({
          restaurante: store, nome: line.nome, codigoBarras: line.codigoBarras || null, unidadeVenda: line.unidadeVenda,
          preco: Math.round(line.preco * 100) / 100, custoVarejo: line.custo == null ? null : Math.round(line.custo * 100) / 100,
          ativoVitrine: false, imprimeNaCozinha: false, fiscalVarejo:fiscalFromEntry(line),
        });
        byId.set(product._id, product);
        if (line.codigoBarras) byBarcode.set(line.codigoBarras, product);
        created += 1;
      }
      if (!linkedId) await Origem.create({ restauranteId: store, produtoId: product._id, documento, codigo: line.codigo, chaveNfe: chave, ncm: line.ncm, fiscalEntrada:line.fiscalEntrada });
      else if(line.fiscalEntrada) await Origem.findOneAndUpdate({restauranteId:store,documento,codigo:line.codigo},{$set:{fiscalEntrada:line.fiscalEntrada,chaveNfe:chave,ncm:line.ncm}});
      if(product && line.fiscalEntrada){
        const fiscal=fiscalFromEntry(line,product.fiscalVarejo||{});
        await Produto.findByIdAndUpdate(product._id,{$set:{fiscalVarejo:fiscal}});
      }
    }
    return { criados: created, reaproveitados: lines.length - created };
  });
}

module.exports = { preview, confirm, validKey, inputRows, matchesFor };
