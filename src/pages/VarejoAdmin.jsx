import { useEffect, useState } from "react";
import { Alert, Button, Chip, MenuItem, Tab, Tabs, TextField } from "@mui/material";
import VarejoAutorizadores from "./VarejoAutorizadores";
import { api } from "../services/api";

const base = "/api/restaurantes/varejo";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
export const paymentName = { dinheiro: "Dinheiro", pix: "Pix", credito: "Crédito", debito: "Débito", misto: "Pagamento dividido" };
export const errorMessage = (error) => error.response?.data?.mensagem || error.response?.data?.message || error.message || "Serviço indisponível.";
export const amountOf = (value, decimals) => {
  if (!decimals) return /^\d{1,9}$/.test(value) ? Number(value) : NaN;
  if (!new RegExp(`^\\d{1,9}(?:[,.]\\d{1,${decimals}})?$`).test(value)) return NaN;
  return Math.round(Number(value.replace(",", ".")) * (10 ** decimals));
};

function Stock({ products, onStockUpdate }) {
  const [id, setId] = useState("");
  const [kind, setKind] = useState("entrada");
  const [count, setCount] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const product = products.find((item) => item.id === id);

  async function submit(event) {
    event.preventDefault();
    const units = product?.unidadeVenda === "kg" ? amountOf(count, 3) : /^\d{1,8}$/.test(count) ? Number(count) : NaN;
    if (!units || !note.trim() || !product) return setStatus({ error: true, text: "Confira o produto, a quantidade e o motivo." });
    setBusy(true);
    try {
      const { data } = await api.post(`${base}/estoque`, { produtoId: id, tipo: kind, quantidadeBase: units, motivo: note });
      onStockUpdate(data);
      setCount("");
      setNote("");
      setStatus({ text: "Movimento registrado." });
    } catch (error) { setStatus({ error: true, text: errorMessage(error) }); }
    finally { setBusy(false); }
  }

  return <>
    <header className="mv-retail-page-heading"><div><h1>Estoque</h1><p>Confira saldos e registre entradas ou saídas.</p></div></header>
    {status && <Alert severity={status.error ? "error" : "success"} sx={{ mb: 2 }}>{status.text}</Alert>}
    <form className="mv-retail-card mv-retail-editor" onSubmit={submit}>
      <h2>Movimentar estoque</h2>
      <div className="mv-retail-fields">
      <TextField label="Produto" size="small" select required value={id} onChange={(e) => setId(e.target.value)}>
        <MenuItem value="">Selecione</MenuItem>
        {products.map((item) => <MenuItem value={item.id} key={item.id}>{item.nome}</MenuItem>)}
      </TextField>
      <TextField label="Movimento" size="small" select value={kind} onChange={(e) => setKind(e.target.value)}>
        <MenuItem value="entrada">Entrada</MenuItem><MenuItem value="saida">Saída</MenuItem>
      </TextField>
      <TextField size="small" label={product?.unidadeVenda === "kg" ? "Quantidade (kg)" : "Quantidade (un.)"}
        inputProps={{ inputMode: product?.unidadeVenda === "kg" ? "decimal" : "numeric" }}
        value={count} onChange={(e) => setCount(e.target.value)} required />
      <TextField size="small" label="Motivo" inputProps={{ maxLength: 180 }} value={note} onChange={(e) => setNote(e.target.value)} required />
      </div>
      <div className="mv-retail-form-actions">
        {product && <span>Saldo atual: {number.format(product.quantidadeBase / (product.unidadeVenda === "kg" ? 1000 : 1))} {product.unidadeVenda}</span>}
        <Button type="submit" variant="contained" disabled={busy || !product}>Registrar movimento</Button>
      </div>
    </form>
    <div className="mv-retail-card mv-retail-list">
      <header className="mv-retail-list-heading"><h2>Saldo dos produtos</h2><span>{products.length} itens</span></header>
      {!products.length && <p>Nenhum produto cadastrado.</p>}
      {products.map((item) => <div key={item.id}>
        <span><strong>{item.nome}</strong>{item.sku && <small>SKU {item.sku}</small>}</span>
        {item.quantidadeBase <= 0 ? <Chip label="Sem estoque" size="small" variant="outlined" /> :
          item.estoqueMinimoBase > 0 && item.quantidadeBase <= item.estoqueMinimoBase &&
          <Chip label="Abaixo ou no mínimo" size="small" color="warning" variant="outlined" />}
        <span>{number.format(item.quantidadeBase / (item.unidadeVenda === "kg" ? 1000 : 1))} {item.unidadeVenda}</span>
      </div>)}
    </div>
  </>;
}

