const { createHash } = require('node:crypto');

function issue(message, status = 502) {
  return Object.assign(new Error(message), { status });
}

function mgvConfig(store) {
  if (process.env.MV_MGV_MODO === 'simulacao') {
    return { origem: 'simulacao', departamento: 1, loja: 1, key: 'simulacao:' + store };
  }
  if (process.env.MV_MGV_MODO !== 'homologacao' || process.env.MV_MGV_EMPRESA !== store) return null;
  const { MV_MGV_URL, MV_MGV_CHAVE } = process.env;
  const loja = Number(process.env.MV_MGV_LOJA);
  const departamento = Number(process.env.MV_MGV_DEPTO);
  let url;
  try { url = new URL(MV_MGV_URL); } catch { throw issue('Configure o endereço REST do MGV6 no servidor.', 503); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      !/\/REST\/?$/i.test(url.pathname) || !MV_MGV_CHAVE || MV_MGV_CHAVE.length > 10 ||
      !Number.isInteger(loja) || loja < 1 || !Number.isInteger(departamento) || departamento < 1 || departamento > 99) {
    throw issue('Confira endereço REST, palavra-chave, loja e departamento de teste do MGV6.', 503);
  }
  const key = createHash('sha256').update(url.href.replace(/\/$/, '') + ':' + loja + ':' + departamento).digest('hex');
  return { origem: 'homologacao', departamento, loja, url, palavraChave: MV_MGV_CHAVE, key };
}

