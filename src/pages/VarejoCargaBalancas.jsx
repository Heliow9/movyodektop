import { useEffect, useState } from "react";
import { Alert, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel } from "@mui/material";
import { api } from "../services/api";
import { errorMessage } from "./VarejoAdmin";

const endpoint = "/api/restaurantes/varejo/balancas-etiquetadoras";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const code = (number) => String(number).padStart(2, "0");
const status = {
  recebida: { label: "Recebida", color: "success" },
  aguardando: { label: "Aguardando confirmação", color: "warning" },
  falha_comunicacao: { label: "Falha de comunicação", color: "error" },
  sem_retorno: { label: "Sem retorno", color: "warning" },
  desativada: { label: "Desativada", color: "default" },
  inconclusiva: { label: "Sem confirmação da carga", color: "warning" },
  enviando: { label: "Envio sem confirmação", color: "warning" },
};

function toggle(selected, id) {
  return selected.includes(id) ? selected.filter((key) => key !== id) : [...selected, id];
}

function LoadStatus({ job, busy, refresh }) {
  const received = job.balancas.filter((scale) => scale.status === "recebida").length;
  return <article className="mv-retail-mgv-job">
    <div className="mv-retail-list-heading">
      <div>
        <strong>{new Date(job.createdAt).toLocaleString("pt-BR")}</strong>
        <small>{job.produtos.length} produto(s) · {received} de {job.balancas.length} balanças confirmadas</small>
      </div>
      <Button size="small" disabled={busy || !job.balancas.some((scale) => scale.cargaEsperada && scale.status !== "recebida")}
        onClick={() => refresh(job._id)}>Consultar retorno</Button>
    </div>
    {job.mensagem && <Alert severity="warning">{job.mensagem}</Alert>}
    <ul className="mv-retail-mgv-rows">
      {job.balancas.map((scale) => <li key={scale.codigo}>
        <div><strong>{code(scale.codigo)} · {scale.nome || scale.modelo || "Balança Toledo"}</strong>
          {scale.cargaEsperada && <small>Carga {scale.cargaEsperada}</small>}
        </div>
        <Chip size="small" {...(status[scale.status] || status.inconclusiva)} />
      </li>)}
    </ul>
    <details className="mv-retail-mgv-items">
      <summary>Ver produtos e preços enviados</summary>
      <ul className="mv-retail-mgv-rows">{job.produtos.map((item) => <li key={item.id}>
        <span>{item.codigoBalanca} · {item.nome}</span><strong>{money.format(item.preco)}/kg</strong>
      </li>)}</ul>
    </details>
  </article>;
}

