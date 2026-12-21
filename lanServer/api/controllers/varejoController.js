const Produto = require('../models/Produto');
const Pedido = require('../models/Pedido');
const Insumo = require('../models/Insumo');
const Restaurante = require('../models/Restaurante');
const VarejoUsuario = require('../models/VarejoUsuario');
const bcrypt = require('bcryptjs');
const { pool } = require('../db/mysql');
const { getBusinessSegment } = require('../utils/businessSegment');
const { inStoreTransaction, adjustStock, checkout, receipt, listSuspended, suspendSale } = require('../services/varejoService');
const { searchSale, refundSale } = require('../services/varejoPosVenda');
const buying = require('../services/varejoCompras');
const nfe = require('../services/varejoImportacaoNfe');
const { retailLicense } = require('../services/varejoLicense');
const cash = require('../services/varejoCaixaService');

const actorOf = (req) => ({
  id: req.operadorVarejo?.id || req.restauranteId,
  nome: req.operadorVarejo?.nome || 'Master',
  master: req.role === 'restaurante',
});
const deviceOf = (req) => req.get('X-MV-Terminal');

function allowTerminal(req, _res, next) {
  req.allowRetailTerminal = true;
  next();
}

function requireRetail(req, res, next) {
  if (!retailLicense || !['restaurante', 'varejo_terminal'].includes(req.role) || getBusinessSegment(req.restaurante?.segmento) === 'restaurante') {
    return res.status(403).json({ mensagem: 'Acesso reservado ao varejo.' });
  }
  next();
}

function requireRetailAdmin(req, res, next) {
  if (!retailLicense || req.role !== 'restaurante' || getBusinessSegment(req.restaurante?.segmento) === 'restaurante') {
    return res.status(403).json({ mensagem: 'Acesso reservado à administração do varejo.' });
  }
  next();
}

