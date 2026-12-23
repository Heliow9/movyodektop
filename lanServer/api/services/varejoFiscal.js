const { createHash } = require('node:crypto');
const { pool } = require('../db/mysql');
const Document = require('../models/VarejoFiscalDocumento');
const Pedido = require('../models/Pedido');
const Produto = require('../models/Produto');
const { inStoreTransaction } = require('./varejoService');
const { formatOperationalDateISO } = require('../utils/operationalDateTime');
const { inspectFiscalXml, validKey } = require('./varejoFiscalXml');
const { focusClient, focusPayload, taxFields } = require('./varejoFocusNfce');
const { restaurantFiscalOrder } = require('./restauranteFiscalVenda');
const { smartIssuer, smartXml, smartClient } = require('./restauranteSmartDfe');
const smartConfig = require('./restauranteSmartDfeConfig');

const fail = (status, message) => Object.assign(new Error(message), { status });
const id = /^[a-f\d]{24}$/i;
const stamp = () => formatOperationalDateISO().slice(0, 7);
const keyFor = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
const safeStatus = new Set(['processando_autorizacao', 'autorizado', 'erro_autorizacao']);

async function configuration(store, origin) {
  if (origin === 'balcao') {
    try {
      const saved = await smartConfig.load(store);
      if (saved) return saved.token
        ? { ...saved, provider:'smartdfe', mode:'homologacao', cnpj:saved.issuer.cnpj }
        : { provider:'smartdfe', mode:process.env.MV_FISCAL_SIMULAR === '1' ? 'simulacao' : 'desabilitado',
            warning:'Cadastre o token SmartDFe de homologação para transmitir a NFC-e.' };
    } catch (error) {
      if (!error.status) throw error;
      return { provider:'smartdfe', mode:'desabilitado', warning:error.message };
    }
  }
  if (origin === 'balcao' && process.env.MV_FISCAL_SMARTDFE_LOJA === store) {
    const token = process.env.MV_FISCAL_SMARTDFE_TOKEN?.trim();
    if (!token) return { provider: 'smartdfe', mode: process.env.MV_FISCAL_SIMULAR === '1' ? 'simulacao' : 'desabilitado' };
    let issuer;
    try {
      issuer = smartIssuer(JSON.parse(process.env.MV_FISCAL_SMARTDFE_EMITENTE || '{}'), process.env.MV_FISCAL_SMARTDFE_SERIE);
    } catch (error) {
      return { provider: 'smartdfe', mode: 'desabilitado',
        warning: error.status ? error.message : 'Confira o JSON do emitente SmartDFe no servidor.' };
    }
    return { provider: 'smartdfe', mode: 'homologacao', cnpj: issuer.cnpj, token, issuer };
  }
  if(origin==='varejo'){
    const cfg=await require('./varejoCadastroFiscal').configuration(store);
    if(cfg.regime && cfg.regime!=='simples')return {mode:'desabilitado',warning:'O cadastro fiscal está disponível. A emissão deste regime ainda precisa de homologação.'};
  }
  const provider = process.env.MV_FISCAL_ELGIN_TOKEN ? 'elgin' : 'focus';
  const prefix = provider === 'elgin' ? 'MV_FISCAL_ELGIN_' : 'MV_FISCAL_FOCUS_';
  const token = process.env[prefix + 'TOKEN']?.trim();
  const cnpj = process.env[prefix + 'CNPJ']?.trim();
  if (store === process.env[prefix + 'LOJA'] && process.env[prefix + 'CRT'] === '1' && token && /^\d{14}$/.test(cnpj)) {
    return { mode: 'homologacao', provider, cnpj, token };
  }
  if (process.env.MV_FISCAL_SIMULAR === '1') return { mode: 'simulacao' };
  return { mode: 'desabilitado' };
}

function checkMonth(month) {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) throw fail(400, 'Informe o mês de referência.');
  return month;
}

function publicDocument(row) {
  const { _id: id, vendaId, tipo, ambiente, status, competencia, chave, emitente, numero, valor, mensagem } = row;
  return { id, vendaId, tipo, ambiente, status, competencia, chave, emitente, numero, valor, mensagem, xmlDisponivel: Boolean(row.xmlBase64) };
}

