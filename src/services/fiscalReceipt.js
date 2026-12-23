import QRCode from "qrcode";
import { api } from "./api";

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
const money = value => Number(value || 0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const paymentLabels = {"01":"Dinheiro","02":"Cheque","03":"Cartão de crédito","04":"Cartão de débito","05":"Crédito loja","10":"Vale alimentação","11":"Vale refeição","12":"Vale presente","13":"Vale combustível","15":"Boleto","16":"Depósito","17":"Pix","18":"Transferência bancária","19":"Fidelidade","90":"Sem pagamento","99":"Outros"};
const find = (node,name) => node?.getElementsByTagNameNS("*",name)[0];
const value = (node,name) => find(node,name)?.textContent || "";
const all = (node,name) => Array.from(node?.getElementsByTagNameNS("*",name)||[]);
const row = (label,amount) => `<tr><td>${escapeHtml(label)}</td><td class="amount">${escapeHtml(amount)}</td></tr>`;

export async function fiscalReceiptHtml(xml,width=80){
  const tree = new DOMParser().parseFromString(xml,"application/xml");
  const inf=find(tree,"infNFe"), ide=find(inf,"ide"), emit=find(inf,"emit"), address=find(emit,"enderEmit");
  const prot=find(tree,"infProt"), totals=find(inf,"ICMSTot"), pag=find(inf,"pag"), dest=find(inf,"dest");
  const supl=find(tree,"infNFeSupl"), key=value(prot,"chNFe")||inf?.getAttribute("Id")?.replace(/^NFe/,"");
  const environment=value(ide,"tpAmb"), contingency=value(ide,"tpEmis")==="9";
  if(tree.querySelector("parsererror")||value(ide,"mod")!=="65"||!/^\d{44}$/.test(key||"")||!value(supl,"qrCode")||
    (!contingency && value(prot,"cStat")!=="100"))throw new Error("XML fiscal não disponível ou ainda não autorizado.");
  const qr=await QRCode.toDataURL(value(supl,"qrCode"),{errorCorrectionLevel:"M",margin:2,width:280});
  const items=all(inf,"det").map(det=>{
    const product=find(det,"prod");
    return `<tr><td colspan="2" class="description"><strong>${escapeHtml(value(product,"cProd"))}</strong> ${escapeHtml(value(product,"xProd"))}</td></tr>
      ${row(`${Number(value(product,"qCom")).toLocaleString("pt-BR",{maximumFractionDigits:4})} ${value(product,"uCom")} × ${money(value(product,"vUnCom"))}`,money(value(product,"vProd")))}
      ${["vDesc","vFrete","vSeg","vOutro"].map((tag,index)=>Number(value(product,tag))?row(["Desconto","Frete","Seguro","Outras despesas"][index],money(value(product,tag))):"").join("")}`;
  }).join("");
  const adjustments=["vDesc","vFrete","vSeg","vOutro"].map((tag,index)=>Number(value(totals,tag))?row(["Descontos","Frete","Seguro","Outras despesas"][index],money(value(totals,tag))):"").join("");
  const totalWithTaxes=value(find(inf,"total"),"vNFTot")||value(totals,"vNF");
  const newTaxesAdded=Math.round((Number(totalWithTaxes)-Number(value(totals,"vNF")))*100)/100;
  const ibsTotals=find(inf,"IBSCBSTot"), simpleTotals=find(ibsTotals,"gTribSN");
  const taxRows=ibsTotals?[
    ...(find(ibsTotals,"gIBS")?[row("IBS",money(value(find(ibsTotals,"gIBS"),"vIBS"))),row("CBS",money(value(find(ibsTotals,"gCBS"),"vCBS")))]:[]),
    ...(simpleTotals?[row("IBS Simples",money(value(simpleTotals,"vIBSSN"))),row("CBS Simples",money(value(simpleTotals,"vCBSSN")))]:[]),
  ].join(""):"";
  const payments=all(pag,"detPag").map(part=>row(value(part,"xPag")||paymentLabels[value(part,"tPag")]||value(part,"tPag"),money(value(part,"vPag")))).join("");
  const customer=value(dest,"CNPJ")||value(dest,"CPF")||value(dest,"idEstrangeiro");
  const extra=value(find(inf,"infAdic"),"infCpl");
  const paper=width===58?58:80;
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>DANFE NFC-e ${escapeHtml(value(ide,"nNF"))}</title>
  <style>@page{margin:2mm}*{box-sizing:border-box}body{font:10px Arial,sans-serif;color:#000;width:${paper-6}mm;margin:0 auto}h1,h2,p{margin:4px 0}h1{font-size:13px}h2{font-size:11px}header,footer,.center{text-align:center}section{border-top:1px dashed #000;padding:5px 0}table{width:100%;border-collapse:collapse;table-layout:fixed}td{padding:2px 0;vertical-align:top;overflow-wrap:anywhere}.amount{text-align:right;width:37%;white-space:nowrap}.description{white-space:normal;overflow-wrap:anywhere;word-break:normal;padding-top:5px;border-top:1px dotted #bbb}.total{font-size:13px;font-weight:bold}.qr{width:32mm;height:32mm}.key{overflow-wrap:anywhere;font-size:10px}tr{break-inside:avoid}@media print{body{margin:0}}</style>
  <header>${environment==="2"?"<strong>EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO – SEM VALOR FISCAL</strong>":""}
    <h1>${escapeHtml(value(emit,"xNome"))}</h1><p>CNPJ ${escapeHtml(value(emit,"CNPJ"))} · IE ${escapeHtml(value(emit,"IE"))}</p>
    <p>${escapeHtml([value(address,"xLgr"),value(address,"nro"),value(address,"xCpl"),value(address,"xBairro"),value(address,"xMun"),value(address,"UF")].filter(Boolean).join(", "))}</p>
    <h2>Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica</h2>
    ${contingency?"<strong>EMITIDA EM CONTINGÊNCIA – Pendente de autorização</strong>":""}</header>
    <section><table>${items}</table></section><section><table>
    ${row("Qtd. total de itens",all(inf,"det").length)}${row("Subtotal",money(value(totals,"vProd")))}${adjustments}${newTaxesAdded>0?row("IBS/CBS acrescidos",money(newTaxesAdded)):""}
    <tr class="total"><td>Valor a pagar</td><td class="amount">${money(totalWithTaxes)}</td></tr>${payments}${row("Troco",money(value(pag,"vTroco")))}
    </table></section>
    <section class="center"><p>Consulte pela chave de acesso em</p><p class="key">${escapeHtml(value(supl,"urlChave"))}</p>
    <p class="key">${escapeHtml(key.match(/.{1,4}/g).join(" "))}</p>
    <p>${customer?"CONSUMIDOR: "+escapeHtml(customer+" "+value(dest,"xNome")):"CONSUMIDOR NÃO IDENTIFICADO"}</p>
    <p>NFC-e nº ${escapeHtml(value(ide,"nNF"))} Série ${escapeHtml(value(ide,"serie"))}</p>
    <p>Emissão: ${escapeHtml(new Date(value(ide,"dhEmi")).toLocaleString("pt-BR"))}</p>
    <p><img class="qr" src="${qr}" alt="QR Code de consulta fiscal"></p>
    ${value(prot,"nProt")?`<p>Protocolo de autorização: ${escapeHtml(value(prot,"nProt"))}</p><p>${escapeHtml(new Date(value(prot,"dhRecbto")).toLocaleString("pt-BR"))}</p>`:""}</section>
    <section>${taxRows?`<table>${taxRows}</table>`:""}<p>Tributos aproximados: ${money(value(totals,"vTotTrib"))}</p>${extra?`<p>${escapeHtml(extra)}</p>`:""}</section>
    <footer>Emitido por MV Sistemas</footer></html>`;
}

export async function printFiscalXml(xml,settings={}){
  const html=await fiscalReceiptHtml(xml,settings.width);
  if(window.electron?.printContent){
    const printers=await window.electron.listarImpressoras();
    const device=settings.name||printers.find(p=>p.isDefault)?.name;
    if(!device)throw new Error("Configure uma impressora fiscal no terminal.");
    const result=await window.electron.printContent(html,device);
    if(!result?.ok)throw new Error(result?.error||"Falha ao imprimir DANFE.");
    return;
  }
  const frame=document.createElement("iframe");
  frame.style.cssText="position:fixed;width:1px;height:1px;right:0;bottom:0;border:0";
  await new Promise((resolve,reject)=>{
    frame.onload=()=>{try{frame.contentWindow.focus();frame.contentWindow.print();resolve();}catch(error){reject(error);}finally{setTimeout(()=>frame.remove(),60000);}};
    frame.srcdoc=html;
    document.body.appendChild(frame);
  });
}

export async function printSaleFiscal(saleId,documentId,terminal,settings){
  const {data}=await api.get(`/api/restaurantes/varejo/pdv/fiscal/${saleId}/xml/${documentId}`,{
    headers:{"X-MV-Terminal":terminal},responseType:"text",
  });
  await printFiscalXml(data,settings);
}