async function activate(req, res) {
  if (!retailLicense || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
    return res.status(403).json({ mensagem: 'Ative a licença no computador Servidor.' });
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const senha = req.body?.senha;
  if (!email || email.length > 190 || typeof senha !== 'string' || !senha || Buffer.byteLength(senha, 'utf8') > 72) {
    return res.status(400).json({ mensagem: 'Informe o e-mail e a senha do Master.' });
  }
  try {
    await retailLicense.activate(email, senha, async (id, profile, password) => {
      const present = await Restaurante.findOne({ email }).lean();
      const bound = await Restaurante.findById(id).lean();
      if ((present && present._id !== id) || (bound && getBusinessSegment(bound.segmento) === 'restaurante')) {
        throw Object.assign(new Error('Já existe uma conta diferente com esse cadastro no servidor.'), { status: 409 });
      }
      const fields = { nome: profile.nome, email, segmento: getBusinessSegment(profile.segmento),
        plano: profile.plano, senha: await bcrypt.hash(password, 10) };
      if (bound) await Restaurante.findByIdAndUpdate(id, { $set: fields });
      else await Restaurante.create({ _id: id, ...fields, slugIdentificador: `varejo-${id}` });
    });
    return res.json({ ativo: true });
  } catch (error) {
    if (!error.status && !(error instanceof TypeError) && error.name !== 'TimeoutError') throw error;
    return res.status(error.status || 503).json({
      code: error.code || 'LICENCA_VAREJO_PENDENTE',
      mensagem: error.status ? error.message : 'Não foi possível acessar a API oficial para ativar a licença.',
    });
  }
}

const cadastroFiscal = require("../services/varejoCadastroFiscal");
const ProdutoOrigem = require("../models/VarejoProdutoOrigem");

function productDto(product, balance = 0, administrative = false) {
  return {
    id: product.id || product._id,
    nome: product.nome,
    codigoBarras: product.codigoBarras || '',
    codigoBalanca: product.codigoBalanca || '',
    sku: product.skuVarejo || '',
    categoria: product.categoriaVarejo || '',
    marca: product.marcaVarejo || '',
    unidadeVenda: product.unidadeVenda,
    preco: Number(product.preco),
    quantidadeBase: balance,
    ...(administrative && {
      descricao: product.descricao || '', fiscal: product.fiscalVarejo || {}, detalhes: product.detalhesVarejo || {},
      custo: product.custoVarejo == null ? null : Number(product.custoVarejo),
      estoqueMinimoBase: Number(product.estoqueMinimoVarejoBase || 0),
    }),
  };
}

async function listProducts(req, res) {
  const products = await Produto.find({
    restaurante: req.restauranteId,
    unidadeVenda: { $in: ['un', 'kg'] },
    ativo: true,
  }).sort({ nome: 1 }).lean();
  const ids = products.map((product) => product._id);
  const stock = ids.length ? await Insumo.find({ _id: { $in: ids }, restauranteId: req.restauranteId }).lean() : [];
  const balances = new Map(stock.map((row) => [row._id, Number(row.quantidadeBase || 0)]));
  const admin=req.role==='restaurante';
  const origins = admin && ids.length ? await ProdutoOrigem.find({restauranteId:req.restauranteId,produtoId:{$in:ids}}).lean() : [];
  const byProduct=new Map();
  for(const origin of origins){
    const list=byProduct.get(origin.produtoId)||[];
    list.push({documento:origin.documento,codigo:origin.codigo,chaveNfe:origin.chaveNfe,fiscalEntrada:origin.fiscalEntrada||null});
    byProduct.set(origin.produtoId,list);
  }
  res.json(products.map(p=>({...productDto(p,balances.get(p._id),admin),...(admin&&{fornecedores:byProduct.get(p._id)||[]})})));
}

async function saveProduct(req, res) {
  const nome = String(req.body?.nome || '').trim();
  const codigoBarras = String(req.body?.codigoBarras || '').trim();
  const codigoBalanca = String(req.body?.codigoBalanca || '').trim();
  const unidadeVenda = req.body?.unidadeVenda;
  const preco = Number(req.body?.preco);
  if (!nome || nome.length > 150 || !['un', 'kg'].includes(unidadeVenda) ||
      (codigoBarras && !/^\d{4,32}$/.test(codigoBarras)) ||
      (codigoBalanca && (unidadeVenda !== 'kg' || !/^\d{5}$/.test(codigoBalanca))) ||
      !Number.isFinite(preco) || preco <= 0 || preco > 999999.99) {
    return res.status(400).json({ mensagem: 'Confira nome, código de barras, unidade e preço.' });
  }
  const optional = {};
  const limits = { categoria: ['categoriaVarejo', 80], marca: ['marcaVarejo', 80], descricao: ['descricao', 500] };
  for (const [field, [column, max]] of Object.entries(limits)) {
    if (!Object.hasOwn(req.body, field)) continue;
    const value = String(req.body[field] ?? '').trim();
    if (value.length > max) return res.status(400).json({ mensagem: `O campo ${field} aceita até ${max} caracteres.` });
    optional[column] = value || null;
  }
  if (Object.hasOwn(req.body, 'sku')) {
    const sku = String(req.body.sku ?? '').trim().toUpperCase();
    if (sku && !/^[A-Z0-9._\/-]{1,48}$/.test(sku)) {
      return res.status(400).json({ mensagem: 'Informe um SKU de até 48 caracteres, sem espaços.' });
    }
    optional.skuVarejo = sku || null;
  }
  if (Object.hasOwn(req.body, 'custo')) {
    const custo = req.body.custo;
    if (custo !== null && (!Number.isFinite(custo) || custo < 0 || custo > 999999.99)) {
      return res.status(400).json({ mensagem: 'Informe um custo válido.' });
    }
    optional.custoVarejo = custo === null ? null : Math.round(custo * 100) / 100;
  }
  if (Object.hasOwn(req.body, 'estoqueMinimoBase')) {
    const minimum = req.body.estoqueMinimoBase;
    if (!Number.isSafeInteger(minimum) || minimum < 0 || minimum > 100000000) {
      return res.status(400).json({ mensagem: 'Informe um estoque mínimo válido.' });
    }
    optional.estoqueMinimoVarejoBase = minimum;
  }
  const scope = { restaurante: req.restauranteId, unidadeVenda: { $in: ['un', 'kg'] } };
  const fields = { nome, codigoBarras: codigoBarras || null, codigoBalanca: codigoBalanca || null,
    unidadeVenda, preco: Math.round(preco * 100) / 100, ...optional };
  try {
    const dto = await inStoreTransaction(req.restauranteId, async () => {
      const before = req.params.id ? await Produto.findOne({ ...scope, _id: req.params.id }).lean() : null;
      if (req.params.id && !before) return null;
      if(Object.hasOwn(req.body,'fiscal'))fields.fiscalVarejo=cadastroFiscal.fiscalValues(req.body.fiscal,before?.fiscalVarejo||{});
      if(Object.hasOwn(req.body,'detalhes'))fields.detalhesVarejo=cadastroFiscal.detailValues(req.body.detalhes,before?.detalhesVarejo||{});
      const stock = before ? await Insumo.findOne({ _id: before._id, restauranteId: req.restauranteId }).lean() : null;
      if (stock && before.unidadeVenda !== unidadeVenda) {
        throw Object.assign(new Error('Crie outro produto para mudar a unidade de um item com estoque cadastrado.'), { status: 409 });
      }
      const product = before
        ? await Produto.findByIdAndUpdate(before._id, { $set: fields }, { new: true })
        : await Produto.create({ ...fields, restaurante: req.restauranteId, ativoVitrine: false, imprimeNaCozinha: false });
      return productDto(product, Number(stock?.quantidadeBase || 0), true);
    });
    if (!dto) return res.status(404).json({ mensagem: 'Produto não encontrado.' });
    return res.status(req.params.id ? 200 : 201).json(dto);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ mensagem: 'SKU, código de barras ou PLU já cadastrado.' });
    if (error.status) return res.status(error.status).json({ mensagem: error.message });
    throw error;
  }
}