async function archiveIncoming(store, bytes, expectedKey) {
  const info = inspectFiscalXml(bytes, '55');
  if (expectedKey && expectedKey !== info.chave) throw fail(400, 'A chave do XML difere da nota do recebimento.');
  const reference = keyFor(store, 'entrada', info.chave, info.test);
  const environment = info.test ? 'homologacao' : 'origem';
  return inStoreTransaction(store, async () => {
    const existing = await Document.findById(reference).lean();
    if (existing && (existing.status === 'com_protocolo' || !info.autorizado)) {
      return { ...publicDocument(existing), repetido: true };
    }
    const fields = { ...(existing ? {} : { _id: reference, restauranteId: store, referencia: reference, tipo: 'entrada' }),
      ambiente: environment, status: info.autorizado ? 'com_protocolo' : 'sem_protocolo',
      competencia: info.competencia, chave: info.chave, numero: info.numero, emitente: info.emitente,
      valor: info.valor, xmlBase64: bytes.toString('base64') };
    if (existing) await Document.findByIdAndUpdate(reference, { $set: fields });
    else await Document.create(fields);
    return publicDocument({ _id: reference, tipo: 'entrada', ...fields });
  });
}

async function fiscalDashboard(store, month, origin = 'varejo') {
  checkMonth(month);
  const cfg = await require("./varejoSmartDFeNative").configuration(store, origin);
  const [documentsResult, salesResult, summaryResult] = await Promise.all([
    pool.execute(`SELECT id AS _id, vendaId, tipo, ambiente, status, competencia, chave, emitente, numero, valor, mensagem,
      xmlBase64 IS NOT NULL AS temXml FROM varejo_fiscal_documentos WHERE restauranteId=? AND competencia=?
      ORDER BY created_at DESC, id DESC LIMIT 200`, [store, month]),
    pool.execute(`SELECT p.id, p.numeroPedido AS numero, COALESCE(p.pagoEm,p.fechadoEm,p.criadoEm) AS data,
       COALESCE(NULLIF(p.total,0),p.valorPago,0) AS total, p.formaPagamento,
       d.status, d.provedor, d.ambiente, d.competencia AS competenciaFiscal
       FROM pedidos p LEFT JOIN varejo_fiscal_documentos d ON d.restauranteId=p.restaurante AND d.vendaId=p.id AND d.ambiente=?
       WHERE p.restaurante=? AND p.origem=? AND (p.statusPagamento='pago' OR (p.origem='balcao' AND p.statusPagamento='a_receber' AND JSON_EXTRACT(p.pagamento,'$.contaReceberId') IS NOT NULL))
       AND (p.status IS NULL OR p.status NOT IN ('cancelado','cancelada'))
       AND COALESCE(NULLIF(LEFT(p.dataOperacional,7),''),DATE_FORMAT(COALESCE(p.pagoEm,p.fechadoEm,p.criadoEm),'%Y-%m'))=?
       ORDER BY COALESCE(p.pagoEm,p.fechadoEm,p.criadoEm) DESC, p.id DESC LIMIT 200`, [cfg.mode, store, origin, month]),
    pool.execute(`SELECT COUNT(*) AS vendas, COALESCE(SUM(COALESCE(NULLIF(total,0),valorPago,0)),0) AS total,
      COUNT(CASE WHEN NOT EXISTS (SELECT 1 FROM varejo_fiscal_documentos d WHERE d.restauranteId=p.restaurante
        AND d.vendaId=p.id AND d.ambiente=? AND d.status='autorizada') THEN 1 END) AS semAutorizacao
      FROM pedidos p WHERE restaurante=? AND origem=? AND (statusPagamento='pago' OR (p.origem='balcao' AND p.statusPagamento='a_receber' AND JSON_EXTRACT(p.pagamento,'$.contaReceberId') IS NOT NULL))
      AND (p.status IS NULL OR p.status NOT IN ('cancelado','cancelada'))
      AND COALESCE(NULLIF(LEFT(p.dataOperacional,7),''),DATE_FORMAT(COALESCE(p.pagoEm,p.fechadoEm,p.criadoEm),'%Y-%m'))=?`, [cfg.mode, store, origin, month]),
  ]);
  return { ambiente: cfg.mode, provedor: cfg.provider, aviso: cfg.warning, resumo: summaryResult[0][0],
    documentos: documentsResult[0].map((row) => publicDocument({ ...row, xmlBase64: row.temXml })), vendas: salesResult[0] };
}

async function catalogFiscal(store, origin = 'varejo') {
  const rows = await Produto.find({ restaurante: store, ativo: true,
    ...(origin === 'varejo' && { unidadeVenda: { $in: ['kg', 'un'] } }) })
    .select('nome fiscalVarejo').sort({ nome: 1 }).lean();
  return rows.map((row) => ({ id: row._id, nome: row.nome, fiscal: row.fiscalVarejo }));
}