function mgvClient({ url, loja, palavraChave }, transport = fetch) {
  return async (method, body) => {
    const target = new URL(url.href.replace(/\/$/, '') + '/' + method);
    if (!body) target.search = new URLSearchParams({ loja, palavraChave });
    let response;
    try {
      response = await transport(target, {
        method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: body ? { Accept: 'application/json', 'Content-Type': 'application/json' } : { Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      return data && Object.hasOwn(data, method + 'Result') &&
        Object.keys(data).length === 1 ? data[method + 'Result'] : data;
    } catch {
      throw issue('O Web Service do MGV6 não respondeu no formato esperado (' + method + ').');
    }
  };
}

function listResult(payload, method, field) {
  if (Array.isArray(payload)) return payload;
  if (payload && !payload.retorno && !payload.erro && !payload[method + 'Result']?.Msg) {
    const rows = payload[field] ?? payload[method + 'Result'];
    if (Array.isArray(rows)) return rows;
  }
  throw issue('Não foi possível consultar o MGV6 (' + method + '). Confira a loja e a palavra-chave.');
}

async function scaleDetails(call) {
  return listResult(await call('ExportaDetalhesBalancas'), 'ExportaDetalhesBalancas', 'detalhesDaBalanca')
    .filter(row => Number.isInteger(row.Codigo) && row.Codigo >= 1 && row.Codigo <= 64);
}

function belongsTo(row, department) {
  return row.DeptoCodigo === department || row.DeptosAssociados?.includes(department);
}

function itemFromProduct(product, department) {
  const plu = String(product.codigoBalanca ?? '');
  const name = String(product.nome ?? '').replace(/\s+/g, ' ').trim();
  const price = Number(product.preco);
  if (!/^\d{5}$/.test(plu) || Number(plu) < 1 || !name || !Number.isFinite(price) || price <= 0 || price > 9999.99) {
    throw issue('Revise o PLU e o preço de ' + (name || 'um dos produtos') + ' antes de enviar.', 400);
  }
  const letters = [...name];
  return { Codigo: plu, CodDepartamento: department, TipoVendaInt: 0, DiasValidade: 0, Ativo: true,
    Preco: price, Descritivo1aLinha: letters.slice(0, 25).join('').trim(),
    Descritivo2aLinha: letters.slice(25, 50).join('').trim() };
}

function checkedImport(data, stage) {
  const entries = Array.isArray(data) ? data : data === null ? [] : [data];
  if (entries.some(entry => !entry || typeof entry !== 'object' ||
      entry.Importado === false || entry.Msg || Number(entry.Codigo) < 0)) {
    throw issue('O MGV6 retornou erro ou alerta em ' + stage + '. Confira o registro de importação no MGV6.');
  }
}

async function exportItems(call) {
  return listResult(await call('ExportaItem'), 'ExportaItem', 'itens');
}

async function verifyCatalog(call, config, products) {
  const imported = await exportItems(call);
  const items = new Map(imported.filter(item => item.CodDepartamento === config.departamento)
    .map(item => [Number(item.Codigo), item]));
  for (const product of products) {
    const expected = itemFromProduct(product, config.departamento);
    const current = items.get(Number(expected.Codigo));
    if (!current || current.TipoVendaInt !== 0 || current.Ativo === false ||
        Number(current.Preco) !== expected.Preco ||
        String(current.Descritivo1aLinha ?? '').trim() !== expected.Descritivo1aLinha ||
        String(current.Descritivo2aLinha ?? '').trim() !== expected.Descritivo2aLinha) return false;
  }
  return true;
}

async function sendCatalog(call, config, products, targetCodes) {
  const existing = await exportItems(call);
  const items = products.map(product => {
    const incoming = itemFromProduct(product, config.departamento);
    const matches = existing.filter(row => Number(row.Codigo) === Number(incoming.Codigo));
    if (matches.length > 1 || matches.some(row => row.CodDepartamento !== config.departamento || row.TipoVendaInt !== 0)) {
      throw issue('O PLU ' + incoming.Codigo + ' já pertence a outro cadastro no MGV6. Revise o vínculo antes de enviar.', 409);
    }
    const previous = matches[0];
    if (!previous) return incoming;
    return { ...previous, ...incoming, DiasValidade: previous.DiasValidade };
  });

  const started = await call('IniciaImportacao', {
    loja: config.loja, palavraChave: config.palavraChave, quantidadeDeArquivos: 1, tipoDeImportacao: 1,
  });
  const numeroDaImportacao = Number(started?.Codigo);
  if (!Number.isInteger(numeroDaImportacao) || numeroDaImportacao <= 0) {
    throw issue('O MGV6 não iniciou a importação. Confira o serviço de Carga Remota.');
  }
  let finalizing = false;
  try {
    checkedImport(started, 'IniciaImportacao');
    checkedImport(await call('ImportaItem', { numeroDaImportacao, itens: items }), 'ImportaItem');
    // Complete item data also reaches a scale that missed a previous load.
    checkedImport(await call('SolicitaCargaNaBalanca', {
      numeroDaImportacao,
      solicitacaoCarga: {
        Balancas: targetCodes,
        OpcoesDeComunicacao: [{ OpcoesComunicacaoInt: 1, Simultaneidade: false, TipoDeDadoInt: 3 }],
      },
    }), 'SolicitaCargaNaBalanca');
    finalizing = true;
    checkedImport(await call('FinalizaImportacao', { numeroDaImportacao }), 'FinalizaImportacao');
  } catch (error) {
    if (!finalizing) await call('CancelaImportacao', { numeroDaImportacao }).catch(() => {});
    throw error;
  }
}

function updateScale(previous, current) {
  if (previous.status === 'recebida') return previous;
  if (!current) return { ...previous, status: 'sem_retorno' };
  const version = current.NumeroCargaPrograma;
  const applied = current.NumeroCargaBalanca;
  const { versaoAnterior, cargaAnterior } = previous;
  const expected = previous.cargaEsperada;
  let status = 'aguardando';
  if (current.EstadoAtual === 3) status = 'falha_comunicacao';
  else if (current.EstadoAtual === 4 || current.Ativa === false) status = 'desativada';
  else if (expected && current.EstadoAtual === 1 && applied === expected && version === expected && applied !== cargaAnterior) {
    status = 'recebida';
  } else if (Number.isInteger(version) && (expected ? version > expected : version !== versaoAnterior)) {
    status = 'inconclusiva';
  }
  return { ...previous, status, ultimaCarga: Number.isInteger(applied) ? applied : null };
}

module.exports = { mgvConfig, mgvClient, scaleDetails, belongsTo, itemFromProduct, sendCatalog, verifyCatalog, updateScale, issue };