async function saveStock(req, res) {
  try {
    return res.status(201).json(await adjustStock(req.restauranteId, req.body || {}, req.restauranteId));
  } catch (error) {
    if (!error.status) throw error;
    return res.status(error.status).json({ mensagem: error.message, code: error.code });
  }
}

async function saveSale(req, res) {
  try {
    const sale = await checkout(req.restauranteId, req.body || {}, req.operadorVarejo, deviceOf(req), actorOf(req));
    return res.status(sale.repetida ? 200 : 201).json(sale);
  } catch (error) {
    if (!error.status) throw error;
    return res.status(error.status).json({ mensagem: error.message, code: error.code });
  }
}

function cashHandler(run, write = false) {
  return async (req, res) => {
    try {
      const handle = () => run(req.restauranteId, deviceOf(req), actorOf(req), req.body || {}, req);
      return res.json(await (write ? inStoreTransaction(req.restauranteId, handle) : handle()));
    } catch (error) {
      if (!error.status) throw error;
      return res.status(error.status).json({ mensagem: error.message, code: error.code });
    }
  };
}

const cashStatus = cashHandler(cash.cashStatus);
const cashOverview = cashHandler(cash.cashOverview);
const cashHistory = cashHandler(cash.cashHistory);
const registerDesk = cashHandler((store, device, _actor, input) => cash.registerDesk(store, device, input.assumirTurnoAnterior), true);
const replaceDesk = cashHandler((store, device, actor, input) => cash.replaceDesk(store, device, input.caixaId, actor), true);
const cashPolicy = cashHandler((store, _device, _actor, input) => cash.cashPolicy(store, input), true);
const cashAction = (action) => cashHandler((store, device, actor, input) => cash.operateCash(store, device, actor, action, input), true);
const suspend = cashHandler((store, _device, actor, input) => suspendSale(store, actor, input));
const suspended = cashHandler((store, _device, actor) => listSuspended(store, actor));
const findSale = cashHandler((store, _device, actor, _input, req) => searchSale(store, actor, String(req.query.numero || '').trim()));
const refund = cashHandler(refundSale);
const listSuppliers = cashHandler(buying.listSuppliers);
const saveSupplier = cashHandler((store, _device, _actor, input, req) => buying.saveSupplier(store, input, req.params.id));
const receiveStock = cashHandler((store, _device, actor, input) => buying.receiveStock(store, actor, input));
const countOrLoss = cashHandler((store, _device, actor, input) => buying.countOrLoss(store, actor, input));
const inventoryHistory = cashHandler((store, _device, _actor, _input, req) => buying.inventoryHistory(store, req.params.id));
const nfePreview = cashHandler((store, _device, _actor, input) => nfe.preview(store, input));
const nfeConfirm = cashHandler((store, _device, _actor, input) => nfe.confirm(store, input));
const nfeReceivePreview = cashHandler((store, _device, _actor, input) => buying.previewNfeReceipt(store, input));
const nfeReceive = cashHandler((store, _device, actor, input, req) => {
  if (!req.is('multipart/form-data')) return buying.receiveNfe(store, actor, input);
  let receipt;
  try { receipt = JSON.parse(input.recebimento); }
  catch { throw Object.assign(new Error('Dados do recebimento inválidos.'), { status: 400 }); }
  if (!req.file?.buffer) throw Object.assign(new Error('Inclua o XML original.'), { status: 400 });
  return buying.receiveNfe(store, actor, receipt, req.file.buffer);
});

