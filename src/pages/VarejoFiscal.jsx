import { useCallback, useEffect, useState } from "react";
import { Alert, Button, MenuItem, Tab, Tabs, TextField } from "@mui/material";
import { api } from "../services/api";
import { errorMessage, paymentName } from "./VarejoAdmin";
import RestauranteSmartDfe from "./RestauranteSmartDfe";
import VarejoFiscalFields from "./VarejoFiscalFields";
import { retailDeviceId } from "./VarejoCaixa";
import { printFiscalXml } from "../services/fiscalReceipt";

const retailBase = "/api/restaurantes/varejo/fiscal";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthNow = () => new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", timeZone: "America/Sao_Paulo" })
  .format(new Date());
const statusName = {
  autorizada: "Autorizada", contingencia: "Emitida em contingência", rejeitada: "Rejeitada", processando: "Processando", pendente: "Pendente",
  simulada: "Simulação local", com_protocolo: "Com protocolo", sem_protocolo: "Sem protocolo",
};
const taxes = { ncm: ["NCM", 8], cest: ["CEST", 7], cfop: ["CFOP", 4], origem: ["Origem ICMS", 1],
  csosn: ["CSOSN", 3], pis: ["CST PIS", 2], cofins: ["CST COFINS", 2] };

function saveDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function FiscalProducts({ base }) {
  const [products, setProducts] = useState([]);
  const [regime,setRegime] = useState("");
  const [taxTab,setTaxTab] = useState("fiscal");
  useEffect(()=>{api.get(base+"/smartdfe").then(({data})=>setRegime(data.emitente?.regime||"simples")).catch(()=>setRegime(""));},[base]);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState({});
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.get(`${base}/produtos`, { signal: controller.signal }).then(({ data }) => setProducts(data))
      .catch((err) => { if (!controller.signal.aborted) setNotice({ error: true, text: errorMessage(err) }); });
    return () => controller.abort();
  }, [base]);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await api.put(`${base}/produtos/${selected}`, draft);
      setProducts((old) => old.map((row) => row.id === selected ? data : row));
      setNotice({ text: "Classificação fiscal salva." });
    } catch (err) { setNotice({ error: true, text: errorMessage(err) }); }
    finally { setBusy(false); }
  }
  return <form className="mv-retail-card mv-retail-editor" onSubmit={save}>
    <h2>Classificação dos produtos</h2>
    {notice && <Alert severity={notice.error ? "error" : "success"}>{notice.text}</Alert>}
    <p>Preencha os códigos orientados pelo responsável fiscal. A emissão inicial atende à configuração de Simples Nacional suportada no servidor.</p>
    <TextField select fullWidth size="small" label="Produto" value={selected} onChange={(e) => {
      setSelected(e.target.value); setDraft(products.find((row) => row.id === e.target.value)?.fiscal || {}); setNotice(null);
    }}>
      <MenuItem value="">Escolher produto</MenuItem>
      {products.map((row) => <MenuItem key={row.id} value={row.id}>{row.nome}</MenuItem>)}
    </TextField>
    {selected && <>
      <Tabs value={taxTab} onChange={(_,tab)=>setTaxTab(tab)}><Tab value="fiscal" label="Fiscal"/><Tab value="ibs" label="IBS e CBS"/></Tabs>
      <VarejoFiscalFields value={draft} onChange={setDraft} regime={regime} tab={taxTab} disabled={busy}/>
      <div className="mv-retail-form-actions"><Button type="submit" variant="contained" disabled={busy}>Salvar classificação</Button></div>
    </>}
  </form>;
}

export async function smartDFeCall(command) {
  if (window.electron?.chamarSmartDFe) return window.electron.chamarSmartDFe(command);
  if (import.meta.env.DEV && window.location.hostname === "127.0.0.1") {
    const response = await fetch("/api/homologacao/smartdfe", {
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(command),
    });
    const data=await response.json();
    if(!response.ok)throw new Error(data.mensagem||"SmartDFe indisponível.");
    return data;
  }
  throw new Error("Abra o MV Sistemas Desktop no terminal com o SmartDFe instalado.");
}