export default function VarejoCargaBalancas() {
  const [data, setData] = useState(null);
  const [products, setProducts] = useState([]);
  const [scales, setScales] = useState([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");

  async function load(signal) {
    setBusy(true);
    setError("");
    try {
      const { data: result } = await api.get(endpoint, { signal });
      setData(result);
      setProducts((current) => current.filter((id) => result.produtos?.some((product) => product.id === id)));
      setScales((current) => current.filter((id) => result.balancas?.some((scale) => scale.codigo === id && scale.ativa)));
    } catch (err) {
      if (!signal?.aborted) setError(errorMessage(err));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, []);

  async function submit() {
    setConfirm(false);
    setBusy(true);
    setError("");
    try {
      const { data: job } = await api.post(endpoint + "/cargas", { produtos: products, balancas: scales }, { timeout: 120000 });
      setData((current) => ({ ...current, cargas: [job, ...current.cargas].slice(0, 10) }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function refresh(id) {
    setBusy(true);
    setError("");
    try {
      const { data: job } = await api.post(endpoint + "/cargas/" + id + "/status");
      setData((current) => ({ ...current, cargas: current.cargas.map((row) => row._id === id ? job : row) }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const enabled = data && data.modo !== "desativado";
  return <section>
    <header className="mv-retail-page-heading">
      <div><h1>Balanças etiquetadoras</h1><p>Carga de produtos e preços via Toledo MGV6</p></div>
      <Button variant="outlined" disabled={busy} onClick={() => load()}>Atualizar lista</Button>
    </header>
    {error && <Alert severity="error">{error}</Alert>}
    {!data && busy && <p role="status">Consultando o servidor…</p>}
    {data?.modo === "desativado" && <Alert severity="info">Habilite a integração Toledo MGV6 no servidor da loja para preparar a carga.</Alert>}
    {enabled && <>
      <Alert severity={data.modo === "simulacao" ? "info" : "warning"}>
        {data.modo === "simulacao" ? "Homologação com balanças simuladas." : "Homologação com o MGV6 configurado neste servidor."}{" "}
        Loja MGV {data.loja} · Departamento {code(data.departamento)}
      </Alert>
      {data.aviso && <Alert severity="warning">{data.aviso}</Alert>}
      <div className="mv-retail-mgv-grid">
        <section className="mv-retail-card">
          <div className="mv-retail-list-heading"><h2>Produtos por peso</h2>
            <Button size="small" disabled={busy || !data.produtos.length || data.produtos.length > 1000}
              onClick={() => setProducts(products.length === data.produtos.length ? [] : data.produtos.map((p) => p.id))}>
              {products.length === data.produtos.length && products.length > 0 ? "Desmarcar todos" : "Selecionar todos"}
            </Button>
          </div>
          <ul className="mv-retail-mgv-rows mv-retail-mgv-scroll">
            {data.produtos.map((product) => <li key={product.id}>
              <FormControlLabel control={<Checkbox size="small" disabled={busy} checked={products.includes(product.id)}
                onChange={() => setProducts(toggle(products, product.id))} />}
                label={<><strong>{product.nome}</strong><small>PLU {product.codigoBalanca}</small></>} />
              <strong>{money.format(product.preco)}/kg</strong>
            </li>)}
          </ul>
          {!data.produtos.length && <p>Cadastre um PLU nos produtos vendidos por peso.</p>}
        </section>
        <section className="mv-retail-card">
          <div className="mv-retail-list-heading"><h2>Destinos</h2><span>{scales.length} selecionada(s)</span></div>
          <ul className="mv-retail-mgv-rows mv-retail-mgv-scroll">
            {data.balancas.map((scale) => <li key={scale.codigo}>
              <FormControlLabel control={<Checkbox size="small" disabled={busy || !scale.ativa} checked={scales.includes(scale.codigo)}
                onChange={() => setScales(toggle(scales, scale.codigo))} />}
                label={<><strong>{code(scale.codigo)} · {scale.nome || scale.modelo || "Balança Toledo"}</strong>
                  <small>{[scale.nome && scale.modelo, scale.ip].filter(Boolean).join(" · ")}</small></>} />
              {!scale.ativa && <Chip size="small" label="Desativada" />}
              {scale.ativa && scale.estado === 3 && <Chip size="small" color="error" label="Sem comunicação" />}
            </li>)}
          </ul>
          {!data.balancas.length && <p>Nenhuma balança encontrada neste departamento.</p>}
          <Button variant="contained" disabled={busy || !products.length || products.length > 1000 || !scales.length}
            onClick={() => setConfirm(true)}>Enviar carga</Button>
        </section>
      </div>
      <section className="mv-retail-card">
        <div className="mv-retail-list-heading"><h2>Histórico de cargas</h2></div>
        {data.cargas.length ? data.cargas.map((job) => <LoadStatus key={job._id} job={job} busy={busy} refresh={refresh} />)
          : <p>Nenhuma carga registrada.</p>}
      </section>
    </>}
    <Dialog open={confirm} onClose={() => setConfirm(false)} fullWidth maxWidth="xs">
      <DialogTitle>Enviar carga de produtos e preços?</DialogTitle>
      <DialogContent>{products.length} produto(s) selecionado(s) para {scales.length} balança(s).
        O MGV6 transmite o catálogo do departamento para os destinos marcados.</DialogContent>
      <DialogActions><Button onClick={() => setConfirm(false)}>Voltar</Button>
        <Button variant="contained" onClick={submit}>Confirmar envio</Button>
      </DialogActions>
    </Dialog>
  </section>;
}
