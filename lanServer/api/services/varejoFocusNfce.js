const sandbox = { focus: 'https://homologacao.focusnfe.com.br', elgin: 'https://focusnfe-sandbox.api.veraciti.com.br' };
const warning = 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const codes = { credito_loja:'05', dinheiro: '01', credito: '03', debito: '04', pix: '20' };
const fail = (message) => Object.assign(new Error(message), { status: 400 });
const cents = (value) => Math.round(Number(value) * 100);
const value = (amount) => (amount / 100).toFixed(2);

function taxFields(input, options = {}) {
  const config = Object.fromEntries(['ncm', 'cest', 'cfop', 'origem', 'csosn', 'pis', 'cofins']
    .map((key) => [key, String(input?.[key] ?? '').trim()]));
  const permittedContribution = options.native ? /^(04|06|07|08|09|49|99)$/ : /^(04|06|07|08|09)$/;
  const checks = {
    NCM:/^\d{8}$/.test(config.ncm), CEST:!config.cest||/^\d{7}$/.test(config.cest),
    CFOP:/^5\d{3}$/.test(config.cfop), origem:/^[0-8]$/.test(config.origem),
    CSOSN:/^(102|103|300|400)$/.test(config.csosn), 'CST PIS':permittedContribution.test(config.pis),
    'CST COFINS':permittedContribution.test(config.cofins),
  };
  const invalid=Object.entries(checks).filter(([,valid])=>!valid).map(([label])=>label);
  if(invalid.length)throw fail('Confira: '+invalid.join(', ')+'.');
  if(options.native&&((['49','99'].includes(config.pis)&&Number(input?.pPIS||0)!==0)||
      (['49','99'].includes(config.cofins)&&Number(input?.pCOFINS||0)!==0)))
    throw fail('As alíquotas de PIS e COFINS para outras operações precisam de validação fiscal.');
  return config;
}

function focusPayload(order, catalog, cnpj, timestamp, test = true, options = {}) {
  const amount = Number(order.total) > 0 ? order.total : order.valorPago;
  const parts = order.pagamento?.formas || [{ forma: order.formaPagamento, valor: amount }];
  const total = cents(amount);
  const troco = cents(order.pagamento?.troco || 0);
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(troco) || troco < 0 ||
      parts.some((part) => !codes[part.forma] || !(cents(part.valor) > 0)) ||
      parts.reduce((sum, part) => sum + cents(part.valor), 0) !== total ||
      (troco && !parts.some((part) => part.forma === 'dinheiro'))) throw fail('Confira os pagamentos desta venda.');
  const items = order.itens.map((item, index) => {
    const product = catalog.get(item.produtoId);
    let tax;
    try { tax = options.restaurantRegime ? require("./restauranteNativeTaxes").classify(product?.fiscalVarejo, options.restaurantRegime) : taxFields(product?.fiscalVarejo, options); }
    catch (error) { throw fail(`${item.nome}: ${error.message}`); }
    const bruto = cents(item.subtotal);
    const liquid = item.totalLiquidoCentavos ?? bruto;
    if (!['kg', 'un'].includes(item.unidadeVenda) || !(Number(item.quantidade) > 0) ||
        !Number.isSafeInteger(liquid) || liquid < 0 || liquid > bruto || !Number.isFinite(Number(item.preco))) {
      throw fail('A venda contém quantidades ou valores incompatíveis com a emissão fiscal.');
    }
    const unit = item.unidadeVenda.toUpperCase();
    return {
      numero_item: index + 1, codigo_produto: item.produtoId, descricao: test && index === 0 ? warning : item.nome,
      codigo_ncm: tax.ncm, ...(tax.cest && { cest: tax.cest }), cfop: tax.cfop,
      unidade_comercial: unit, unidade_tributavel: unit, quantidade_comercial: item.quantidade, quantidade_tributavel: item.quantidade,
      valor_unitario_comercial: item.preco, valor_unitario_tributavel: item.preco, valor_bruto: value(bruto),
      ...(bruto !== liquid && { valor_desconto: value(bruto - liquid) }), icms_origem: tax.origem,
      icms_situacao_tributaria: tax.csosn, pis_situacao_tributaria: tax.pis, cofins_situacao_tributaria: tax.cofins,
      ...(options.restaurantRegime && {nativeTax:tax, nomeOriginal:item.nome}),
    };
  });
  const gross = items.reduce((sum, item) => sum + cents(item.valor_bruto), 0);
  const net = items.reduce((sum, item) => sum + cents(item.valor_bruto) - cents(item.valor_desconto || 0), 0);
  if (!items.length || net !== total) throw fail('Os totais dos itens e da venda não conferem.');
  return {
    cnpj_emitente: cnpj, data_emissao: timestamp.toISOString(), natureza_operacao: 'Venda ao consumidor',
    tipo_documento: 1, local_destino: 1, finalidade_emissao: 1, consumidor_final: 1, presenca_comprador: 1,
    indicador_inscricao_estadual_destinatario: 9, modalidade_frete: 9,
    valor_produtos: value(gross), valor_desconto: value(gross - net), valor_total: value(total),
    ...(troco && { valor_troco: value(troco) }), items,
    formas_pagamento: parts.map(({ forma, valor }) => ({
      forma_pagamento: codes[forma], valor_pagamento: value(cents(valor) + (forma === 'dinheiro' ? troco : 0)),
      ...(['credito', 'debito'].includes(forma) && { tipo_integracao: '2' }),
    })),
  };
}

function focusClient(token, provider = 'focus', request = fetch) {
  const origin = sandbox[provider];
  if (!origin) throw fail('Provedor de homologação inválido.');
  const authorization = 'Basic ' + Buffer.from(token + ':').toString('base64');
  async function send(method, path, payload) {
    const result = await request(origin + path, {
      method, headers: { Authorization: authorization, ...(payload && { 'Content-Type': 'application/json' }) },
      ...(payload && { body: JSON.stringify(payload) }), redirect: 'error', signal: AbortSignal.timeout(12000),
    });
    const data = result.headers.get('content-type')?.includes('json') ? await result.json() :
      { mensagem: result.status === 401 ? 'Credencial de homologação rejeitada pelo provedor.' : 'Resposta fiscal inesperada.' };
    return { status: result.status, data };
  }
  return {
    get: (ref) => send('GET', '/v2/nfce/' + encodeURIComponent(ref)),
    post: (ref, payload) => send('POST', '/v2/nfce?ref=' + encodeURIComponent(ref), payload),
    async xml(path) {
      const url = new URL(String(path || ''), origin);
      if (url.origin !== origin || !/^\/arquivos_development\//.test(url.pathname) || !url.pathname.endsWith('.xml')) {
        throw new Error('Caminho do XML de homologação inválido.');
      }
      const response = await request(url, { headers: { Authorization: authorization },
        redirect: 'error', signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('XML da homologação temporariamente indisponível.');
      return Buffer.from(await response.arrayBuffer());
    },
    async danfe(chave) {
      if (!/^\d{44}$/.test(chave)) throw new Error('Chave de NFC-e inválida.');
      const response = await request(origin + '/notas_fiscais_consumidor/NFe' + chave + '.html', {
        headers: { Authorization: authorization }, redirect: 'error', signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error('DANFE de homologação temporariamente indisponível.');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('O provedor não retornou um DANFE em PDF.');
      return bytes;
    },
  };
}

module.exports = { taxFields, focusPayload, focusClient };
