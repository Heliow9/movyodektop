const money = value => new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(Number(value)||0);
const safe = value => String(value ?? "").replace(/[&<>"']/g, char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));

export function mensalistaReceiptHtml(extrato,nomeRestaurante,paperWidth="80") {
  const contas=extrato.contas || [];
  const total=contas.reduce((sum,c)=>sum+Math.round(Number(c.saldo)*100),0)/100;
  const rows=contas.map(c=>`<tr><td>${safe(c.dataCompra)}<br>${safe(c.descricao)}${c.id===extrato.contaAtualId?" <b>(Atual)</b>":""}</td><td>${money(c.valorOriginal)}</td><td>${money(c.saldo)}</td></tr>`).join("");
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><style>@page{margin:3mm}body{font:12px Arial,sans-serif;width:${String(paperWidth)==="58"?"48":"70"}mm;margin:auto;color:#000}h2,p{text-align:center;margin:6px 0}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{padding:5px 2px;border-bottom:1px dashed #666;text-align:left;overflow-wrap:anywhere}td:nth-child(n+2),th:nth-child(n+2){text-align:right;width:23%}h3{text-align:right}</style><h2>${safe(nomeRestaurante)}</h2><p>EXTRATO DE COMPRAS A PRAZO</p><p>Cliente: <b>${safe(extrato.cliente?.nome)}</b></p><table><thead><tr><th>Data / compra</th><th>Valor</th><th>Saldo</th></tr></thead><tbody>${rows}</tbody></table><h3>Total em aberto: ${money(total)}</h3><p>MV Sistemas</p></html>`;
}

export async function printMensalistaReceipt(extrato,nomeRestaurante,settings={}) {
  const html=mensalistaReceiptHtml(extrato,nomeRestaurante,settings.paperWidth);
  if(window.electron?.printContent){
    const printers=await window.electron.listarImpressoras();
    const device=settings.printerName || localStorage.getItem("impressoraSelecionada") || printers.find(p=>p.isDefault)?.name;
    if(!device)throw new Error("Configure uma impressora para o extrato.");
    const result=await window.electron.printContent(html,device);
    if(!result?.ok)throw new Error(result?.error || "Falha na impressão do extrato.");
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