async function finance(req, res) {
  const start = String(req.query.inicio || '');
  const end = String(req.query.fim || '');
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
  if (!isDate(start) || !isDate(end) || end < start) {
    return res.status(400).json({ mensagem: 'Informe um período válido.' });
  }
  const params = [req.restauranteId, start, end];
  const [totals] = await pool.execute(
    `SELECT m.formaPagamento, COUNT(DISTINCT CASE WHEN m.tipo='venda' THEN m.pedidoId END) AS vendas,
            SUM(CASE WHEN m.tipo='estorno' THEN -m.valor ELSE m.valor END) AS total
       FROM caixa_movimentos m INNER JOIN caixa_sessoes c ON c.id=m.caixaSessaoId
       WHERE m.restauranteId=? AND m.origem='varejo' AND m.tipo IN ('venda','estorno')
         AND c.dataOperacional BETWEEN ? AND ? GROUP BY m.formaPagamento`, params
  );
  const [recent] = await pool.execute(
    `SELECT id FROM pedidos WHERE restaurante=? AND origem='varejo' AND statusPagamento='pago'
       AND dataOperacional BETWEEN ? AND ? ORDER BY pagoEm DESC, id DESC LIMIT 100`, params
  );
  const orders = recent.length ? await Pedido.find({ _id: { $in: recent.map((row) => row.id) }, restaurante: req.restauranteId }).lean() : [];
  const byId = Object.fromEntries(orders.map((order) => [order._id, receipt(order)]));
  const [closed] = await pool.execute(
    `SELECT c.id, COALESCE(v.numero, 0) AS numero, c.operadorNome, c.dataOperacional, c.fechadoEm,
            c.totalVendas, c.totalSangrias, c.totalSuprimentos, c.totalEsperadoDinheiro, c.saldoFinalInformado,
            c.saldoFinalInformado - c.totalEsperadoDinheiro AS diferenca
       FROM caixa_sessoes c LEFT JOIN varejo_caixas v ON v.id=c.varejoCaixaId
       WHERE c.restauranteId=? AND c.dataOperacional BETWEEN ? AND ? AND c.status='fechado'
       ORDER BY c.fechadoEm DESC, c.id DESC LIMIT 200`, params
  );
  const [summary] = await pool.execute(
    `SELECT COALESCE(v.numero, 0) AS numero, c.operadorNome, COUNT(*) AS turnos,
            SUM(c.totalVendas) AS totalVendas, SUM(c.totalSangrias) AS sangrias, SUM(c.totalSuprimentos) AS suprimentos,
            SUM(c.saldoFinalInformado - c.totalEsperadoDinheiro) AS diferenca
       FROM caixa_sessoes c LEFT JOIN varejo_caixas v ON v.id=c.varejoCaixaId
       WHERE c.restauranteId=? AND c.dataOperacional BETWEEN ? AND ? AND c.status='fechado'
       GROUP BY v.numero, c.operadorId, c.operadorNome ORDER BY numero, c.operadorNome`, params
  );
  return res.json({ formas: totals, vendas: recent.map(({ id }) => byId[id]).filter(Boolean), fechamentos: closed, caixas: summary });
}

async function listUsers(req, res) {
  const users = await VarejoUsuario.find({ restauranteId: req.restauranteId }).select('nome email ativo').lean();
  return res.json(users.map(({ _id: id, nome, email, ativo }) => ({ id, nome, email, ativo })));
}

async function saveUser(req, res) {
  const nome = String(req.body?.nome || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const senha = req.body?.senha;
  if (!nome || nome.length > 120 || email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof senha !== 'string' || senha.length < 10 || Buffer.byteLength(senha, 'utf8') > 72) {
    return res.status(400).json({ mensagem: 'Informe nome, e-mail e senha de 10 a 72 bytes.' });
  }
  if (await Restaurante.findOne({ email })) return res.status(409).json({ mensagem: 'Este e-mail já está em uso.' });
  try {
    const user = await VarejoUsuario.create({ nome, email, senha: await bcrypt.hash(senha, 10), restauranteId: req.restauranteId });
    return res.status(201).json({ id: user._id, nome, email, ativo: true });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ mensagem: 'Este e-mail já está em uso.' });
    throw error;
  }
}

async function setUserActive(req, res) {
  if (typeof req.body?.ativo !== 'boolean') return res.status(400).json({ mensagem: 'Status inválido.' });
  const user = await VarejoUsuario.findOneAndUpdate({ _id: req.params.id, restauranteId: req.restauranteId },
    { $set: { ativo: req.body.ativo } }, { new: true });
  if (!user) return res.status(404).json({ mensagem: 'Usuário não encontrado.' });
  return res.json({ id: user._id, nome: user.nome, email: user.email, ativo: user.ativo });
}

module.exports = { activate, allowTerminal, requireRetail, requireRetailAdmin, listProducts, saveProduct,
  saveStock, saveSale, cashStatus, cashOverview, cashHistory, registerDesk, cashAction, finance, listUsers, saveUser, setUserActive,
  suspend, suspended, findSale, refund, replaceDesk, cashPolicy,
  listSuppliers, saveSupplier, receiveStock, countOrLoss, inventoryHistory, nfePreview, nfeConfirm, nfeReceivePreview, nfeReceive };