export default function VarejoFiscal({ restaurant = false,companyConfig,onOpenProducts,onOpenSettings,printer }) {
  const base = restaurant ? "/api/restaurantes/fiscal" : retailBase;
  const [tab, setTab] = useState("nfce");
  const [month, setMonth] = useState(monthNow);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);
  const [revision, setRevision] = useState(0);
  const [fiscalDiagnostic, setFiscalDiagnostic] = useState(null);
  const [smartStatus,setSmartStatus]=useState("checking");
  const checkSmart=useCallback(async()=>{
    setSmartStatus("checking");
    try{const status=await smartDFeCall({command:"status"});setSmartStatus(status.online?"online":"offline");}
    catch{setSmartStatus("offline");}
  },[]);
  useEffect(()=>{checkSmart();},[checkSmart]);
  useEffect(() => {
    if (!month) return undefined;
    const controller = new AbortController();
    api.get(base, { params: { mes: month }, signal: controller.signal })
      .then(({ data }) => setReport(data))
      .catch((err) => { if (!controller.signal.aborted) setNotice({ error: true, text: errorMessage(err) }); });
    return () => controller.abort();
  }, [base, month, revision]);

  const run = useCallback(async (key, callback) => {
    setBusy(key);
    setNotice(null);
    try { await callback(); }
    catch (err) {
      let details = err;
      if (err.response?.data instanceof Blob && err.response.data.type.includes("json")) {
        const message = await err.response.data.text().then(JSON.parse).catch(() => null);
        if (message?.mensagem) details = new Error(message.mensagem);
      }
      setNotice({ error: true, text: errorMessage(details) });
    } finally { setBusy(""); }
  }, []);

  const download = (url, name) => run(url, async () => {
    const { data } = await api.get(`${base}/${url}`, { responseType: "blob" });
    saveDownload(data, name);
  });
  const printDanfe = (doc) => run(doc.id, async () => {
    const {data} = await api.get(`${base}/xml/${doc.id}`,{responseType:"text"});
    await printFiscalXml(data,printer);
    setNotice({text:"DANFE enviado para impressão."});
  });
  const issue = (sale, operation) => run(sale.id, async () => {
    let data;
    setFiscalDiagnostic(null);
    if(report?.provedor==="native"&&(!sale.provedor||sale.provedor==="native")){
      const terminal=retailDeviceId();
      const prepared=(await api.post(`${base}/nfce/${sale.id}/nativo/preparar`,{action:operation,terminal})).data;
      if(prepared.done)data=prepared.done;
      else{
        let response=null;
        let communicationError=null;
        const endpoint = prepared.command === "emit" ? `/api/v1/nfce/xml/${prepared.uuid}`
          : prepared.chave ? `/api/v1/nfce/${prepared.chave}` : `/api/v1/nfce/authorization/status/${prepared.uuid}`;
        try{response=await smartDFeCall({command:prepared.command,uuid:prepared.uuid,xml:prepared.xml,chave:prepared.chave});}
        catch(error){ communicationError=error.message; }
        if(communicationError || String(response?.cStat)!=="100"){
          setFiscalDiagnostic({
            dataHora:new Date().toISOString(), venda:sale.numero, ambiente:report.ambiente,
            uuid:prepared.uuid, metodo:prepared.command==="emit"?"POST":"GET",
            url:"http://127.0.0.1:8781"+endpoint, retorno:response, erroComunicacao:communicationError,
          });
        }
        data=(await api.post(`${base}/nfce/${sale.id}/nativo/resultado`,{
          documentId:prepared.documentId,uuid:prepared.uuid,terminal,response,
        },{timeout:90000})).data;
      }
    }else data=(await api.post(`${base}/nfce/${sale.id}/${operation}`)).data;
    setNotice({ error: data.status === "rejeitada", text: data.mensagem || statusName[data.status] });
    setRevision((previous) => previous + 1);
  });
  const upload = (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    run("xml", async () => {
      const form = new FormData();
      form.append("xml", file);
      const { data } = await api.post(`${base}/xml`, form);
      setMonth(data.competencia);
      setNotice({ text: data.repetido ? "Este XML já está no arquivo fiscal." : "XML arquivado." });
      setRevision((previous) => previous + 1);
    });
  };

  return <>
    <header className="mv-retail-page-heading"><div><h1>Fiscal e contábil</h1></div>
      <TextField type="month" size="small" label="Competência" value={month}
        slotProps={{ inputLabel: { shrink: true } }} onChange={(event) => { setReport(null); setNotice(null); setMonth(event.target.value); }} />
    </header>
    <Tabs value={tab} onChange={(_, value) => { setTab(value); setNotice(null); }} variant="scrollable" sx={{ mb: 2 }}>
      <Tab label="NFC-e" value="nfce" /><Tab label="Arquivo de XMLs" value="xml" />
      {!restaurant && <Tab label="Fechamento mensal" value="month" />}
      <Tab label="Dados fiscais dos produtos" value="data" />
      {restaurant && <Tab label="SmartDFe" value="smartdfe" />}
    </Tabs>
    {notice && <Alert severity={notice.error ? "error" : "info"} sx={{ mb: 2 }}>{notice.text}</Alert>}
    {tab === "nfce" && fiscalDiagnostic && <Alert severity="info" sx={{ mb: 2 }}
      action={<Button color="inherit" onClick={() => saveDownload(new Blob([JSON.stringify(fiscalDiagnostic, null, 2)], {type:"application/json"}), `SmartDFe-${fiscalDiagnostic.uuid}.json`)}>Salvar JSON</Button>}>
      Retorno do SmartDFe disponível para diagnóstico.
    </Alert>}
    {tab === "nfce" && <section className="mv-retail-card mv-retail-list">
      <h2>Emissão de NFC-e</h2>
      <Alert severity={smartStatus==="online"?"success":smartStatus==="checking"?"info":"warning"}
        action={<Button color="inherit" size="small" onClick={checkSmart}>Verificar conexão</Button>}>
        {smartStatus==="online"?"SmartDFe conectado neste terminal (127.0.0.1:8781).":
          smartStatus==="checking"?"Verificando o SmartDFe instalado...":"SmartDFe indisponível neste terminal. Confira o programa da Elgin."}
      </Alert>
      <p>Certificado, licença e autorização de emissão são gerenciados pelo SmartDFe da Elgin. O MV utiliza os dados fiscais da empresa e gera o XML da venda.</p>
      {report?.aviso && <Alert severity="warning"
        action={<Button color="inherit" onClick={restaurant?()=>setTab("smartdfe"):onOpenSettings}>Dados da empresa</Button>}>
        {report.aviso}
      </Alert>}
      {report?.ambiente==="homologacao"&&<Alert severity="info">XML de homologação (tpAmb 2). Confira se o emissor Elgin está no mesmo ambiente antes de emitir.</Alert>}
      {report?.vendas.map((sale) => <div key={sale.id}>
        <span><strong>Venda {sale.numero} · {money.format(sale.total)}</strong>
          <small>{new Date(sale.data).toLocaleString("pt-BR")} · {paymentName[sale.formaPagamento] || sale.formaPagamento}</small>
          <small>{statusName[sale.status] || "Aguardando emissão"}</small></span>
        <span className="mv-retail-cash-actions">
          {(!sale.status || (sale.status==="rejeitada"&&(!sale.provedor||sale.provedor==="native"))) &&
            <Button variant="outlined" disabled={Boolean(busy) || (report.ambiente === "desabilitado" || (report.provedor==="native" && smartStatus!=="online"))}
              onClick={() => issue(sale, "emitir")}>{report.ambiente === "simulacao" ? "Simular NFC-e" : "Emitir NFC-e"}</Button>}
          {sale.status && sale.status !== "simulada" &&
            <Button disabled={Boolean(busy)} onClick={() => issue(sale, "consultar")}>Consultar</Button>}
        </span>
      </div>)}
    </section>}
    {tab === "xml" && <section className="mv-retail-card mv-retail-list">
      <header className="mv-retail-list-heading"><h2>Arquivo de XMLs</h2>
        <Button component="label" variant="outlined" disabled={Boolean(busy)}>Arquivar XML de entrada
          <input type="file" hidden accept=".xml,text/xml,application/xml" onChange={upload} />
        </Button>
      </header>
      {!report?.documentos.length && <p>Nenhum documento nesta competência.</p>}
      {report?.documentos.map((doc) => <div key={doc.id}>
        <span><strong>{doc.tipo === "entrada" ? "NF-e de entrada" : "NFC-e de saída"} {doc.numero} · {money.format(doc.valor)}</strong>
          <small>{doc.emitente} {statusName[doc.status] || doc.status} · {doc.ambiente === "origem" ? "XML de origem" : doc.ambiente}</small>
          {doc.chave && <small style={{ overflowWrap: "anywhere" }}>{doc.chave}</small>}</span>
        {doc.xmlDisponivel && <span className="mv-retail-cash-actions">
          <Button disabled={Boolean(busy)} onClick={() => download(`xml/${doc.id}`, `${doc.chave}.xml`)}>Baixar XML</Button>
          {doc.tipo === "saida" && ["autorizada","contingencia"].includes(doc.status) &&
            <>
              <Button disabled={Boolean(busy)} onClick={() => download(`danfe/${doc.id}`, `DANFE-${doc.chave}.pdf`)}>Baixar DANFE</Button>
              <Button disabled={Boolean(busy)} onClick={() => printDanfe(doc)}>Imprimir DANFE</Button>
            </>}
        </span>}
      </div>)}
    </section>}
    {tab === "month" && <section className="mv-retail-card mv-retail-editor">
      <h2>Pacote mensal para conferência</h2>
      <p>O ZIP reúne os XMLs arquivados, as vendas, os caixas, as movimentações e a relação de documentos da competência.</p>
      {report?.resumo && <dl className="mv-retail-cash-summary">
        <div><dt>Vendas registradas</dt><dd>{report.resumo.vendas}</dd></div>
        <div><dt>Total em vendas</dt><dd>{money.format(report.resumo.total)}</dd></div>
        <div><dt>Vendas sem NFC-e autorizada</dt><dd>{report.resumo.semAutorizacao}</dd></div>
      </dl>}
      <Button variant="contained" disabled={!month || Boolean(busy)}
        onClick={() => download(`fechamento/${month}`, `MV-fechamento-${month}.zip`)}>Baixar fechamento mensal</Button>
    </section>}
    {tab === "data" && <>{restaurant?<FiscalProducts base={base}/>:<div className="mv-retail-card mv-retail-editor"><h2>Tributação dos produtos</h2><p>Os dados de saída, IBS/CBS e informações das compras ficam no cadastro de cada produto do Varejo.</p><Button variant="contained" onClick={onOpenProducts}>Abrir cadastro de produtos</Button></div>}</>}
    {restaurant && tab === "smartdfe" &&
      <RestauranteSmartDfe base={base} onSaved={() => setRevision((previous) => previous + 1)} />}
  </>;
}
