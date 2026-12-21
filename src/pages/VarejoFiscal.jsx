import { useCallback, useEffect, useState } from "react";
import { Alert, Button, MenuItem, Tab, Tabs, TextField } from "@mui/material";
import { api } from "../services/api";
import { errorMessage, paymentName } from "./VarejoAdmin";
import RestauranteSmartDfe from "./RestauranteSmartDfe";

const retailBase = "/api/restaurantes/varejo/fiscal";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthNow = () => new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", timeZone: "America/Sao_Paulo" })
  .format(new Date());
const statusName = {
  autorizada: "Autorizada em homologação", rejeitada: "Rejeitada", processando: "Processando", pendente: "Pendente",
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
      <div className="mv-retail-fields" style={{ marginTop: 14 }}>
        {Object.entries(taxes).map(([key, [label, length]]) => <TextField key={key} size="small" label={label}
          required={key !== "cest"} value={draft[key] || ""} inputProps={{ inputMode: "numeric", maxLength: length }}
          onChange={(e) => setDraft({ ...draft, [key]: e.target.value.replace(/\D/g, "") })} />)}
      </div>
      <div className="mv-retail-form-actions"><Button type="submit" variant="contained" disabled={busy}>Salvar classificação</Button></div>
    </>}
  </form>;
}

function CertificateSettings({ base }) {
  const [current, setCurrent] = useState(null);
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    api.get(`${base}/certificado`, { signal: abort.signal }).then(({ data }) => setCurrent(data))
      .catch((err) => { if (!abort.signal.aborted) setNotice({ error: true, text: errorMessage(err) }); });
    return () => abort.abort();
  }, [base]);
  async function save(event) {
    event.preventDefault();
    if (!file || !password || busy) return;
    setBusy(true);
    setNotice(null);
    const form = new FormData();
    form.append("certificado", file);
    form.append("senha", password);
    try {
      const { data } = await api.post(`${base}/certificado`, form);
      setCurrent(data);
      setFile(null);
      setNotice({ text: "Certificado validado e guardado no servidor da loja." });
    } catch (err) { setNotice({ error: true, text: errorMessage(err) }); }
    finally { setPassword(""); setBusy(false); }
  }
  return <form className="mv-retail-card mv-retail-editor" onSubmit={save}>
    <h2>Certificado digital A1</h2>
    {current?.cadastrado && <p>Arquivo cadastrado: <strong>{current.nome}</strong></p>}
    {notice && <Alert severity={notice.error ? "error" : "success"}>{notice.text}</Alert>}
    <div className="mv-retail-cash-actions" style={{ marginTop: 12 }}>
      <Button component="label" variant="outlined" disabled={busy}>Selecionar certificado
        <input type="file" hidden accept=".pfx,.p12" onChange={(e) => { setFile(e.target.files[0] || null); e.target.value = ""; }} />
      </Button>
      {file && <span>{file.name}</span>}
      <TextField type="password" size="small" label="Senha do certificado" autoComplete="new-password"
        value={password} onChange={(e) => setPassword(e.target.value)} />
      <Button type="submit" variant="contained" disabled={busy || !file || !password}>Validar e guardar</Button>
    </div>
    <p>O arquivo e a senha ficam criptografados no servidor da loja. A ativação da emissão no provedor é feita separadamente.</p>
  </form>;
}

