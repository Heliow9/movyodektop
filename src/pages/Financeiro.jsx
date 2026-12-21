import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import AccountBalanceWalletRoundedIcon from "@mui/icons-material/AccountBalanceWalletRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import AssessmentRoundedIcon from "@mui/icons-material/AssessmentRounded";
import CalendarMonthRoundedIcon from "@mui/icons-material/CalendarMonthRounded";
import GroupsRoundedIcon from "@mui/icons-material/GroupsRounded";
import PaidRoundedIcon from "@mui/icons-material/PaidRounded";
import PointOfSaleRoundedIcon from "@mui/icons-material/PointOfSaleRounded";
import ReceiptLongRoundedIcon from "@mui/icons-material/ReceiptLongRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import Caixa from "./Caixa";
import {
  cancelarContaReceber,
  criarContasReceber,
  fetchClientesMensalistas,
  fetchContasReceber,
  fetchExtratoMensalista,
  fetchResumoFinanceiro,
  receberConta,
  salvarClienteMensalista,
} from "../services/api";

const TABS = ["visao-geral", "caixa", "mensalistas", "contas-a-receber", "relatorios"];
const TAB_LABELS = ["Visão geral", "Caixa", "Mensalistas", "Contas a receber", "Relatórios"];
const getRestauranteId = () => localStorage.getItem("_id") || localStorage.getItem("restauranteId") || "";
const today = () => new Date().toISOString().slice(0, 10);
const currentMonth = () => new Date().toISOString().slice(0, 7);
const money = (value) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateBR = (value) => {
  const source = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(source)) return "—";
  const [year, month, day] = source.split("-");
  return `${day}/${month}/${year}`;
};
const blankClient = () => ({ id: "", nome: "", telefone: "", email: "", documento: "", diaVencimento: 10, limiteCredito: "", status: "ativo", observacoes: "", endereco: {} });
const blankAccount = () => ({ clienteMensalistaId: "", descricao: "Compra fiada", valor: "", parcelas: 1, primeiroVencimento: today(), observacoes: "" });

function statusInfo(status) {
  const value = String(status || "em_aberto").toLowerCase();
  if (value === "paga") return { label: "Paga", color: "success" };
  if (value === "parcial") return { label: "Parcial", color: "info" };
  if (value === "vencida") return { label: "Vencida", color: "error" };
  if (value === "cancelada") return { label: "Cancelada", color: "default" };
  return { label: "Em aberto", color: "warning" };
}

function Kpi({ label, value, hint, icon, color }) {
  return (
    <Card elevation={0} sx={{ height: "100%", borderRadius: 3.5, border: "1px solid rgba(15,23,42,.08)", background: `radial-gradient(circle at 100% 0%,${color}16,transparent 55%),#fff` }}>
      <CardContent>
        <Box sx={{ width: 42, height: 42, borderRadius: 2.5, display: "grid", placeItems: "center", color, bgcolor: `${color}14` }}>{icon}</Box>
        <Typography sx={{ mt: 1.2, color: "#64748b", fontSize: 12, fontWeight: 850 }}>{label}</Typography>
        <Typography sx={{ color: "#0f172a", fontWeight: 950, fontSize: 24 }}>{value}</Typography>
        <Typography sx={{ color: "#94a3b8", fontSize: 11 }}>{hint}</Typography>
      </CardContent>
    </Card>
  );
}

