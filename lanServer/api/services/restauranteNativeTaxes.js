const fail = message => Object.assign(new Error(message), { status: 400 });
const cents = amount => Math.round(Number(amount) * 100);
const money = amount => (amount / 100).toFixed(2);
const rateText = rate => rate.toFixed(4);
const taxAmount = (base, rate) => Math.round(base * Math.round(rate * 10000) / 1000000);
const supportedRegimes = new Set(['simples', 'mei', 'lucro_real', 'lucro_presumido']);
const withoutValue = value => value == null || String(value).trim() === '';

function rate(input, key, required = true) {
  if (withoutValue(input[key])) {
    if (!required) return 0;
    throw fail('Informe a alíquota ' + key + '.');
  }
  const value = String(input[key]).replace(',', '.');
  if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(value) || Number(value) > 100)
    throw fail('Confira a alíquota ' + key + '.');
  return Number(value);
}

function classify(input, regime) {
  const tax = input || {};
  const regular = ['lucro_real','lucro_presumido'].includes(regime);
  const fields = { ncm:/^\d{8}$/, cfop:/^5\d{3}$/, origem:/^[0-8]$/,
    ...(regular ? {cstIcms:/^(00|20|40|41|60)$/} : {csosn:/^(102|103|300|400|500)$/}),
    pis:/^(01|02|04|06|07|08|09|49|99)$/, cofins:/^(01|02|04|06|07|08|09|49|99)$/ };
  const missing = Object.entries(fields).filter(([key,pattern]) => !pattern.test(String(tax[key] ?? ''))).map(([key]) => key);
  if (missing.length) throw fail('Confira os códigos fiscais suportados: ' + missing.join(', ') + '.');
  if (tax.cest && !/^\d{7}$/.test(tax.cest)) throw fail('Confira o CEST.');
  if ((regular ? tax.cstIcms==='60' : tax.csosn==='500') && !tax.cest) throw fail('Informe o CEST para mercadoria com ICMS-ST retido.');
  if(tax.indEscala==='N')throw fail('Informe os dados do fabricante para produção em escala não relevante.');
  if(tax.indTot==='0')throw fail('O item vendido deve compor o total da NFC-e.');
  const unsupported = ['pIS','pCredPresIBS','pCredPresCBS','pICMSST','pFCPST','pFCPSTRet','pIPI','pICMSEfet','pST','pCredSN'];
  if (unsupported.some(key => rate(tax,key,false) !== 0)) throw fail('O item possui tributação especial que ainda requer validação fiscal.');
  return {...tax, csosn:regular ? tax.cstIcms : tax.csosn};
}

function contribution(tax, key, base, year, regular) {
  const code = tax[key], field = key === 'pis' ? 'pPIS' : 'pCOFINS';
  const taxable = ['01','02','49','99'].includes(code);
  const percentage = taxable ? rate(tax,field,regular || ['01','02'].includes(code)) : 0;
  if (!taxable && rate(tax,field,false)!==0) throw fail('O CST de ' + key + ' não admite a alíquota informada.');
  if (regular && year >= 2027 && percentage !== 0) throw fail('Revise PIS e COFINS para a vigência de 2027.');
  return {code, percentage, base:taxable && (percentage>0 || ['01','02'].includes(code)) ? base : 0, amount:taxAmount(base,percentage)};
}

function ibsClass(tax) {
  const code = String(tax.cstIbsCbs || ''), classification = String(tax.cClassTrib || '');
  if (!/^\d{3}$/.test(code) || !/^\d{6}$/.test(classification) || !classification.startsWith(code))
    throw fail('Informe CST e classificação tributária de IBS/CBS compatíveis.');
  if (!(code==='000' && classification==='000001') && !(code==='200' && ['200047','200003','200014','200034'].includes(classification)))
    throw fail('Classificação IBS/CBS ainda não homologada para esta operação de balcão.');
  return {code,classification};
}

