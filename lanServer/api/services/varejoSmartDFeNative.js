const { createHash, randomUUID } = require('node:crypto');
const Document = require('../models/VarejoFiscalDocumento');
const Pedido = require('../models/Pedido');
const Produto = require('../models/Produto');
const { inStoreTransaction } = require('./varejoService');
const { focusPayload } = require('./varejoFocusNfce');
const { smartIssuer,smartXml } = require('./restauranteSmartDfe');
const { restaurantFiscalOrder } = require('./restauranteFiscalVenda');
const { inspectFiscalXml,validKey } = require('./varejoFiscalXml');
const { formatOperationalDateISO } = require('../utils/operationalDateTime');

const fail=(status,message)=>Object.assign(new Error(message),{status});
const id=/^[a-f0-9]{24}$/i;
const terminalId=/^[a-zA-Z0-9_-]{8,100}$/;
const provider='native';
const issuerFields={cnpj:'CNPJ',ie:'Inscrição estadual',razaoSocial:'Razão social',logradouro:'Logradouro (rua ou avenida)',
  numero:'Número',bairro:'Bairro',municipio:'Município',codigoMunicipio:'Código IBGE do município',uf:'UF',cep:'CEP'};
const missingIssuer=cfg=>Object.entries(issuerFields).filter(([key])=>!String(cfg[key]||'').trim()).map(([,label])=>label);
const issuerWarning=cfg=>{
  const missing=missingIssuer(cfg);
  return missing.length?'Preencha os dados fiscais do emitente: '+missing.join(', ')+'.':null;
};
const refFor=(store,sale,mode)=>createHash('sha256').update(JSON.stringify([store,'saida',sale,mode])).digest('hex').slice(0,24);
const safeMessage=value=>String(value||'').slice(0,500);