export default function Financeiro() {
  const restauranteId = getRestauranteId();
  const navigate = useNavigate();
  const { aba } = useParams();
  const tab = Math.max(0, TABS.indexOf(aba || "visao-geral"));
  const [referencia, setReferencia] = useState(currentMonth());
  const [resumo, setResumo] = useState(null);
  const [clientes, setClientes] = useState([]);
  const [contas, setContas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);
  const [clientOpen, setClientOpen] = useState(false);
  const [clientForm, setClientForm] = useState(blankClient);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountForm, setAccountForm] = useState(blankAccount);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveForm, setReceiveForm] = useState({ conta: null, valor: "", metodo: "dinheiro", observacoes: "" });
  const [statusFilter, setStatusFilter] = useState("");
  const [extrato, setExtrato] = useState(null);

  const carregar = useCallback(async () => {
    if (!restauranteId) return;
    setLoading(true);
    try {
      const [summaryResponse, clientsResponse, accountsResponse] = await Promise.all([
        fetchResumoFinanceiro(restauranteId, { referencia }),
        fetchClientesMensalistas(restauranteId),
        fetchContasReceber(restauranteId, statusFilter ? { status: statusFilter } : {}),
      ]);
      setResumo(summaryResponse.data || null);
      setClientes(clientsResponse.data?.clientes || []);
      setContas(accountsResponse.data?.contas || []);
      setMessage(null);
    } catch (error) {
      setMessage({ severity: "error", text: error.response?.data?.message || "Não foi possível carregar o Financeiro." });
    } finally {
      setLoading(false);
    }
  }, [referencia, restauranteId, statusFilter]);

  useEffect(() => { carregar(); }, [carregar]);

  const totals = resumo?.resumo || {};
  const contasAbertas = useMemo(() => contas.filter((item) => Number(item.saldo || 0) > 0 && item.status !== "cancelada"), [contas]);

  async function run(key, action, success) {
    setBusy(key);
    setMessage(null);
    try {
      const response = await action();
      setMessage({ severity: "success", text: success });
      await carregar();
      return response;
    } catch (error) {
      setMessage({ severity: "error", text: error.response?.data?.message || "Não foi possível concluir a operação." });
      return null;
    } finally {
      setBusy("");
    }
  }

  async function salvarCliente() {
    const response = await run("client", () => salvarClienteMensalista(restauranteId, clientForm, clientForm.id || undefined), "Mensalista salvo com sucesso.");
    if (response) { setClientOpen(false); setClientForm(blankClient()); }
  }

  async function criarConta() {
    const response = await run("account", () => criarContasReceber(restauranteId, accountForm), "Conta a receber criada com sucesso.");
    if (response) { setAccountOpen(false); setAccountForm(blankAccount()); }
  }

  async function confirmarRecebimento() {
    const conta = receiveForm.conta;
    if (!conta) return;
    const key = `desktop-${conta._id || conta.id}-${Date.now()}`;
    const response = await run("receive", () => receberConta(restauranteId, conta._id || conta.id, { valor: receiveForm.valor, metodo: receiveForm.metodo, observacoes: receiveForm.observacoes }, key), "Recebimento registrado no caixa atual.");
    if (response) { setReceiveOpen(false); setReceiveForm({ conta: null, valor: "", metodo: "dinheiro", observacoes: "" }); }
  }

  async function abrirExtrato(cliente) {
    setBusy(`statement-${cliente.id}`);
    try {
      const response = await fetchExtratoMensalista(restauranteId, cliente._id || cliente.id);
      setExtrato(response.data);
    } catch (error) {
      setMessage({ severity: "error", text: error.response?.data?.message || "Erro ao abrir o extrato." });
    } finally { setBusy(""); }
  }

  async function cancelarConta(conta) {
    const motivo = window.prompt("Motivo do cancelamento da conta:");
    if (motivo === null) return;
    await run(`cancel-${conta.id}`, () => cancelarContaReceber(restauranteId, conta._id || conta.id, motivo), "Conta cancelada.");
  }

  const editClient = (cliente) => {
    setClientForm({ ...blankClient(), ...cliente, id: cliente._id || cliente.id, limiteCredito: cliente.limiteCredito || "" });
    setClientOpen(true);
  };

  return (
    <Box sx={{ minHeight: "100vh", p: { xs: 1.5, md: 3 }, bgcolor: "#f6f8fc" }}>
      <Box sx={{ maxWidth: 1480, mx: "auto" }}>
        <Paper className="movyo-dark-hero" elevation={0} sx={{ p: { xs: 2.2, md: 3 }, borderRadius: 5, color: "white", background: "linear-gradient(125deg,#101827 0%,#242044 55%,#6f1e51 100%) !important", boxShadow: "0 26px 70px rgba(15,23,42,.18)" }}>
          <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" gap={2}>
            <Box>
              <Chip icon={<AccountBalanceWalletRoundedIcon />} label="Gestão financeira" sx={{ color: "white", bgcolor: "rgba(255,255,255,.12)", "& .MuiChip-icon": { color: "#6CE6A4" } }} />
              <Typography sx={{ mt: 1, fontSize: { xs: 29, md: 38 }, fontWeight: 950, letterSpacing: -1.2 }}>Financeiro</Typography>
              <Typography sx={{ color: "rgba(255,255,255,.72)" }}>Caixa, mensalistas, fiados e previsão de recebimentos em um só lugar.</Typography>
            </Box>
            <Button variant="contained" color="inherit" startIcon={loading ? <CircularProgress size={17} /> : <RefreshRoundedIcon />} onClick={carregar} disabled={loading} sx={{ alignSelf: { md: "center" }, color: "#172033 !important", bgcolor: "#fff !important" }}>Atualizar</Button>
          </Stack>
        </Paper>

        <Paper elevation={0} sx={{ mt: 2, borderRadius: 3.5, border: "1px solid rgba(15,23,42,.08)", overflow: "hidden" }}>
          <Tabs value={tab} onChange={(_, value) => navigate(`/financeiro/${TABS[value]}`)} variant="scrollable" scrollButtons="auto">
            <Tab icon={<AccountBalanceWalletRoundedIcon />} iconPosition="start" label={TAB_LABELS[0]} />
            <Tab icon={<PointOfSaleRoundedIcon />} iconPosition="start" label={TAB_LABELS[1]} />
            <Tab icon={<GroupsRoundedIcon />} iconPosition="start" label={TAB_LABELS[2]} />
            <Tab icon={<ReceiptLongRoundedIcon />} iconPosition="start" label={TAB_LABELS[3]} />
            <Tab icon={<AssessmentRoundedIcon />} iconPosition="start" label={TAB_LABELS[4]} />
          </Tabs>
        </Paper>

        {message && <Alert severity={message.severity} onClose={() => setMessage(null)} sx={{ mt: 2 }}>{message.text}</Alert>}

        {tab === 0 && (
          <Box sx={{ mt: 2 }}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6, lg: 2.4 }}><Kpi label="Total em aberto" value={money(totals.totalAberto)} hint="Saldo de todos os mensalistas" icon={<ReceiptLongRoundedIcon />} color="#7c3aed" /></Grid>
              <Grid size={{ xs: 12, sm: 6, lg: 2.4 }}><Kpi label="Vencido" value={money(totals.totalVencido)} hint="Requer acompanhamento" icon={<WarningAmberRoundedIcon />} color="#dc2626" /></Grid>
              <Grid size={{ xs: 12, sm: 6, lg: 2.4 }}><Kpi label="A receber no mês" value={money(totals.receberMes)} hint={resumo?.referencia || referencia} icon={<CalendarMonthRoundedIcon />} color="#2563eb" /></Grid>
              <Grid size={{ xs: 12, sm: 6, lg: 2.4 }}><Kpi label="Próximo mês" value={money(totals.receberProximoMes)} hint={resumo?.proximaReferencia || "Previsão"} icon={<CalendarMonthRoundedIcon />} color="#f59e0b" /></Grid>
              <Grid size={{ xs: 12, sm: 6, lg: 2.4 }}><Kpi label="Recebido no mês" value={money(totals.recebidoMes)} hint={`${Number(totals.clientesDevedores || 0)} cliente(s) com saldo`} icon={<PaidRoundedIcon />} color="#16a34a" /></Grid>
            </Grid>
            <Paper elevation={0} sx={{ mt: 2, p: 2.5, borderRadius: 3.5, border: "1px solid rgba(15,23,42,.08)" }}>
              <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" gap={2} alignItems={{ sm: "center" }}>
                <Box><Typography fontWeight={950}>Próximos recebimentos</Typography><Typography color="text.secondary" fontSize={12}>Contas ordenadas pelo vencimento</Typography></Box>
                <Stack direction="row" gap={1}><Button startIcon={<AddRoundedIcon />} onClick={() => setClientOpen(true)}>Mensalista</Button><Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setAccountOpen(true)}>Nova conta</Button></Stack>
              </Stack>
              <AccountsTable contas={contasAbertas.slice(0, 8)} onReceive={(conta) => { setReceiveForm({ conta, valor: String(conta.saldo || ""), metodo: "dinheiro", observacoes: "" }); setReceiveOpen(true); }} onCancel={cancelarConta} busy={busy} />
            </Paper>
          </Box>
        )}

        {tab === 1 && <Box sx={{ mt: 2, mx: { xs: -1.5, md: -3 } }}><Caixa /></Box>}

        {tab === 2 && (
          <Paper elevation={0} sx={{ mt: 2, p: 2.5, borderRadius: 3.5, border: "1px solid rgba(15,23,42,.08)" }}>
            <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" gap={2}><Box><Typography variant="h6" fontWeight={950}>Clientes mensalistas</Typography><Typography color="text.secondary" fontSize={12}>Cadastro exclusivo deste restaurante; não interfere nos clientes da vitrine.</Typography></Box><Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => { setClientForm(blankClient()); setClientOpen(true); }}>Novo mensalista</Button></Stack>
            <TableContainer sx={{ mt: 2 }}><Table size="small"><TableHead><TableRow><TableCell>Cliente</TableCell><TableCell>Telefone</TableCell><TableCell>Vencimento</TableCell><TableCell align="right">Saldo</TableCell><TableCell align="right">Vencido</TableCell><TableCell>Status</TableCell><TableCell align="right">Ações</TableCell></TableRow></TableHead><TableBody>
              {clientes.map((cliente) => <TableRow key={cliente._id || cliente.id} hover><TableCell><Typography fontWeight={850}>{cliente.nome}</Typography><Typography fontSize={11} color="text.secondary">{cliente.documento || cliente.email || "Sem documento"}</Typography></TableCell><TableCell>{cliente.telefone}</TableCell><TableCell>Dia {cliente.diaVencimento || 10}</TableCell><TableCell align="right">{money(cliente.saldoDevedor)}</TableCell><TableCell align="right" sx={{ color: Number(cliente.totalVencido) > 0 ? "error.main" : "inherit" }}>{money(cliente.totalVencido)}</TableCell><TableCell><Chip size="small" label={cliente.status || "ativo"} color={cliente.status === "ativo" ? "success" : cliente.status === "bloqueado" ? "warning" : "default"} /></TableCell><TableCell align="right"><Button size="small" onClick={() => abrirExtrato(cliente)} disabled={busy === `statement-${cliente.id}`}>Extrato</Button><Button size="small" onClick={() => editClient(cliente)}>Editar</Button></TableCell></TableRow>)}
              {!clientes.length && <TableRow><TableCell colSpan={7} align="center" sx={{ py: 5, color: "text.secondary" }}>Nenhum mensalista cadastrado.</TableCell></TableRow>}
            </TableBody></Table></TableContainer>
          </Paper>
        )}

        {tab === 3 && (
          <Paper elevation={0} sx={{ mt: 2, p: 2.5, borderRadius: 3.5, border: "1px solid rgba(15,23,42,.08)" }}>
            <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" gap={2}><Box><Typography variant="h6" fontWeight={950}>Contas a receber</Typography><Typography color="text.secondary" fontSize={12}>Compras fiadas, parcelas, pagamentos parciais e vencimentos.</Typography></Box><Stack direction="row" gap={1}><FormControl size="small" sx={{ minWidth: 145 }}><InputLabel>Situação</InputLabel><Select label="Situação" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><MenuItem value="">Todas</MenuItem><MenuItem value="em_aberto">Em aberto</MenuItem><MenuItem value="parcial">Parciais</MenuItem><MenuItem value="vencida">Vencidas</MenuItem><MenuItem value="paga">Pagas</MenuItem></Select></FormControl><Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setAccountOpen(true)}>Nova conta</Button></Stack></Stack>
            <AccountsTable contas={contas} onReceive={(conta) => { setReceiveForm({ conta, valor: String(conta.saldo || ""), metodo: "dinheiro", observacoes: "" }); setReceiveOpen(true); }} onCancel={cancelarConta} busy={busy} />
          </Paper>
        )}

        {tab === 4 && (
          <Paper elevation={0} className="finance-report" sx={{ mt: 2, p: 2.5, borderRadius: 3.5, border: "1px solid rgba(15,23,42,.08)" }}>
            <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" gap={2}><Box><Typography variant="h6" fontWeight={950}>Relatório financeiro</Typography><Typography color="text.secondary" fontSize={12}>Previsão por vencimento e posição atual das contas.</Typography></Box><Stack direction="row" gap={1}><TextField type="month" size="small" label="Referência" value={referencia} onChange={(event) => setReferencia(event.target.value)} InputLabelProps={{ shrink: true }} /><Button variant="outlined" onClick={() => window.print()}>Imprimir</Button></Stack></Stack>
            <Grid container spacing={2} sx={{ mt: 0.5 }}><Grid size={{ xs: 12, md: 6 }}><Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}><Typography fontWeight={900}>Previsão dos próximos meses</Typography>{(resumo?.projecao || []).map((item) => <Box key={item.referencia} sx={{ mt: 1.3 }}><Stack direction="row" justifyContent="space-between"><Typography>{item.referencia}</Typography><Typography fontWeight={900}>{money(item.valor)}</Typography></Stack><Box sx={{ mt: .5, height: 8, borderRadius: 9, bgcolor: "#eef2ff", overflow: "hidden" }}><Box sx={{ width: `${Math.min(100, Number(item.valor || 0) / Math.max(1, ...((resumo?.projecao || []).map((x) => Number(x.valor || 0)))) * 100)}%`, height: "100%", bgcolor: "#7c3aed" }} /></Box></Box>)}{!(resumo?.projecao || []).length && <Typography color="text.secondary" sx={{ mt: 2 }}>Sem valores previstos.</Typography>}</Paper></Grid><Grid size={{ xs: 12, md: 6 }}><Stack spacing={1.5}><Kpi label="Em aberto" value={money(totals.totalAberto)} hint="Carteira atual" icon={<ReceiptLongRoundedIcon />} color="#7c3aed" /><Kpi label="Vencido" value={money(totals.totalVencido)} hint="Saldo com vencimento anterior a hoje" icon={<WarningAmberRoundedIcon />} color="#dc2626" /></Stack></Grid></Grid>
            <Divider sx={{ my: 2 }} /><AccountsTable contas={contas} onReceive={(conta) => { setReceiveForm({ conta, valor: String(conta.saldo || ""), metodo: "dinheiro", observacoes: "" }); setReceiveOpen(true); }} onCancel={cancelarConta} busy={busy} />
          </Paper>
        )}
      </Box>

      <ClientDialog open={clientOpen} form={clientForm} setForm={setClientForm} onClose={() => setClientOpen(false)} onSave={salvarCliente} busy={busy === "client"} />
      <AccountDialog open={accountOpen} form={accountForm} setForm={setAccountForm} clientes={clientes.filter((item) => item.status === "ativo")} onClose={() => setAccountOpen(false)} onSave={criarConta} busy={busy === "account"} />
      <ReceiveDialog open={receiveOpen} form={receiveForm} setForm={setReceiveForm} onClose={() => setReceiveOpen(false)} onSave={confirmarRecebimento} busy={busy === "receive"} />
      <StatementDialog data={extrato} onClose={() => setExtrato(null)} />
    </Box>
  );
}