function regularIbs(tax, base, year) {
  const classification = ibsClass(tax);
  const expectedReduction = {'200047':40,'200003':100,'200014':100,'200034':60}[classification.classification] || 0;
  function component(suffix, rateKey) {
    const nominal = rate(tax,rateKey);
    if(year===2026 && nominal!==({pIBSUF:0.1,pIBSMun:0,pCBS:0.9})[rateKey])
      throw fail('Confira a alíquota de transição de 2026: '+rateKey+'.');
    if([2027,2028].includes(year)&&['pIBSUF','pIBSMun'].includes(rateKey)&&nominal!==0.05)
      throw fail('Confira a alíquota de transição de IBS de 2027/2028: '+rateKey+'.');
    const reduction = rate(tax,'pRedAliq'+suffix,classification.code==='200');
    if (reduction !== expectedReduction) throw fail('Confira a redução de IBS/CBS para a classificação selecionada.');
    const effective = Number((nominal * (100-reduction) / 100).toFixed(4));
    const configured=tax['pAliqEfet'+suffix];
    if (!withoutValue(configured) && Math.abs(rate(tax,'pAliqEfet'+suffix)-effective)>0.00005)
      throw fail('A alíquota efetiva de '+rateKey+' diverge da redução.');
    const deferred = rate(tax,'pDif'+suffix,false);
    if (deferred !== 0) throw fail('Diferimento de IBS/CBS ainda requer homologação específica.');
    return {nominal,reduction,effective,amount:taxAmount(base,effective)};
  }
  const uf=component('IBSUF','pIBSUF'), municipio=component('IBSMun','pIBSMun'), cbs=component('CBS','pCBS');
  return {...classification, base, uf, municipio, cbs, total:uf.amount+municipio.amount+cbs.amount};
}

function simpleIbs(tax, base, year) {
  const configured = ['cstIbsCbs','cClassTrib','cAtivSN','pIBSSN','pCBSSN'].some(key=>!withoutValue(tax[key]));
  if (!configured && year < 2027) return null;
  const classification=ibsClass(tax);
  if (!['01','02','03','04','90'].includes(tax.cAtivSN)) throw fail('Informe a atividade fiscal do Simples Nacional.');
  const ibs=rate(tax,'pIBSSN'), cbs=rate(tax,'pCBSSN');
  return {...classification, atividade:tax.cAtivSN, ibs, cbs, vIBS:taxAmount(base,ibs), vCBS:taxAmount(base,cbs)};
}

function calculate(item, issuer, date) {
  const tax=item.nativeTax, regime=issuer.regime, year=Number(date.slice(0,4));
  const regular=['lucro_real','lucro_presumido'].includes(regime);
  const discount=cents(item.valor_desconto||0), gross=cents(item.valor_bruto), paid=gross-discount;
  if(!tax || !supportedRegimes.has(regime) || paid<0)throw fail('Dados tributários do item indisponíveis.');
  const icmsCode=tax.csosn;
  const icmsRate=regular && ['00','20'].includes(icmsCode)?rate(tax,'pICMS'):0;
  const reduction=regular && icmsCode==='20'?rate(tax,'pRedBC'):0;
  if (regular && ['00','20'].includes(icmsCode) && !['3'].includes(String(tax.modBC)))
    throw fail('Informe modalidade da base ICMS 3 (valor da operação) para a venda.');
  if ((!regular || !['00','20'].includes(icmsCode)) && (rate(tax,'pICMS',false)||rate(tax,'pFCP',false)))
    throw fail('Confira a tributação ICMS/FCP do item.');
  const fcpRate=regular && ['00','20'].includes(icmsCode)?rate(tax,'pFCP',false):0;
  function amounts(net) {
    // Em 2027 o preço final do caixa já inclui os novos tributos.
    const icmsBase=regular && ['00','20'].includes(icmsCode)?taxAmount(year>=2027?paid:net,100-reduction):0;
    const icms=taxAmount(icmsBase,icmsRate), fcp=taxAmount(icmsBase,fcpRate);
    const contributionBase=Math.max(0,net-icms-fcp);
    const pis=contribution(tax,'pis',contributionBase,year,regular);
    const cofins=contribution(tax,'cofins',contributionBase,year,regular);
    const ibs=regular?regularIbs(tax,Math.max(0,net-icms-fcp-pis.amount-cofins.amount),year):null;
    return {icmsBase,icms,fcp,pis,cofins,ibs};
  }
  let net=paid, values=amounts(net);
  if(regular && year>=2027) {
    // Resolve em centavos o valor sem IBS/CBS, preservando o total efetivamente recebido.
    let low=0,high=paid;
    while(low<=high){
      net=Math.floor((low+high)/2); values=amounts(net);
      const total=net+values.ibs.total;
      if(total===paid)break;
      if(total<paid)low=net+1;else high=net-1;
    }
    if(net+values.ibs.total!==paid)throw fail('O arredondamento fiscal do item não fecha com o valor recebido.');
  }
  const sn=regime==='simples'?simpleIbs(tax,paid,year):null;
  return {...values, sn, regular, icmsCode, icmsRate, reduction, fcpRate, gross:net+discount, discount, paid};
}