function Finance() {
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { data } = await api.get(`${base}/financeiro`, { params: { inicio: start, fim: end } });
      setReport(data);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <>
    <header className="mv-retail-page-heading"><div><h1>Financeiro</h1><p>Consulte as vendas e os recebimentos por período.</p></div></header>
    {error && <Alert severity="error">{error}</Alert>}
    <form className="mv-retail-card mv-retail-editor" onSubmit={load}>
      <h2>Período</h2>
      <div className="mv-retail-fields">
      <TextField type="date" size="small" label="Início" slotProps={{ inputLabel: { shrink: true } }} required value={start} onChange={(e) => setStart(e.target.value)} />
      <TextField type="date" size="small" label="Fim" slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: start } }} required value={end} onChange={(e) => setEnd(e.target.value)} />
      </div>
      <div className="mv-retail-form-actions"><Button variant="contained" type="submit" disabled={busy}>Consultar vendas</Button></div>
    </form>
    {report && <>
      <div className="mv-retail-card mv-retail-list">
        <h2>Recebimentos líquidos por forma de pagamento</h2>
        {report.formas.map((item) => <div key={item.formaPagamento}>
          <span>{paymentName[item.formaPagamento]} · {item.vendas} venda(s)</span><strong>{money.format(item.total)}</strong>
        </div>)}
        <div><strong>Total recebido</strong><strong>{money.format(report.formas.reduce((sum, item) => sum + Number(item.total), 0))}</strong></div>
      </div>
      <div className="mv-retail-card mv-retail-list">
        <h2>Totais por caixa e operador</h2>
        {(report.caixas || []).map((row, index) => <div key={index}>
          <span><strong>{row.numero ? `Caixa ${row.numero}` : "Caixa anterior"} · {row.operadorNome}</strong><small>{row.turnos} turno(s)</small></span>
          <span>Sangrias {money.format(row.sangrias)}<small>Suprimentos {money.format(row.suprimentos)}</small></span>
          <span><strong>{money.format(row.totalVendas)}</strong><small>Diferença {money.format(row.diferenca)}</small></span>
        </div>)}
        {!report.caixas?.length && <p>Nenhum turno fechado no período.</p>}
      </div>
      <div className="mv-retail-card mv-retail-list">
        <h2>Fechamentos por caixa e operador</h2>
        {(report.fechamentos || []).map((turn) => <div key={turn.id}>
          <span><strong>{turn.numero ? `Caixa ${turn.numero}` : "Caixa anterior"} · {turn.operadorNome}</strong>
            <small>{new Date(turn.fechadoEm).toLocaleString("pt-BR")}</small></span>
          <span>Contado {money.format(turn.saldoFinalInformado)}<small>Esperado {money.format(turn.totalEsperadoDinheiro)}</small></span>
          <strong>Diferença {money.format(turn.diferenca)}</strong>
        </div>)}
        {!report.fechamentos?.length && <p>Nenhum turno fechado no período.</p>}
      </div>
      <div className="mv-retail-card mv-retail-list">
        <h2>Últimas vendas do período</h2>
        {report.vendas.map((sale) => <div key={sale.id}>
          <span><strong>{sale.numero}</strong><small>{new Date(sale.data).toLocaleString("pt-BR")} · {sale.operador || "Caixa"}</small></span>
          <span>{paymentName[sale.pagamento]}</span><strong>{money.format(sale.total)}</strong>
        </div>)}
        {!report.vendas.length && <p>Nenhuma venda no período.</p>}
      </div>
    </>}
  </>;
}

function Users() {
  const [area, setArea] = useState("operadores");
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ nome: "", email: "", senha: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.get(`${base}/usuarios`, { signal: controller.signal }).then(({ data }) => setUsers(data))
      .catch((error) => { if (!controller.signal.aborted) setError(errorMessage(error)); });
    return () => controller.abort();
  }, []);
  async function save(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { data } = await api.post(`${base}/usuarios`, form);
      setUsers((current) => [...current, data]);
      setForm({ nome: "", email: "", senha: "" });
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function toggle(user) {
    setError("");
    setBusy(true);
    try {
      const { data } = await api.patch(`${base}/usuarios/${user.id}`, { ativo: !user.ativo });
      setUsers((current) => current.map((item) => item.id === data.id ? data : item));
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <>
    <header className="mv-retail-page-heading">
      <div><h1>Usuários</h1><p>Gerencie quem entra no PDV e quem autoriza operações.</p></div>
      {area === "operadores" && <Button variant="outlined" onClick={() => setArea("pins")}>Cadastrar PIN de cancelamento</Button>}
    </header>
    <Tabs value={area} onChange={(_, next) => setArea(next)} sx={{ mb: 2 }} variant="scrollable">
      <Tab value="operadores" label="Operadores do PDV" /><Tab value="pins" label="PINs de autorização" />
    </Tabs>
    {area === "pins" ? <VarejoAutorizadores /> : <>
    {error && <Alert severity="error">{error}</Alert>}
    <form className="mv-retail-card mv-retail-editor" onSubmit={save}>
      <h2>Novo usuário de terminal</h2>
      <div className="mv-retail-fields">
      <TextField size="small" label="Nome" required value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
      <TextField size="small" label="E-mail" type="email" autoComplete="off" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      <TextField size="small" label="Senha inicial" type="password" autoComplete="new-password" required value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} />
      </div>
      <div className="mv-retail-form-actions"><Button variant="contained" type="submit" disabled={busy}>Criar usuário do PDV</Button></div>
    </form>
    <div className="mv-retail-card mv-retail-list">
      <header className="mv-retail-list-heading"><h2>Usuários de terminal</h2><span>{users.length} cadastrados</span></header>
      {!users.length && <p>Nenhum operador cadastrado.</p>}
      {users.map((user) => <div key={user.id}><span><strong>{user.nome}</strong><small>{user.email}</small></span>
        <Chip size="small" label={user.ativo ? "Ativo" : "Inativo"} variant="outlined" />
        <Button onClick={() => toggle(user)} disabled={busy}>{user.ativo ? "Desativar" : "Ativar"}</Button></div>)}
    </div>
    </>}
  </>;
}

export default function VarejoAdmin({ section, products, onStockUpdate }) {
  if (section === "finance") return <Finance />;
  if (section === "users") return <Users />;
  return <Stock products={products} onStockUpdate={onStockUpdate} />;
}