function AccountsTable({ contas, onReceive, onCancel, busy, hideActions = false }) {
  return <TableContainer sx={{ mt: 2 }}><Table size="small"><TableHead><TableRow><TableCell>Cliente / descrição</TableCell><TableCell>Parcela</TableCell><TableCell>Vencimento</TableCell><TableCell align="right">Original</TableCell><TableCell align="right">Saldo</TableCell><TableCell>Situação</TableCell>{!hideActions && <TableCell align="right">Ações</TableCell>}</TableRow></TableHead><TableBody>{contas.map((conta) => { const info = statusInfo(conta.statusEfetivo || conta.status); const canReceive = Number(conta.saldo || 0) > 0 && conta.status !== "cancelada"; return <TableRow key={conta._id || conta.id} hover><TableCell><Typography fontWeight={850}>{conta.clienteNome || "Mensalista"}</Typography><Typography fontSize={11} color="text.secondary">{conta.descricao}</Typography></TableCell><TableCell>{conta.numeroParcela || 1}/{conta.totalParcelas || 1}</TableCell><TableCell>{dateBR(conta.vencimento)}</TableCell><TableCell align="right">{money(conta.valorOriginal)}</TableCell><TableCell align="right" sx={{ fontWeight: 900 }}>{money(conta.saldo)}</TableCell><TableCell><Chip size="small" label={info.label} color={info.color} /></TableCell>{!hideActions && <TableCell align="right">{canReceive && <Button size="small" variant="contained" onClick={() => onReceive(conta)}>Receber</Button>} {canReceive && Number(conta.saldo) === Number(conta.valorOriginal) && <Button size="small" color="error" onClick={() => onCancel(conta)} disabled={busy === `cancel-${conta.id}`}>Cancelar</Button>}</TableCell>}</TableRow>; })}{!contas.length && <TableRow><TableCell colSpan={hideActions ? 6 : 7} align="center" sx={{ py: 5, color: "text.secondary" }}>Nenhuma conta encontrada.</TableCell></TableRow>}</TableBody></Table></TableContainer>;
}

