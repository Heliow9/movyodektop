const Restaurante = require('../models/Restaurante');
const { inStoreTransaction } = require('./varejoService');

const fail = (msg) => Object.assign(new Error(msg), { status: 400 });
const regimes = new Set(['simples','simples_hibrido','simples_excesso','simples_excesso_hibrido','lucro_real','lucro_presumido','mei','normal_pendente_sn','normal_pendente_excesso','normal_pendente_hibrido']);
const defaults = { regime:'', cnpj:'', razaoSocial:'', nomeFantasia:'', ie:'', im:'', cep:'', logradouro:'', numero:'', complemento:'', bairro:'', municipio:'', codigoMunicipio:'', uf:'', serieNfce:'1', serieNfe:'1', atividadeSN:'', aliquotaIBSSN:'', aliquotaCBSSN:'', vigencia:'2027-01-01', ambiente:'homologacao', emitirNfceAutomaticamente:false, margemPadrao:'' };
function regimeCodes(regime){
  if(regime==='mei')return {crt:'4',tpRegimeIBSCBS:''};
  if(regime==='simples'||regime==='simples_hibrido')return {crt:'1',tpRegimeIBSCBS:regime.endsWith('hibrido')?'1':''};
  if(regime==='simples_excesso'||regime==='simples_excesso_hibrido')return {crt:'2',tpRegimeIBSCBS:regime.endsWith('hibrido')?'1':''};
  if(regime.startsWith('normal_pendente'))return {crt:'3',tpRegimeIBSCBS:({normal_pendente_sn:'2',normal_pendente_excesso:'3',normal_pendente_hibrido:'4'})[regime]};
  return {crt:regime?'3':'',tpRegimeIBSCBS:''};
}
const documentFields = { cnpj:14, ie:14, im:15, cep:8, codigoMunicipio:7, serieNfce:3, serieNfe:3, atividadeSN:2 };
const textFields = ['razaoSocial','nomeFantasia','logradouro','numero','complemento','bairro','municipio','uf','vigencia','ambiente'];
const asText = val => String(val ?? '').trim();
const decimal = (value, label, max=100) => {
  const text=asText(value).replace(',','.');
  if(!text)return '';
  if(!/^\d{1,9}(?:\.\d{1,4})?$/.test(text)||Number(text)>max)throw fail('Confira '+label+'.');
  return text;
};
const text = (value,label,max) => {
  const result=asText(value);
  if(result.length>max)throw fail(label+' excede '+max+' caracteres.');
  return result;
};
function configValues(input) {
  const out={...defaults};
  out.emitirNfceAutomaticamente=input.emitirNfceAutomaticamente===true;
  out.regime=asText(input.regime);
  if(out.regime&&!regimes.has(out.regime))throw fail('Selecione o regime tributário.');
  for(const [key,max] of Object.entries(documentFields)){
    const value=asText(input[key]).replace(/[.\/-]/g,'');
    if(value&&(!/^\d+$/.test(value)||value.length>max))throw fail('Confira '+key+'.');
    out[key]=value;
  }
  if(out.cnpj&&out.cnpj.length!==14)throw fail('O CNPJ deve conter 14 dígitos.');
  if(out.cep&&out.cep.length!==8)throw fail('O CEP deve conter 8 dígitos.');
  if(out.codigoMunicipio&&out.codigoMunicipio.length!==7)throw fail('O código IBGE deve conter 7 dígitos.');
  for(const key of textFields)out[key]=text(input[key],key, key==='uf'?2:120);
  out.uf=out.uf.toUpperCase();
  if(out.uf&&!/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(out.uf))throw fail('UF inválida.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(out.vigencia)||!Number.isFinite(Date.parse(out.vigencia)))throw fail('Informe a data de vigência.');
  if(!['homologacao','producao'].includes(out.ambiente))throw fail('Ambiente fiscal inválido.');
  if(out.atividadeSN&&!['01','02','03','04','90'].includes(out.atividadeSN))throw fail('Código de atividade do Simples inválido.');
  for(const key of ['aliquotaIBSSN','aliquotaCBSSN','margemPadrao'])out[key]=decimal(input[key],key,key==='margemPadrao'?10000:100);
  return {...out,...regimeCodes(out.regime)};
}

async function configuration(store) {
  const row=await Restaurante.findById(store).lean();
  if(!row)throw Object.assign(new Error('Empresa indisponível.'),{status:404});
  const result={...defaults,cnpj:asText(row.cnpj).replace(/\D/g,''),razaoSocial:row.nome||'',nomeFantasia:row.nome||'',
    cep:asText(row.enderecoCep).replace(/\D/g,''),logradouro:row.enderecoRua||'',numero:row.enderecoNumero||'',
    bairro:row.enderecoBairro||'',municipio:row.enderecoCidade||'',uf:row.enderecoEstado||'',...(row.configVarejo||{})};
  const license=require('./varejoLicense').retailLicense?.assertValid(store);
  return {...result,...regimeCodes(result.regime),licenca:license||null};
}
async function saveConfiguration(store,input){
  const values=configValues(input||{});
  return inStoreTransaction(store,async()=>{
    await Restaurante.findByIdAndUpdate(store,{$set:{configVarejo:values}});
    return {...values,licenca:require('./varejoLicense').retailLicense?.assertValid(store)||null};
  });
}

// Classificação persistida como regras de saída. Valores monetários dos tributos são
// apurados por operação; a nota do fornecedor fica registrada separadamente.
const codes = { ncm:8,cest:7,cfop:4,origem:1,csosn:3,cstIcms:2,pis:2,cofins:2,cstIpi:2,cstIbsCbs:3,cClassTrib:6,cAtivSN:2,modBC:1,modBCST:1,cEnq:3 };
const percentages = [
  'pICMS','pFCP','pRedBC','pCredSN','pMVAST','pRedBCST','pICMSST','pFCPST','pST','pFCPSTRet','pRedBCEfet','pICMSEfet',
  'pPIS','pCOFINS','pIPI','pIBSUF','pIBSMun','pCBS','pDifIBSUF','pDifIBSMun','pDifCBS','pRedAliqIBSUF','pRedAliqIBSMun','pRedAliqCBS',
  'pAliqEfetIBSUF','pAliqEfetIBSMun','pAliqEfetCBS','pIBSSN','pCBSSN','pIS','pCredPresIBS','pCredPresCBS'
];
const commercial = ['gtinTributavel','unidadeComercial','unidadeTributavel','indEscala','indTot','codigoBeneficio','codigoAnp','regime'];
function fiscalValues(input, previous={}){
  if(!input||typeof input!=='object'||Array.isArray(input))throw fail('Dados fiscais inválidos.');
  const out={...previous};
  for(const [key,length] of Object.entries(codes)){
    if(!Object.hasOwn(input,key))continue;
    const value=asText(input[key]);
    if(value&&(!/^\d+$/.test(value)||value.length!==length))throw fail('Confira o código '+key+'.');
    out[key]=value;
  }
  if(out.origem&&!/^[0-8]$/.test(out.origem))throw fail('Origem do ICMS inválida.');
  if(out.cAtivSN&&!['01','02','03','04','90'].includes(out.cAtivSN))throw fail('Código de atividade do Simples inválido.');
  if(out.cClassTrib && out.cstIbsCbs && !out.cClassTrib.startsWith(out.cstIbsCbs))throw fail('A classificação IBS/CBS deve corresponder ao CST.');
  for(const key of percentages)if(Object.hasOwn(input,key))out[key]=decimal(input[key],key,key==='pMVAST'?1000:100);
  for(const key of commercial)if(Object.hasOwn(input,key))out[key]=text(input[key],key,key==='regime'?30:32);
  if(out.regime&&!regimes.has(out.regime))throw fail('Regime tributário inválido.');
  if(out.indEscala&&!['S','N'].includes(out.indEscala))throw fail('Indicador de escala inválido.');
  if(out.indTot&&!['0','1'].includes(out.indTot))throw fail('Indicador de totalização inválido.');
  if(out.gtinTributavel&&!/^(?:SEM GTIN|\d{8}|\d{12,14})$/.test(out.gtinTributavel))throw fail('GTIN tributável inválido.');
  if(Object.hasOwn(input,'fatorTributavel'))out.fatorTributavel=decimal(input.fatorTributavel,'fator tributável',100000000);
  return out;
}
function detailValues(input,previous={}){
  if(!input||typeof input!=='object'||Array.isArray(input))throw fail('Detalhes do produto inválidos.');
  const out={...previous};
  for(const [key,max] of Object.entries({imagem:1000000,referencia:80,localizacao:80,validadeDias:5,controlaLote:5,controlaValidade:5,estoqueMaximo:12})){
    if(Object.hasOwn(input,key))out[key]=text(input[key],key,max);
  }
  if(out.imagem&&!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(out.imagem))throw fail('Use uma imagem PNG, JPEG ou WEBP.');
  for(const key of ['validadeDias','estoqueMaximo'])if(out[key]&&!/^\d+(?:\.\d{1,3})?$/.test(out[key]))throw fail('Confira '+key+'.');
  return out;
}
function entryValues(input){
  if(input==null)return null;
  if(typeof input!=='object'||Array.isArray(input))throw fail('Dados fiscais da entrada inválidos.');
  const clean=(value,depth=0)=>{
    if(depth>7)throw fail('Estrutura fiscal da entrada inválida.');
    if(typeof value==='string')return text(value,'Campo da NF-e',250);
    if(!value||typeof value!=='object'||Array.isArray(value))throw fail('Estrutura fiscal da entrada inválida.');
    const result={};
    for(const [key,val] of Object.entries(value)){
      if(!/^[A-Za-z][A-Za-z0-9_]{0,50}$/.test(key)||['constructor','prototype','__proto__'].includes(key))throw fail('Campo de entrada inválido.');
      result[key]=clean(val,depth+1);
    }
    return result;
  };
  const result=clean(input);
  if(JSON.stringify(result).length>40000)throw fail('Dados tributários da entrada excedem o limite.');
  return result;
}
function fiscalFromEntry(line,previous={}){
  const info=line.fiscalEntrada||{};
  const common={ncm:line.ncm||'',cest:info.prod?.CEST||'',origem:info.imposto?.ICMS?.orig||'',
    unidadeComercial:info.prod?.uCom||'',unidadeTributavel:info.prod?.uTrib||'',gtinTributavel:info.prod?.cEANTrib||'',
    indEscala:info.prod?.indEscala||'',indTot:info.prod?.indTot||''};
  // Codes that describe the merchandise can pre-fill missing fields. Supplier CFOP,
  // taxes and rates are purchase data and must not become a sale rule automatically.
  const validCommon=Object.fromEntries(Object.entries(common).filter(([k,v])=>v&&!previous[k]&&
    (!codes[k]||new RegExp('^\\d{'+codes[k]+'}$').test(v))&&
    (k!=='gtinTributavel'||/^(?:SEM GTIN|\d{8}|\d{12,14})$/.test(v))&&
    (k!=='indEscala'||['S','N'].includes(v))&&(k!=='indTot'||['0','1'].includes(v))));
  return fiscalValues(validCommon,previous);
}
module.exports={regimeCodes, configuration,saveConfiguration,fiscalValues,detailValues,entryValues,fiscalFromEntry};