async function company(store,origin='varejo'){
  if(origin==='balcao'){
    const cfg=await require('./restauranteSmartDfeConfig').status(store);
    return {...cfg.emitente,crt:cfg.emitente?.crt||'1',ambiente:cfg.ambiente,serieNfce:cfg.serie,emitirNfceAutomaticamente:cfg.emitirNfceAutomaticamente};
  }
  return require('./varejoCadastroFiscal').configuration(store);
}
async function configuration(store,origin){
  const cfg=await company(store,origin);
  const warning = issuerWarning(cfg) || (origin === 'balcao' && require('./restauranteSmartDfeConfig').nativeRegimeWarning(cfg.regime,cfg.crt));
  return {provider,mode:cfg.ambiente==='producao'?'producao':'homologacao',
    ...(warning&&{warning})};
}
function view(row){
  return {id:row._id,status:row.status,mensagem:row.mensagem,chave:row.chave,numero:row.numero,ambiente:row.ambiente};
}
async function prepare(store,saleId,origin='varejo',input={}){
  if(!id.test(saleId)||!terminalId.test(String(input.terminal||''))||!['emitir','consultar'].includes(input.action))
    throw fail(400,'Venda, operação ou terminal inválido.');
  const cfg=await company(store,origin);
  const mode=cfg.ambiente==='producao'?'producao':'homologacao';
  if(input.automatic===true && origin==='balcao' && !cfg.emitirNfceAutomaticamente) throw fail(409,'Emissão automática desabilitada.');
  const environment=mode==='producao'?1:2;
  const reference=refFor(store,saleId,mode);
  return inStoreTransaction(store,async()=>{
    const sale=await Pedido.findOne({_id:saleId,restaurante:store,origem:origin,statusPagamento:origin==='balcao'?{$in:['pago','a_receber']}:'pago'}).lean();
    if(!sale || (sale.statusPagamento==='a_receber' && !sale.pagamento?.contaReceberId))throw fail(404,'Venda finalizada não encontrada.');
    const current=await Document.findById(reference).lean();
    if(current&&current.provedor!==provider)throw fail(409,'Esta venda já possui emissão em outro provedor fiscal.');
    if(current?.payload?.terminal && current.payload.terminal!==input.terminal)
      throw fail(409,'Consulte esta emissão no mesmo terminal que iniciou a nota.');
    if(current?.status==='autorizada'&&current.xmlBase64&&current.danfeBase64)return {done:view(current)};
    if(current&&new Date(current.envioAte).getTime()>Date.now())throw fail(409,'A tentativa fiscal ainda está em execução. Aguarde e consulte.');
    if(!current&&input.action==='consultar')throw fail(404,'A venda não possui tentativa de emissão.');
    const emit=!current||(current.status==='rejeitada'&&current.payload?.retryable===true&&input.action==='emitir');
    let payload=current?.payload;
    if(emit){
      if(['cancelado','cancelada'].includes(sale.status)||Number(sale.valorCancelado)>0||Number(sale.estornoValor)>0||sale.itensCancelados?.length||sale.pagamento?.devolvidoCentavos)
        throw fail(409,'A venda possui cancelamento, estorno ou devolução.');
      const warning=issuerWarning(cfg);
      if(warning)throw fail(400,warning);
      if(origin==='balcao'){
        const regimeWarning=require('./restauranteSmartDfeConfig').nativeRegimeWarning(cfg.regime,cfg.crt);
        if(regimeWarning)throw fail(400,regimeWarning);
      }
      if(!(origin==='balcao'?['1','3','4']:['1','4']).includes(String(cfg.crt)))throw fail(400,'A geração do XML para este regime tributário ainda precisa de validação fiscal.');
      const restaurantRegime=origin==='balcao' && String(cfg.crt)!=='4' ? (cfg.regime||'simples') : undefined;
      const issuer=smartIssuer({...cfg,crt:cfg.crt,regime:restaurantRegime},cfg.serieNfce||'1',{native:true,restaurant:Boolean(restaurantRegime)});
      const rows=await Produto.find({restaurante:store,_id:{$in:sale.itens.map(item=>item.produtoId)}}).lean();
      const now=new Date();
      const invoice=focusPayload(origin==='balcao'?restaurantFiscalOrder(sale):sale,new Map(rows.map(row=>[row._id,row])),issuer.cnpj,now,environment===2,{native:true,restaurantRegime});
      if(String(cfg.crt)==='4'){
        const invalid=invoice.items.find(item=>item.cfop!=='5102'||!['102','300'].includes(item.icms_situacao_tributaria));
        if(invalid)throw fail(400,'Confira a tributação do item '+invalid.numero_item+'. Para esta NFC-e de MEI, os códigos permitidos são CFOP 5102 e CSOSN 102 ou 300.');
      }
      const uuid=randomUUID();
      payload={uuid,terminal:input.terminal,emitenteCnpj:issuer.cnpj,environment,
        xml:smartXml(invoice,issuer,now,reference,{native:true,environment}),
        previous:[...(current?.payload?.previous||[]),...(current?[{uuid:current.payload.uuid,code:current.payload.code,mensagem:current.mensagem}]:[])].slice(-20)};
    }
    if(!payload?.uuid)throw fail(409,'Referência fiscal original indisponível.');
    const fields={payload,envioAte:new Date(Date.now()+90000),...(emit&&{status:'pendente',mensagem:null})};
    const row=current?await Document.findByIdAndUpdate(reference,{$set:fields},{new:true}):await Document.create({
      _id:reference,restauranteId:store,vendaId:saleId,tipo:'saida',ambiente:mode,provedor:provider,referencia:'mv-'+reference,
      competencia:formatOperationalDateISO().slice(0,7),valor:Number(sale.total)>0?sale.total:sale.valorPago,...fields});
    return {documentId:reference,uuid:payload.uuid,command:emit?'emit':'consult',
      ...(emit?{xml:payload.xml}:{chave:row.chave||null})};
  });
}
function artifact(value,prefix){
  if(typeof value!=='string'||value.length>7*1024*1024||!/^[a-z\d+/]+={0,2}$/i.test(value))return null;
  const bytes=Buffer.from(value,'base64');
  return !prefix||bytes.subarray(0,prefix.length).toString()===prefix?bytes:null;
}
const uncertainCodes=new Set(['-1','-5','-100','103','104','105','106','108','109','204','217','539','656','999','301','302','303']);
function resultFields(row,response){
  const data=response&&typeof response==='object'?response:{};
  const code=String(data.cStat??'');
  const reason=safeMessage(data.xMotivo||data.Error||data.error);
  const next={envioAte:null,payload:{...row.payload,code,retryable:false}};
  const keep=row.status==='autorizada'||row.status==='contingencia';
  if(data.uuid&&data.uuid!==row.payload.uuid)return {...next,mensagem:'O UUID retornado difere desta tentativa. Consulte o documento original.'};
  if(code==='100'||code==='-100'){
    const key=String(data.chNFe||'').replace(/^NFe/,'');
    const xml=artifact(data.data);
    const pdf=artifact(data.danfe_base64,'%PDF-');
    let info;
    try{if(xml)info=inspectFiscalXml(xml,'65');}catch{}
    const environment=Number(data.tpAmb||(info?(info.test?2:1):0));
    if(!validKey(key,'65')||key.slice(6,20)!==row.payload.emitenteCnpj||
      environment!==row.payload.environment||(data.modeloDFe&&String(data.modeloDFe)!=='65')||
      (data.totalNF!=null&&Math.round(Number(data.totalNF)*100)!==Math.round(Number(row.valor)*100)&&
        !(info&&Math.round(info.valor*100)===Math.round(Number(row.valor)*100)&&Math.round(Number(data.totalNF)*100)===Math.round(info.valorSemNovosTributos*100)))||
      (row.chave&&row.chave!==key))
      return {...next,mensagem:'Retorno fiscal divergente. Confira o documento no SmartDFe antes de repetir.'};
    const status=code==='100'?'autorizada':'contingencia';
    const validXml=info&&info.chave===key&&info.documento===row.payload.emitenteCnpj&&
      info.test===(environment===2)&&Math.round(info.valor*100)===Math.round(Number(row.valor)*100)&&
      (status==='contingencia'||info.autorizado);
    return {...next,status:row.status==='autorizada'?'autorizada':status,chave:key,numero:String(data.nNF||''),payload:{...next.payload,protocolo:data.nProto||row.payload.protocolo},
      ...(validXml&&{competencia:info.competencia,xmlBase64:xml.toString('base64'),...(pdf&&{danfeBase64:pdf.toString('base64')})}),
      mensagem:status==='contingencia'?'Emitida em contingência. Consulte a autorização da SEFAZ.':validXml?'NFC-e autorizada.':'Autorização confirmada. Consulte para recuperar os arquivos.'};
  }
  // A duplicate key or an uncertain/unknown response must never generate another UUID.
  if(!keep&&/^\d{3,4}$/.test(code)&&Number(code)>=200&&!uncertainCodes.has(code)&&/^rejei[cç][aã]o/i.test(reason)){
    return {...next,status:'rejeitada',payload:{...next.payload,retryable:true},mensagem:safeMessage(code+' · '+reason)};
  }
  return {...next,status:keep?row.status:'pendente',mensagem:reason?safeMessage(code+' · '+reason+' · Consulte antes de repetir.'):'Retorno ainda não confirmado. Consulte o SmartDFe antes de repetir.'};
}
async function finish(store,saleId,origin='varejo',input={}){
  if(!id.test(saleId)||!id.test(String(input.documentId||'')))throw fail(400,'Documento inválido.');
  return inStoreTransaction(store,async()=>{
    const row=await Document.findOne({_id:input.documentId,restauranteId:store,vendaId:saleId,provedor:provider}).lean();
    if(!row||row.payload?.uuid!==input.uuid||row.payload?.terminal!==input.terminal)throw fail(409,'Tentativa fiscal diferente da referência registrada.');
    const fields=resultFields(row,input.response);
    if(row.status==='autorizada'&&fields.status!=='autorizada')fields.status='autorizada';
    const saved=await Document.findByIdAndUpdate(row._id,{$set:fields},{new:true});
    return view(saved);
  });
}
module.exports={configuration,prepare,finish,resultFields};