function ClientDialog({ open, form, setForm, onClose, onSave, busy }) {
  const change = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  return <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm"><DialogTitle fontWeight={950}>{form.id ? "Editar mensalista" : "Novo mensalista"}</DialogTitle><DialogContent dividers><Grid container spacing={2}><Grid size={{ xs: 12, sm: 7 }}><TextField fullWidth label="Nome *" value={form.nome} onChange={change("nome")} /></Grid><Grid size={{ xs: 12, sm: 5 }}><TextField fullWidth label="Telefone *" value={form.telefone} onChange={change("telefone")} /></Grid><Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth label="CPF/CNPJ" value={form.documento} onChange={change("documento")} /></Grid><Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth label="E-mail" value={form.email} onChange={change("email")} /></Grid><Grid size={{ xs: 12, sm: 4 }}><TextField fullWidth type="number" label="Dia do vencimento" value={form.diaVencimento} onChange={change("diaVencimento")} inputProps={{ min: 1, max: 31 }} /></Grid><Grid size={{ xs: 12, sm: 4 }}><TextField fullWidth label="Limite de crédito" value={form.limiteCredito} onChange={change("limiteCredito")} /></Grid><Grid size={{ xs: 12, sm: 4 }}><FormControl fullWidth><InputLabel>Status</InputLabel><Select label="Status" value={form.status} onChange={change("status")}><MenuItem value="ativo">Ativo</MenuItem><MenuItem value="bloqueado">Bloqueado</MenuItem><MenuItem value="inativo">Inativo</MenuItem></Select></FormControl></Grid><Grid size={12}><TextField fullWidth multiline minRows={2} label="Observações" value={form.observacoes} onChange={change("observacoes")} /></Grid></Grid></DialogContent><DialogActions><Button onClick={onClose} disabled={busy}>Cancelar</Button><Button variant="contained" onClick={onSave} disabled={busy || !form.nome.trim() || String(form.telefone).replace(/\D/g, "").length < 8}>{busy ? <CircularProgress size={20} /> : "Salvar"}</Button></DialogActions></Dialog>;
}