async function setProductTax(store, productId, input, origin = 'varejo') {
  return inStoreTransaction(store, async () => {
    const scope={_id:productId,restaurante:store,ativo:true,...(origin==='varejo'&&{unidadeVenda:{$in:['kg','un']}})};
    const current=await Produto.findOne(scope).lean();
    if(!current)throw fail(404,'Produto da loja não encontrado.');
    const fields=require('./varejoCadastroFiscal').fiscalValues(input,current.fiscalVarejo||{});
    const updated=await Produto.findOneAndUpdate(scope,{$set:{fiscalVarejo:fields}},{new:true});
    if (!updated) throw fail(404, 'Produto da loja não encontrado.');
    return { id: updated._id, nome: updated.nome, fiscal: updated.fiscalVarejo };
  });
}

async function issue(store, saleId, action, adapters = {}, origin = 'varejo') {
  if (!id.test(saleId)) throw fail(400, 'Venda inválida.');
  const cfg = await (adapters.configuration || configuration)(store, origin);
  const provider = cfg.provider || 'focus';
  if (cfg.mode === 'desabilitado') throw fail(409, cfg.warning || 'Configure a conta de homologação fiscal no servidor da loja.');
  const ref = keyFor(store, 'saida', saleId, cfg.mode);
  const claim = await inStoreTransaction(store, async () => {
    const sale = await Pedido.findOne({ _id: saleId, restaurante: store, origem: origin, statusPagamento: 'pago' }).lean();
    if (!sale) throw fail(404, 'Venda paga não encontrada neste segmento.');
    const current = await Document.findById(ref).lean();
    if (current && cfg.mode === 'homologacao' && (current.provedor || 'focus') !== provider) {
      throw fail(409, 'Esta venda já tem referência no provedor anterior. Consulte no mesmo provedor.');
    }
    if (current?.payload?.emitenteCnpj && provider === 'smartdfe' &&
        (current.payload.emitenteCnpj !== cfg.cnpj || current.payload.serie !== cfg.issuer?.serie)) {
      throw fail(409, 'Esta venda já tem tentativa em outra empresa ou série SmartDFe. Confira o documento original.');
    }
    if (current && (cfg.mode === 'simulacao' || (current.xmlBase64 && (provider !== 'smartdfe' || current.danfeBase64)) ||
        new Date(current.envioAte).getTime() > Date.now())) {
      return { done: current };
    }
    if (action === 'consultar' && !current) throw fail(404, 'A venda ainda não tem uma tentativa de emissão.');
    if (action === 'emitir' && (['cancelado', 'cancelada'].includes(sale.status) || Number(sale.valorCancelado) > 0 ||
        Number(sale.estornoValor) > 0 || sale.itensCancelados?.length)) {
      throw fail(409, 'A venda tem cancelamento ou estorno registrado. Confira o documento com o responsável fiscal.');
    }
    if (!current && sale.pagamento?.devolvidoCentavos) throw fail(409, 'A venda tem devolução registrada. Confira o documento com o responsável fiscal.');
    const fetchOnly = Boolean(current);
    const replacePayload = !current || (action === 'emitir' && current.status === 'rejeitada');
    let payload = current?.payload;
    if (cfg.mode === 'homologacao' && replacePayload) {
      const products = await Produto.find({ restaurante: store, _id: { $in: sale.itens.map((item) => item.produtoId) } }).lean();
      const now = new Date();
      const data = focusPayload(origin === 'balcao' ? restaurantFiscalOrder(sale) : sale,
        new Map(products.map((product) => [product._id, product])), cfg.cnpj, now);
      payload = provider === 'smartdfe' ? { xml: smartXml(data, cfg.issuer, now, ref),
        emitenteCnpj:cfg.cnpj, serie:cfg.issuer.serie } : data;
    }
    const fields = { status: cfg.mode === 'simulacao' ? 'simulada' : (current?.status || 'pendente'),
      envioAte: cfg.mode === 'simulacao' ? null : new Date(Date.now() + 45000), payload };
    const row = current ? await Document.findByIdAndUpdate(ref, { $set: fields }, { new: true }) : await Document.create({
      _id: ref, restauranteId: store, vendaId: saleId, tipo: 'saida', ambiente: cfg.mode, competencia: stamp(),
      ...(cfg.mode === 'homologacao' && { provedor: provider }),
      referencia: 'mv-' + ref, numero: '', valor: Number(sale.total) > 0 ? sale.total : sale.valorPago, ...fields,
      ...(cfg.mode === 'simulacao' && { mensagem: 'Simulação local. Nenhum documento foi enviado à SEFAZ.' }),
    });
    return cfg.mode === 'simulacao' ? { done: row } : { row, fetchOnly, replacePayload };
  });
  if (claim.done) return publicDocument(claim.done);
  const { row, fetchOnly, replacePayload } = claim;
  const client = adapters.client || (provider === 'smartdfe' ? smartClient(cfg.token) : focusClient(cfg.token, provider));
  let update = { envioAte: null };
  try {
    let response = fetchOnly ? await client.get(row.referencia) : null;
    const notFound = response?.status === 404;
    const rejected = response?.data?.status === 'erro_autorizacao';
    if (action === 'emitir' && (!response || (notFound && !row.xmlBase64) ||
        (rejected && replacePayload && ['focus','smartdfe'].includes(provider)))) {
      const body = provider === 'smartdfe' ? row.payload.xml : { ...row.payload, data_emissao: new Date().toISOString() };
      response = await client.post(row.referencia, body);
    }
    if (response.status >= 500 || response.status === 429) throw new Error('Temporariamente indisponível');
    const data = response.data;
    if (row.status === 'autorizada' && data.status !== 'autorizado') {
      update = { ...update, mensagem: 'Autorização preservada. Retorno dos arquivos ainda indisponível.' };
    } else if (response.status >= 400 && !safeStatus.has(data.status)) {
      update = { ...update, status: response.status === 404 ? 'pendente' : 'rejeitada',
        mensagem: String(data.mensagem || 'A solicitação fiscal ainda não foi aceita.').slice(0, 500) };
    } else if (data.status === 'autorizado') {
      const key = data.chave_nfe?.replace(/^NFe/, '');
      if (provider === 'smartdfe' && (!validKey(key, '65') || key.slice(6,20) !== cfg.cnpj)) {
        throw new Error('Chave SmartDFe divergente.');
      }
      update = { ...update, status: 'autorizada', chave: key,
        numero: String(data.numero || ''), mensagem: 'Autorizada em homologação. XML aguardando armazenamento.' };
      try {
        const xml = provider === 'smartdfe' ? data.xml : await client.xml(data.caminho_xml_nota_fiscal);
        const info = inspectFiscalXml(xml, '65');
        if (!info.test || !info.autorizado || info.chave !== update.chave || info.documento !== cfg.cnpj ||
            Math.round(info.valor * 100) !== Math.round(Number(row.valor) * 100)) throw new Error('XML divergente');
        update = { ...update, competencia: info.competencia, xmlBase64: xml.toString('base64'), mensagem: null,
          ...(provider === 'smartdfe' && data.pdf && { danfeBase64: data.pdf.toString('base64') }) };
      } catch {
        // A autorização só é enviada uma vez. Uma próxima consulta pode recuperar o XML.
      }
    } else if (data.status === 'erro_autorizacao') {
      update = { ...update, status: 'rejeitada',
        mensagem: String(data.mensagem_sefaz || data.mensagem || 'Rejeitada em homologação.').slice(0, 500) };
    } else {
      update = { ...update, status: 'processando', mensagem: 'Aguardando retorno da homologação.' };
    }
  } catch {
    update = { ...update, status: row.status === 'autorizada' ? row.status : 'pendente',
      mensagem: 'Serviço de homologação indisponível. Consulte novamente antes de reenviar.' };
  }
  const saved = await Document.findByIdAndUpdate(ref, { $set: update }, { new: true });
  return publicDocument(saved);
}

