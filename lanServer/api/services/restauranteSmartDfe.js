const { createHash } = require('node:crypto');
function formatInTimeZone(date, timeZone) {
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' });
    const p = Object.fromEntries(fmt.formatToParts(date).map(({ type, value }) => [type, value]));
    return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second +
      (p.timeZoneName.slice(3) || '+00:00');
}

const host = 'https://smartdfe-sandbox.api.veraciti.com.br';
const ufs = { RO:11, AC:12, AM:13, RR:14, PA:15, AP:16, TO:17, MA:21, PI:22, CE:23, RN:24, PB:25, PE:26,
  AL:27, SE:28, BA:29, MG:31, ES:32, RJ:33, SP:35, PR:41, SC:42, RS:43, MS:50, MT:51, GO:52, DF:53 };
const fail = message => Object.assign(new Error(message), { status: 400 });
const escape = value => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"']/g, char =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' }[char]));
const tag = (name, value) => '<' + name + '>' + escape(value) + '</' + name + '>';
const group = (name, content) => '<' + name + '>' + content + '</' + name + '>';
const fields = entries => Object.entries(entries).map(([name, value]) => tag(name, value)).join('');

function smartIssuer(input, series, options = {}) {
  const e = Object.fromEntries(['cnpj','razaoSocial','ie','logradouro','numero','bairro','municipio','codigoMunicipio','uf','cep','fuso']
    .map(key => [key, String(input?.[key] ?? '').trim()]));
  const ufCode = ufs[e.uf];
  const crt = String(input?.crt ?? '');
  if (!input || !/^\d{0,3}$/.test(String(series ?? '')) || !/^\d{14}$/.test(e.cnpj) || !/^\d{2,14}$/.test(e.ie) ||
      !ufCode || !new RegExp('^' + ufCode + '\\d{5}$').test(e.codigoMunicipio) || !/^\d{8}$/.test(e.cep) ||
      [e.razaoSocial,e.logradouro,e.numero,e.bairro,e.municipio].some(value => !value || value.length > 60) ||
      !(options.restaurant ? ['1','3'] : options.native ? ['1','4'] : ['1']).includes(crt)) {
    throw fail(options.native ? 'Confira CNPJ, inscrição estadual, endereço, código IBGE, UF e regime tributário do emitente.' : 'Confira os dados do emitente SmartDFe. A homologação está configurada para Simples Nacional (CRT 1).');
  }
  try { formatInTimeZone(new Date(), e.fuso || 'America/Sao_Paulo'); }
  catch { throw fail('Confira o fuso do emitente SmartDFe.'); }
  const serie = String(series ?? '') ? Number(series) : null;
  return { ...e, ufCode, serie, ...(options.native && {crt}), ...(options.restaurant && {regime:input.regime}), fuso: e.fuso || (serie != null ? 'America/Sao_Paulo' : '') };
}

function smartUuid(reference) {
  const digest = createHash('sha256').update('mv-smartdfe:' + reference).digest('hex');
  return digest.slice(0,8) + '-' + digest.slice(8,12) + '-4' + digest.slice(13,16) + '-a' +
    digest.slice(17,20) + '-' + digest.slice(20,32);
}