function AccountDialog({ open, form, setForm, clientes, onClose, onSave, busy }) {
  const change = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  return <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm"><DialogTitle fontWeight={950}>Nova conta a receber</DialogTitle><DialogContent dividers><Stack spacing={2}><FormControl fullWidth><InputLabel>Mensalista *</InputLabel><Select label="Mensalista *" value={form.clienteMensalistaId} onChange={change("clienteMensalistaId")}>{clientes.map((cliente) => <MenuItem key={cliente._id || cliente.id} value={cliente._id || cliente.id}>{cliente.nome} · {cliente.telefone}</MenuItem>)}</Select></FormControl>{!clientes.length && <Alert severity="warning">Cadastre um mensalista ativo antes de criar a conta.</Alert>}<TextField fullWidth label="Descrição *" value={form.descricao} onChange={change("descricao")} /><Grid container spacing={2}><Grid size={{ xs: 12, sm: 4 }}><TextField fullWidth label="Valor total *" value={form.valor} onChange={change("valor")} /></Grid><Grid size={{ xs: 12, sm: 3 }}><TextField fullWidth type="number" label="Parcelas" value={form.parcelas} onChange={change("parcelas")} inputProps={{ min: 1, max: 60 }} /></Grid><Grid size={{ xs: 12, sm: 5 }}><TextField fullWidth type="date" label="1º vencimento" value={form.primeiroVencimento} onChange={change("primeiroVencimento")} InputLabelProps={{ shrink: true }} /></Grid></Grid><TextField fullWidth multiline minRows={2} label="Observações" value={form.observacoes} onChange={change("observacoes")} /></Stack></DialogContent><DialogActions><Button onClick={onClose} disabled={busy}>Cancelar</Button><Button variant="contained" onClick={onSave} disabled={busy || !form.clienteMensalistaId || !form.valor}>{busy ? <CircularProgress size={20} /> : "Criar conta"}</Button></DialogActions></Dialog>;
}