async function downloadXml(store, documentId) {
  const row = await Document.findOne({ _id: documentId, restauranteId: store }).lean();
  if (!row?.xmlBase64) throw fail(404, 'XML indisponível.');
  return { bytes: Buffer.from(row.xmlBase64, 'base64'), name: `${row.chave}.xml` };
}

async function downloadDanfe(store, documentId) {
  const row = await Document.findOne({ _id: documentId, restauranteId: store, tipo: 'saida',
    status: { $in:['autorizada','contingencia'] } }).lean();
  if (!row?.xmlBase64) throw fail(404, 'DANFE indisponível. Consulte a autorização e o XML.');
  if (['smartdfe','native'].includes(row.provedor)) {
    if (!row.danfeBase64) throw fail(404, 'DANFE ainda indisponível. Consulte a emissão novamente.');
    return { bytes: Buffer.from(row.danfeBase64, 'base64'), name: `DANFE-${row.chave}.pdf` };
  }
  const cfg = await configuration(store);
  if (cfg.mode !== 'homologacao' || cfg.provider !== (row.provedor || 'focus')) {
    throw fail(409, 'Configure a credencial de homologação usada na emissão.');
  }
  try {
    const bytes = await focusClient(cfg.token, cfg.provider).danfe(row.chave);
    return { bytes, name: `DANFE-${row.chave}.pdf` };
  } catch {
    throw fail(502, 'O provedor ainda não disponibilizou o DANFE.');
  }
}

module.exports = { checkMonth, fiscalDashboard, archiveIncoming, downloadXml, downloadDanfe, catalogFiscal, setProductTax, issue };