function smartXml(p, issuer, at, reference, options = {}) {
  const issuedAt = issuer.fuso ? formatInTimeZone(at, issuer.fuso) : at.toISOString();
  const draftNumber = '000000001';
  const code = String(parseInt(reference.slice(-8),16) % 100000000).padStart(8,'0');
  // O SmartDFe substitui a numeração provisória e monta a chave e a assinatura finais.
  const preliminary = issuer.ufCode + issuedAt.slice(2,7).replace('-','') + issuer.cnpj + '65' +
    String(issuer.serie ?? 0).padStart(3,'0') + draftNumber + '1' + code;
  const sum = [...preliminary].reverse().reduce((total, digit, index) => total + Number(digit) * (2 + index % 8), 0);
  const dv = sum % 11 < 2 ? 0 : 11 - sum % 11;
  const ide = fields({ cUF:issuer.ufCode, cNF:code, natOp:p.natureza_operacao, mod:65, serie:issuer.serie,
    nNF:1, dhEmi:issuer.fuso ? issuedAt : '', tpNF:1, idDest:1, cMunFG:issuer.codigoMunicipio, tpImp:4, tpEmis:1,
    cDV:dv, tpAmb:options.environment || 2, finNFe:1, indFinal:1, indPres:1, procEmi:0, verProc:'MV Sistemas' });
  const address = fields({ xLgr:issuer.logradouro, nro:issuer.numero, xBairro:issuer.bairro, cMun:issuer.codigoMunicipio,
    xMun:issuer.municipio, UF:issuer.uf, CEP:issuer.cep, cPais:1058, xPais:'Brasil' });
  const emit = fields({ CNPJ:issuer.cnpj, xNome:issuer.razaoSocial }) + group('enderEmit',address) + fields({ IE:issuer.ie, CRT:issuer.crt || 1 });
  const restaurantTax = issuer.regime && options.native ? require('./restauranteNativeTaxes') : null;
  const calculated = [];
  const detail = p.items.map(i => {
    let fiscal;
    if(restaurantTax){
      try { fiscal=restaurantTax.xmlGroups(i,issuer,issuedAt,fields,group,tag); }
      catch(error){throw fail((i.nomeOriginal||i.descricao)+': '+error.message);}
      calculated.push(fiscal);
    }
    const gross=fiscal?restaurantTax.money(fiscal.gross):i.valor_bruto;
    const unitPrice=fiscal?(Number(gross)/Number(i.quantidade_comercial)).toFixed(10):i.valor_unitario_comercial;

    const product = fields({ cProd:i.codigo_produto, cEAN:'SEM GTIN', xProd:String(i.descricao).slice(0,120), NCM:i.codigo_ncm,
      ...(i.cest && { CEST:i.cest, ...(fiscal&&i.nativeTax.indEscala==='S'&&{indEscala:'S'}) }), ...(fiscal&&i.nativeTax.codigoBeneficio&&{cBenef:i.nativeTax.codigoBeneficio}), CFOP:i.cfop, uCom:i.unidade_comercial, qCom:i.quantidade_comercial,
      vUnCom:unitPrice, vProd:gross, cEANTrib:'SEM GTIN', uTrib:i.unidade_tributavel,
      qTrib:i.quantidade_tributavel, vUnTrib:unitPrice, ...(i.valor_desconto && { vDesc:i.valor_desconto }), indTot:1, ...(fiscal?.sn&&{cAtivSN:fiscal.sn.atividade}) });
    const taxes = fiscal ? fiscal.xml : group('ICMS',group('ICMSSN102',fields({ orig:i.icms_origem, CSOSN:i.icms_situacao_tributaria }))) +
      group('PIS', ['49','99'].includes(i.pis_situacao_tributaria)
        ? group('PISOutr',fields({CST:i.pis_situacao_tributaria,vBC:'0.00',pPIS:'0.0000',vPIS:'0.00'}))
        : group('PISNT',tag('CST',i.pis_situacao_tributaria))) +
      group('COFINS',['49','99'].includes(i.cofins_situacao_tributaria)
        ? group('COFINSOutr',fields({CST:i.cofins_situacao_tributaria,vBC:'0.00',pCOFINS:'0.0000',vCOFINS:'0.00'}))
        : group('COFINSNT',tag('CST',i.cofins_situacao_tributaria)));
    return '<det nItem="' + i.numero_item + '">' + group('prod',product) + group('imposto',taxes) + (fiscal?tag('vItem',restaurantTax.money(fiscal.paid)):'') + '</det>';
  }).join('');
  const zero = '0.00';
  const sumMoney = get => restaurantTax.money(calculated.reduce((acc,row)=>acc+(get(row)||0),0));
  const total = fields({ vBC:restaurantTax?sumMoney(v=>v.icmsBase):zero, vICMS:restaurantTax?sumMoney(v=>v.icms):zero, vICMSDeson:zero, vFCP:restaurantTax?sumMoney(v=>v.fcp):zero, vBCST:zero, vST:zero, vFCPST:zero,
    vFCPSTRet:zero, vProd:restaurantTax?sumMoney(v=>v.gross):p.valor_produtos, vFrete:zero, vSeg:zero, vDesc:p.valor_desconto, vII:zero, vIPI:zero,
    vIPIDevol:zero, vPIS:restaurantTax?sumMoney(v=>v.pis.amount):zero, vCOFINS:restaurantTax?sumMoney(v=>v.cofins.amount):zero, vOutro:zero, vNF:restaurantTax?sumMoney(v=>v.gross-v.discount):p.valor_total });
  const hasRegular=calculated.some(v=>v.ibs), hasSN=calculated.some(v=>v.sn);
  let taxTotals='';
  if(hasRegular||hasSN){
    const uf=sumMoney(v=>v.ibs?.uf.amount), mun=sumMoney(v=>v.ibs?.municipio.amount);
    const cbs=sumMoney(v=>v.ibs?.cbs.amount);
    taxTotals=group('IBSCBSTot',tag('vBCIBSCBS',sumMoney(v=>v.ibs?.base))+
      (hasRegular?group('gIBS',group('gIBSUF',fields({vDif:zero,vDevTrib:zero,vIBSUF:uf}))+
        group('gIBSMun',fields({vDif:zero,vDevTrib:zero,vIBSMun:mun}))+
        fields({vIBS:sumMoney(v=>v.ibs?v.ibs.uf.amount+v.ibs.municipio.amount:0),vCredPres:zero,vCredPresCondSus:zero}))+
        group('gCBS',fields({vDif:zero,vDevTrib:zero,vCBS:cbs,vCredPres:zero,vCredPresCondSus:zero})):'')+
      (hasSN?group('gTribSN',fields({vIBSSN:sumMoney(v=>v.sn?.vIBS),vCBSSN:sumMoney(v=>v.sn?.vCBS)})):''));
  }
  if(restaurantTax)taxTotals+=tag('vNFTot',p.valor_total);

  const payments = p.formas_pagamento.map(v => group('detPag',fields({ tPag:v.forma_pagamento,vPag:v.valor_pagamento }) +
    (v.tipo_integracao ? group('card',tag('tpIntegra',v.tipo_integracao)) : ''))).join('') +
    (p.valor_troco ? tag('vTroco',p.valor_troco) : '');
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe versao="4.00" Id="NFe' + preliminary + dv + '">' +
    group('ide',ide) + group('emit',emit) + detail + (options.native && !restaurantTax ? '' : group('total',group('ICMSTot',total)+taxTotals)) +
    group('transp',tag('modFrete',9)) + group('pag',payments) + '</infNFe></NFe>';
}