function ReceiveDialog({ open, form, setForm, onClose, onSave, busy }) {
  const conta = form.conta || {};
  return <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs"><DialogTitle fontWeight={950}>Receber conta</DialogTitle><DialogContent dividers><Stack spacing={2}><Alert severity="info">O recebimento será lançado no caixa que estiver aberto agora.</Alert><Box><Typography fontWeight={900}>{conta.clienteNome}</Typography><Typography color="text.secondary">Saldo: {money(conta.saldo)}</Typography></Box><TextField label="Valor recebido" value={form.valor} onChange={(event) => setForm((prev) => ({ ...prev, valor: event.target.value }))} /><FormControl fullWidth><InputLabel>Forma</InputLabel><Select label="Forma" value={form.metodo} onChange={(event) => setForm((prev) => ({ ...prev, metodo: event.target.value }))}><MenuItem value="dinheiro">Dinheiro</MenuItem><MenuItem value="pix">PIX</MenuItem><MenuItem value="credito">Cartão de crédito</MenuItem><MenuItem value="debito">Cartão de débito</MenuItem></Select></FormControl><TextField multiline minRows={2} label="Observações" value={form.observacoes} onChange={(event) => setForm((prev) => ({ ...prev, observacoes: event.target.value }))} /></Stack></DialogContent><DialogActions><Button onClick={onClose} disabled={busy}>Cancelar</Button><Button variant="contained" onClick={onSave} disabled={busy || !form.valor}>{busy ? <CircularProgress size={20} /> : "Confirmar recebimento"}</Button></DialogActions></Dialog>;
}