function xmlGroups(item, issuer, date, fields, group, tag) {
  const v=calculate(item,issuer,date), origin=item.icms_origem;
  const icmsFields={orig:origin,...(v.regular?{CST:v.icmsCode}:{CSOSN:v.icmsCode})};
  let icmsType=v.regular?(['40','41'].includes(v.icmsCode)?'ICMS40':'ICMS'+v.icmsCode):v.icmsCode==='500'?'ICMSSN500':'ICMSSN102';
  if(v.regular && ['00','20'].includes(v.icmsCode)){
    Object.assign(icmsFields,{modBC:3,...(v.icmsCode==='20'&&{pRedBC:rateText(v.reduction)}),vBC:money(v.icmsBase),pICMS:rateText(v.icmsRate),vICMS:money(v.icms)});
    if(v.fcpRate>0)Object.assign(icmsFields,{...(v.icmsCode==='20'&&{vBCFCP:money(v.icmsBase)}),pFCP:rateText(v.fcpRate),vFCP:money(v.fcp)});
  }
  function contributionXml(label,tax){
    const taxed=['01','02','49','99'].includes(tax.code);
    const type=['01','02'].includes(tax.code)?'Aliq':taxed?'Outr':'NT';
    return group(label,group(label+type,fields({CST:tax.code,...(taxed&&{vBC:money(tax.base),['p'+label]:rateText(tax.percentage),['v'+label]:money(tax.amount)})})));
  }
  let result=group('ICMS',group(icmsType,fields(icmsFields)))+contributionXml('PIS',v.pis)+contributionXml('COFINS',v.cofins);
  if(v.ibs){
    const t=v.ibs;
    function componentXml(name,n){
      return tag('p'+name,rateText(n.nominal))+(t.code==='200'?group('gRed',fields({pRedAliq:rateText(n.reduction),pAliqEfet:rateText(n.effective)})):'')+tag('v'+name,money(n.amount));
    }
    result+=group('IBSCBS',fields({CST:t.code,cClassTrib:t.classification})+group('gIBSCBS',tag('vBC',money(t.base))+group('gIBSUF',componentXml('IBSUF',t.uf))+group('gIBSMun',componentXml('IBSMun',t.municipio))+tag('vIBS',money(t.uf.amount+t.municipio.amount))+group('gCBS',componentXml('CBS',t.cbs))));
  }
  if(v.sn){
    const t=v.sn;
    result+=group('IBSCBS',fields({CST:t.code,cClassTrib:t.classification})+group('gTribSN',group('gIBSSN',fields({pIBSSN:rateText(t.ibs),vIBSSN:money(t.vIBS)}))+group('gCBSSN',fields({pCBSSN:rateText(t.cbs),vCBSSN:money(t.vCBS)}))));
  }
  return { ...v, xml:result };
}

module.exports={supportedRegimes,classify,calculate,xmlGroups,money};