function artifact(data, prefix) {
  if (typeof data !== 'string' || data.length > 7 * 1024 * 1024 || !/^[a-z\d+/]+={0,2}$/i.test(data)) return null;
  const bytes = Buffer.from(data, 'base64');
  return !prefix || bytes.subarray(0, prefix.length).toString() === prefix ? bytes : null;
}

function smartClient(token, request = fetch) {
  async function call(method, endpoint, payload, type) {
    const headers = { Authorization:'Bearer ' + token, Accept:'application/json' };
    if (type) headers['Content-Type'] = type;
    const result = await request(host + endpoint, {
      method, headers, ...(payload && { body:payload }), redirect:'error', signal:AbortSignal.timeout(15000),
    });
    if (result.status === 401 || result.status === 403) {
      return { status:result.status, data:{ mensagem:'Credencial SmartDFe de homologação recusada.' } };
    }
    if (!result.ok) throw new Error('SmartDFe indisponível.');
    const body = await result.json();
    const code = String(body.cStat ?? '');
    const reason = String(body.xMotivo || body.Error || '').slice(0,500);
    if (code === '-5' && /uuid not found/i.test([body.Error,body.xMotivo].join(' '))) return { status:404, data:{} };
    if (['100','150'].includes(code)) {
      return { status:200, data:{ status:'autorizado', chave_nfe:body.chNFe, numero:body.nNF,
        xml:artifact(body.data), pdf:artifact(body.danfe_base64,'%PDF-') } };
    }
    if (['-5','-100','103','104','105','106','108','109'].includes(code) || !code) {
      return { status:200, data:{status:'processando_autorizacao'} };
    }
    return { status:200, data:{status:'erro_autorizacao',mensagem_sefaz:[code, reason].filter(Boolean).join(' · ')} };
  }
  return {
    get: ref => call('GET','/api/v1/nfce/authorization/status/' + smartUuid(ref)),
    post: (ref, xml) => call('POST','/api/v1/nfce/xml/' + smartUuid(ref),xml,'application/xml; charset=utf-8'),
  };
}

module.exports = { smartIssuer, smartXml, smartClient };
