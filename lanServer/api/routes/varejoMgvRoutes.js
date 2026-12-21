const { Router } = require('express');
const { setTimeout: delay } = require('node:timers/promises');
const { createHash } = require('node:crypto');
const Produto = require('../models/Produto');
const Carga = require('../models/VarejoCargaBalanca');
const { pool } = require('../db/mysql');
const { withMysqlConnection } = require('../db/transactionContext');
const { mgvConfig, mgvClient, scaleDetails, belongsTo, itemFromProduct, sendCatalog, verifyCatalog, updateScale, issue } = require('../services/varejoMgv');
const { simulator } = require('../services/varejoMgvSimulador');

const router = Router();
const route = handler => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    res.status(error.status || 500).json({ mensagem: error.status ? error.message : 'Não foi possível salvar ou consultar a carga.' });
  }
};
const connection = config => config.origem === 'simulacao' ? simulator(config.key) : mgvClient(config);
const originOf = config => createHash('sha256').update(config.key).digest('hex');
const publicScale = row => ({
  codigo: row.Codigo, modelo: row.Modelo, nome: row.Observacao, ip: row.EnderecoIP,
  ativa: row.Ativa === true, estado: row.EstadoAtual,
});

async function catalog(store) {
  const products = await Produto.find({ restaurante: store, ativo: true, unidadeVenda: 'kg' }).sort({ nome: 1 }).lean();
  return products.filter(product => /^\d{5}$/.test(product.codigoBalanca ?? '') && Number(product.codigoBalanca) > 0)
    .map(product => ({ id: product._id, nome: product.nome, codigoBalanca: product.codigoBalanca, preco: product.preco }));
}

function getConfig(req) {
  const config = mgvConfig(req.restauranteId);
  if (!config) throw issue('A integração Toledo MGV6 ainda não está habilitada neste servidor.', 503);
  return config;
}

async function serialize(config, action) {
  const lock = 'mv-mgv:' + createHash('sha256').update(config.url?.origin ?? config.key).digest('hex').slice(0, 48);
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [[result]] = await conn.query('SELECT GET_LOCK(?, 0) AS acquired', [lock]);
    locked = result.acquired === 1;
    if (!locked) throw issue('Há outra operação no MGV6. Aguarde e consulte as cargas.', 409);
    return await withMysqlConnection(conn, action);
  } finally {
    if (locked) {
      try { await conn.query('SELECT RELEASE_LOCK(?)', [lock]); }
      catch { conn.destroy(); }
    }
    conn.release();
  }
}

router.get('/', route(async (req, res) => {
  const config = mgvConfig(req.restauranteId);
  if (!config) return res.json({ modo: 'desativado' });
  const filter = { restauranteId: req.restauranteId, origem: originOf(config) };
  const [products, history] = await Promise.all([
    catalog(req.restauranteId), Carga.find(filter).sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  let balancas = [];
  let aviso;
  try {
    balancas = (await scaleDetails(connection(config))).filter(row => belongsTo(row, config.departamento)).map(publicScale);
  } catch (error) {
    aviso = error.message;
  }
  res.json({ modo: config.origem, loja: config.loja, departamento: config.departamento, produtos: products, balancas, cargas: history, aviso });
}));

router.post('/cargas', route(async (req, res) => {
  const config = getConfig(req);
  const { produtos, balancas } = req.body ?? {};
  if (!Array.isArray(produtos) || !produtos.length || produtos.length > 1000 ||
      produtos.some(id => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) ||
      !Array.isArray(balancas) || !balancas.length || balancas.length > 64 ||
      balancas.some(id => !Number.isInteger(id) || id < 1 || id > 64)) {
    throw issue('Selecione os produtos e as balanças da carga.', 400);
  }

  const carga = await serialize(config, async () => {
    const call = connection(config);
    const selected = new Set(produtos);
    const items = (await catalog(req.restauranteId)).filter(product => selected.has(product.id));
    if (items.length !== selected.size) throw issue('O catálogo mudou. Atualize a lista e selecione os produtos novamente.', 409);
    for (const item of items) itemFromProduct(item, config.departamento);
    const codes = [...new Set(balancas)];
    const before = new Map((await scaleDetails(call)).map(row => [row.Codigo, row]));
    const targets = codes.map(code => {
      const row = before.get(code);
      if (!row || row.Ativa !== true || !belongsTo(row, config.departamento)) {
        throw issue('A balança ' + code + ' não está ativa no departamento selecionado.', 409);
      }
      return {
        ...publicScale(row), versaoAnterior: row.NumeroCargaPrograma, cargaAnterior: row.NumeroCargaBalanca,
        status: 'enviando',
      };
    });
    const record = await Carga.create({ restauranteId: req.restauranteId, origem: originOf(config), produtos: items, balancas: targets });
    let rows = targets;
    let mensagem = null;
    try {
      await sendCatalog(call, config, items, codes);
      if (!await verifyCatalog(call, config, items)) {
        throw issue('O MGV6 devolveu um catálogo diferente da carga. Confira os campos ignorados na importação e o cadastro do PLU.');
      }
      rows = targets.map(target => ({ ...target, status: 'aguardando' }));
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await delay(700);
        const readings = new Map((await scaleDetails(call)).map(row => [row.Codigo, row]));
        rows = rows.map(target => {
          const current = readings.get(target.codigo);
          const version = current?.NumeroCargaPrograma;
          if (target.cargaEsperada || !Number.isInteger(version) || version <= 0 || version === target.versaoAnterior) {
            return updateScale(target, current);
          }
          return updateScale({ ...target, cargaEsperada: version }, current);
        });
        if (rows.every(target => target.cargaEsperada)) break;
      }
      rows = rows.map(target => target.cargaEsperada ? target : { ...target, status: 'inconclusiva' });
    } catch (error) {
      rows = rows.map(target => target.status === 'recebida' ? target : { ...target, status: 'inconclusiva' });
      mensagem = error.status ? error.message : 'O retorno da carga ficou incompleto. Confira no MGV6 antes de reenviar.';
    }
    return Carga.findByIdAndUpdate(record._id, { $set: { balancas: rows, mensagem } }, { new: true });
  });
  res.status(201).json(carga);
}));

router.post('/cargas/:id/status', route(async (req, res) => {
  const config = getConfig(req);
  const carga = await serialize(config, async () => {
    const filter = { _id: req.params.id, restauranteId: req.restauranteId, origem: originOf(config) };
    const job = await Carga.findOne(filter).lean();
    if (!job) throw issue('Carga não encontrada.', 404);
    if (!job.balancas.some(target => target.cargaEsperada && target.status !== 'recebida')) return job;
    const readings = new Map((await scaleDetails(connection(config))).map(row => [row.Codigo, row]));
    const targets = job.balancas.map(target => target.cargaEsperada ? updateScale(target, readings.get(target.codigo)) : target);
    return Carga.findByIdAndUpdate(job._id, { $set: { balancas: targets } }, { new: true });
  });
  res.json(carga);
}));

module.exports = router;