function StatementDialog({ data, onClose }) {
  return <Dialog open={Boolean(data)} onClose={onClose} fullWidth maxWidth="md"><DialogTitle fontWeight={950}>Extrato · {data?.cliente?.nome || "Mensalista"}</DialogTitle><DialogContent dividers><Typography color="text.secondary" sx={{ mb: 2 }}>{data?.cliente?.telefone}</Typography><Typography fontWeight={900}>Contas</Typography><AccountsTable contas={(data?.contas || []).map((item) => ({ ...item, clienteNome: data?.cliente?.nome }))} hideActions /><Divider sx={{ my: 2 }} /><Typography fontWeight={900}>Recebimentos</Typography>{(data?.recebimentos || []).map((item) => <Stack key={item._id || item.id} direction="row" justifyContent="space-between" sx={{ py: 1, borderBottom: "1px solid #eef2f7" }}><Box><Typography fontWeight={800}>{String(item.metodo || "").toUpperCase()}</Typography><Typography fontSize={11} color="text.secondary">{new Date(item.recebidoEm).toLocaleString("pt-BR")}</Typography></Box><Typography fontWeight={950} color="success.main">{money(item.valor)}</Typography></Stack>)}{!(data?.recebimentos || []).length && <Typography color="text.secondary" sx={{ py: 2 }}>Nenhum recebimento registrado.</Typography>}</DialogContent><DialogActions><Button onClick={() => window.print()}>Imprimir</Button><Button variant="contained" onClick={onClose}>Fechar</Button></DialogActions></Dialog>;
}