export default function VarejoFiscal({ restaurant = false,companyConfig,onOpenProducts }) {
  const base = restaurant ? "/api/restaurantes/fiscal" : retailBase;
  const [tab, setTab] = useState("nfce");
  const [month, setMonth] = useState(monthNow);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState(null);
  const [revision, setRevision] = useState(0);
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
  const issue = (sale, operation) => run(sale.id, async () => {
    const { data } = await api.post(`${base}/nfce/${sale.id}/${operation}`);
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
      <Tab label="Certificado e produtos" value="data" />
      {restaurant && <Tab label="SmartDFe" value="smartdfe" />}
    </Tabs>
    {notice && <Alert severity={notice.error ? "error" : "info"} sx={{ mb: 2 }}>{notice.text}</Alert>}
    {tab === "nfce" && <section className="mv-retail-card mv-retail-list">
      <h2>NFC-e em teste</h2>
      {report?.ambiente === "simulacao" && <Alert severity="info">
        Simulação local. Nenhum documento é enviado à SEFAZ.
        {report.provedor === "smartdfe" && " SmartDFe preparado para o token de homologação da Elgin."}
      </Alert>}
      {report?.ambiente === "desabilitado" && <Alert severity="warning">{report.aviso ||
        "A emissão aguarda a configuração da conta de homologação no servidor."}</Alert>}
      {report?.ambiente === "homologacao" && <Alert severity="info">
        {({ elgin: "Elgin Veraciti · FocusNFE", smartdfe: "Elgin SmartDFe" })[report.provedor] || "Focus NFe"} em homologação.
      </Alert>}
      {report && !report.vendas.length && <p>{restaurant ? "Nenhuma venda paga de balcão nesta competência." : "Nenhuma venda nesta competência."}</p>}
      {report?.vendas.map((sale) => <div key={sale.id}>
        <span><strong>Venda {sale.numero} · {money.format(sale.total)}</strong>
          <small>{new Date(sale.data).toLocaleString("pt-BR")} · {paymentName[sale.formaPagamento] || sale.formaPagamento}</small>
          <small>{statusName[sale.status] || "Aguardando emissão"}</small></span>
        <span className="mv-retail-cash-actions">
          {(!sale.status || ["pendente", "rejeitada"].includes(sale.status)) &&
            <Button variant="outlined" disabled={Boolean(busy) || report.ambiente === "desabilitado"}
              onClick={() => issue(sale, "emitir")}>{report.ambiente === "simulacao" ? "Simular NFC-e" : "Emitir em homologação"}</Button>}
          {sale.status && sale.ambiente === "homologacao" &&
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
          {restaurant && doc.tipo === "saida" && doc.status === "autorizada" &&
            <Button disabled={Boolean(busy)} onClick={() => download(`danfe/${doc.id}`, `DANFE-${doc.chave}.pdf`)}>Baixar DANFE</Button>}
        </span>}
      </div>)}
    </section>}
    {tab === "month" && <section className="mv-retail-card mv-retail-editor">
      <h2>Pacote mensal para conferência</h2>
      <p>O ZIP reúne os XMLs arquivados, as vendas, os caixas, as movimentações e a relação de documentos da competência.</p>
      {report?.resumo && <dl className="mv-retail-cash-summary">
        <div><dt>Vendas registradas</dt><dd>{report.resumo.vendas}</dd></div>
        <div><dt>Total em vendas</dt><dd>{money.format(report.resumo.total)}</dd></div>
        <div><dt>Vendas sem NFC-e autorizada em homologação</dt><dd>{report.resumo.semAutorizacao}</dd></div>
      </dl>}
      <Button variant="contained" disabled={!month || Boolean(busy)}
        onClick={() => download(`fechamento/${month}`, `MV-fechamento-${month}.zip`)}>Baixar fechamento mensal</Button>
    </section>}
    {tab === "data" && <><CertificateSettings base={base} />{restaurant?<FiscalProducts base={base}/>:<div className="mv-retail-card mv-retail-editor"><h2>Tributação dos produtos</h2><p>Os dados de saída, IBS/CBS e informações das compras ficam no cadastro de cada produto do Varejo.</p><Button variant="contained" onClick={onOpenProducts}>Abrir cadastro de produtos</Button></div>}</>}
    {restaurant && tab === "smartdfe" &&
      <RestauranteSmartDfe base={base} onSaved={() => setRevision((previous) => previous + 1)} />}
  </>;
}
