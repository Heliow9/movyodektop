import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import PointOfSaleRoundedIcon from "@mui/icons-material/PointOfSaleRounded";
import PersonAddAlt1RoundedIcon from "@mui/icons-material/PersonAddAlt1Rounded";
import SavingsRoundedIcon from "@mui/icons-material/SavingsRounded";
import AssessmentRoundedIcon from "@mui/icons-material/AssessmentRounded";
import PaidRoundedIcon from "@mui/icons-material/PaidRounded";
import PaymentsRoundedIcon from "@mui/icons-material/PaymentsRounded";
import PixRoundedIcon from "@mui/icons-material/PixRounded";
import CreditCardRoundedIcon from "@mui/icons-material/CreditCardRounded";
import RemoveCircleOutlineRoundedIcon from "@mui/icons-material/RemoveCircleOutlineRounded";
import AddCircleOutlineRoundedIcon from "@mui/icons-material/AddCircleOutlineRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import PrintRoundedIcon from "@mui/icons-material/PrintRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import {
  abrirCaixa,
  alternarOperadorCaixa,
  fecharCaixa,
  fetchCaixaAtual,
  fetchOperadoresCaixa,
  fetchRelatorioCaixa,
  movimentarCaixa,
  salvarOperadorCaixa,
} from "../services/api";

const getRestauranteId = () => localStorage.getItem("_id") || localStorage.getItem("restauranteId") || "";
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const money = (value) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const numberBR = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const normalized = String(value || "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
};
const maskBRLInput = (raw) => {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  return (Number(digits) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const dateBR = (value) => {
  const source = String(value || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(source)) {
    const [year, month, day] = source.split("-");
    return `${day}/${month}/${year}`;
  }
  return value ? new Date(value).toLocaleDateString("pt-BR") : "—";
};
const dateTime = (value) => value ? new Date(value).toLocaleString("pt-BR") : "—";

const emptyOperator = () => ({
  id: "",
  nome: "",
  apelido: "",
  pin: "",
  permissoes: {
    abrirCaixa: true,
    fecharCaixa: true,
    movimentarCaixa: true,
    visualizarRelatorios: true,
  },
});

function CashKpi({ label, value, icon, color = "#7c3aed", hint }) {
  return (
    <Paper
      elevation={0}
      sx={{
        p: 1.7,
        minHeight: 122,
        borderRadius: 3.5,
        border: "1px solid rgba(15,23,42,.07)",
        background: `radial-gradient(circle at 100% 0%, ${color}16, transparent 58%), #fff`,
      }}
    >
      <Box sx={{ width: 38, height: 38, borderRadius: 2.5, display: "grid", placeItems: "center", color, bgcolor: `${color}13` }}>
        {icon}
      </Box>
      <Typography sx={{ mt: 1, color: "#64748b", fontSize: 11.5, fontWeight: 850 }}>{label}</Typography>
      <Typography sx={{ color: "#0f172a", fontSize: 22, lineHeight: 1.15, fontWeight: 950 }}>{value}</Typography>
      {hint && <Typography sx={{ color: "#94a3b8", fontSize: 10.5, mt: 0.3 }}>{hint}</Typography>}
    </Paper>
  );
}

function MovementRow({ movement }) {
  const type = String(movement?.tipo || "").toLowerCase();
  const debit = type === "sangria";
  const sale = type === "venda";
  const color = debit ? "#dc2626" : sale ? "#7c3aed" : "#15803d";
  const icon = debit
    ? <RemoveCircleOutlineRoundedIcon fontSize="small" />
    : <AddCircleOutlineRoundedIcon fontSize="small" />;

  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1.5} sx={{ py: 1.05 }}>
      <Stack direction="row" gap={1} alignItems="center" minWidth={0}>
        <Box sx={{ width: 34, height: 34, borderRadius: 2.2, display: "grid", placeItems: "center", color, bgcolor: `${color}12`, flexShrink: 0 }}>
          {icon}
        </Box>
        <Box minWidth={0}>
          <Typography noWrap sx={{ color: "#172033", fontSize: 12.5, fontWeight: 900 }}>
            {sale ? movement.descricao || "Venda" : debit ? "Sangria" : "Suprimento"}
          </Typography>
          <Typography noWrap sx={{ color: "#8491a5", fontSize: 10.5 }}>
            {movement.formaPagamento || movement.origem || "caixa"} · {dateTime(movement.data || movement.createdAt)}
          </Typography>
        </Box>
      </Stack>
      <Typography sx={{ color, fontWeight: 950, whiteSpace: "nowrap" }}>
        {debit ? "− " : "+ "}{money(movement.valor)}
      </Typography>
    </Stack>
  );
}

export default function Caixa({ retail = false }) {
  const restauranteId = getRestauranteId();
  const [tab, setTab] = useState(0);
  const [operadores, setOperadores] = useState([]);
  const [caixa, setCaixa] = useState(null);
  const [movimentos, setMovimentos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");
  const [operadorForm, setOperadorForm] = useState(emptyOperator);
  const [abrirForm, setAbrirForm] = useState({ operadorId: "", pin: "", saldoInicial: "0,00", dataOperacional: today(), observacaoAbertura: "" });
  const [movForm, setMovForm] = useState({ tipo: "sangria", valor: "", descricao: "" });
  const [fecharOpen, setFecharOpen] = useState(false);
  const [fecharForm, setFecharForm] = useState({ pin: "", saldoFinalInformado: "", observacaoFechamento: "" });
  const [relTipo, setRelTipo] = useState("data");
  const [relInicio, setRelInicio] = useState(today());
  const [relFim, setRelFim] = useState(today());
  const [rel, setRel] = useState(null);

  const carregar = useCallback(async () => {
    if (!restauranteId) return;
    setLoading(true);
    try {
      const [operatorsResponse, cashResponse] = await Promise.all([
        fetchOperadoresCaixa(restauranteId),
        fetchCaixaAtual(restauranteId),
      ]);
      setOperadores(operatorsResponse.data?.operadores || []);
      setCaixa(cashResponse.data?.caixa || null);
      setMovimentos(cashResponse.data?.movimentos || []);
      setErro("");
    } catch (error) {
      setErro(error.response?.data?.message || "Erro ao carregar o caixa.");
    } finally {
      setLoading(false);
    }
  }, [restauranteId]);

  const carregarRelatorio = useCallback(async () => {
    if (!restauranteId) return;
    setBusy("report");
    try {
      const response = await fetchRelatorioCaixa(restauranteId, { tipo: relTipo, inicio: relInicio, fim: relFim });
      setRel(response.data);
    } catch (error) {
      setErro(error.response?.data?.message || "Erro ao gerar o relatório.");
    } finally {
      setBusy("");
    }
  }, [restauranteId, relFim, relInicio, relTipo]);

  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    if (tab === 2 && !rel) carregarRelatorio();
  }, [carregarRelatorio, rel, tab]);

  const operadoresAtivos = useMemo(() => operadores.filter((operator) => operator.ativo !== false), [operadores]);
  const operadorSelecionado = useMemo(
    () => operadores.find((operator) => String(operator._id) === String(abrirForm.operadorId)),
    [abrirForm.operadorId, operadores]
  );
  const aberturaExigePin = Boolean(String(operadorSelecionado?.pin || "").trim());
  const fechamentoExigePin = Boolean(String(
    caixa?.operador?.pin || caixa?.operadorPin || operadores.find((operator) => String(operator._id) === String(caixa?.operadorId))?.pin || ""
  ).trim());
  const caixaAberto = Boolean(caixa && caixa.status === "aberto");
  const esperado = Number(caixa?.totalEsperadoDinheiro || 0);
  const contado = numberBR(fecharForm.saldoFinalInformado);
  const diferenca = contado - esperado;

  async function runAction(key, action, success) {
    setErro("");
    setMsg("");
    setBusy(key);
    try {
      await action();
      setMsg(success);
      await carregar();
      return true;
    } catch (error) {
      setErro(error.response?.data?.message || "Não foi possível concluir a operação.");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function onSalvarOperador() {
    const success = await runAction(
      "operator",
      () => salvarOperadorCaixa(restauranteId, operadorForm, operadorForm.id || undefined),
      "Operador salvo com sucesso."
    );
    if (success) setOperadorForm(emptyOperator());
  }

  async function onAbrir() {
    const success = await runAction(
      "open",
      () => abrirCaixa(restauranteId, abrirForm),
      "Caixa aberto e pronto para receber vendas."
    );
    if (success) setAbrirForm({ operadorId: "", pin: "", saldoInicial: "0,00", dataOperacional: today(), observacaoAbertura: "" });
  }

  async function onMovimento() {
    const success = await runAction(
      "movement",
      () => movimentarCaixa(restauranteId, movForm),
      movForm.tipo === "sangria" ? "Sangria registrada." : "Suprimento registrado."
    );
    if (success) setMovForm({ tipo: "sangria", valor: "", descricao: "" });
  }

  async function onFechar() {
    const success = await runAction(
      "close",
      () => fecharCaixa(restauranteId, fecharForm),
      "Caixa fechado e conferência registrada."
    );
    if (success) {
      setFecharOpen(false);
      setFecharForm({ pin: "", saldoFinalInformado: "", observacaoFechamento: "" });
    }
  }

  return (
    <Box sx={{ minHeight: retail ? undefined : "100vh", p: retail ? 0 : { xs: 1.5, md: 3 },
      background: retail ? "transparent" : "radial-gradient(circle at 0 0,rgba(8,114,70,.09),transparent 28rem),#f6f8fc" }}>
      <Box sx={{ maxWidth: 1480, mx: "auto" }}>
        <Paper
          className="movyo-dark-hero"
          elevation={0}
          sx={{
            position: "relative",
            overflow: "hidden",
            p: retail ? 2 : { xs: 2.2, md: 3 },
            borderRadius: 5,
            color: "white",
            background: retail ? "#0b2845 !important" : "linear-gradient(125deg,#101827 0%,#242044 55%,#6f1e51 100%) !important",
            boxShadow: retail ? "none" : "0 26px 70px rgba(15,23,42,.2)",
            "&::after": {
              content: '""',
              position: "absolute",
              width: 300,
              height: 300,
              right: -80,
              top: -170,
              borderRadius: "50%",
              background: "linear-gradient(135deg,rgba(8,114,70,.6),rgba(7,50,89,.55))",
            },
          }}
        >
          <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" gap={2} sx={{ position: "relative", zIndex: 1 }}>
            <Box>
              {!retail && <Chip icon={<PointOfSaleRoundedIcon />} label="Controle financeiro da operação" sx={{ color: "white", bgcolor: "rgba(255,255,255,.12)", "& .MuiChip-icon": { color: "#6CE6A4" } }} />}
              <Typography component={retail ? "h1" : undefined} sx={{ mt: retail ? 0 : 1.1,
                fontSize: retail ? 26 : { xs: 29, md: 38 }, lineHeight: 1.1, fontWeight: 950, letterSpacing: retail ? 0 : -1.2 }}>Caixa</Typography>
              <Typography sx={{ mt: 0.55, color: "rgba(255,255,255,.72)", maxWidth: 620 }}>
                Abertura, vendas, movimentos e conferência do turno em uma única leitura.
              </Typography>
            </Box>
            <Stack alignItems={{ md: "flex-end" }} gap={1}>
              <Chip
                icon={caixaAberto ? <CheckCircleRoundedIcon /> : <WarningAmberRoundedIcon />}
                label={caixaAberto ? `Aberto · ${caixa.operadorNome || "Operador"}` : "Caixa fechado"}
                color={caixaAberto ? "success" : "warning"}
                sx={{ fontWeight: 950 }}
              />
              <Button
                variant="contained"
                color="inherit"
                startIcon={loading ? <CircularProgress size={16} color="inherit" /> : <RefreshRoundedIcon />}
                onClick={carregar}
                disabled={loading}
                sx={{ color: "#172033 !important", bgcolor: "#fff !important" }}
              >
                Atualizar caixa
              </Button>
            </Stack>
          </Stack>
        </Paper>

        {msg && <Alert severity="success" onClose={() => setMsg("")} sx={{ mt: 2 }}>{msg}</Alert>}
        {erro && <Alert severity="error" onClose={() => setErro("")} sx={{ mt: 2 }}>{erro}</Alert>}

        <Paper elevation={0} sx={{ mt: 2, px: 1, borderRadius: 3.5 }}>
          <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable" scrollButtons="auto">
            <Tab icon={<PointOfSaleRoundedIcon />} iconPosition="start" label="Operação" />
            <Tab icon={<PersonAddAlt1RoundedIcon />} iconPosition="start" label="Operadores" />
            <Tab icon={<AssessmentRoundedIcon />} iconPosition="start" label="Relatórios" />
          </Tabs>
        </Paper>

        {tab === 0 && (
          <Stack gap={2} sx={{ mt: 2 }}>
            {caixaAberto ? (
              <>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2,minmax(0,1fr))", md: "repeat(4,minmax(0,1fr))", xl: "repeat(7,minmax(0,1fr))" }, gap: 1.3 }}>
                  <CashKpi label="Vendas" value={money(caixa.totalVendas)} icon={<PaidRoundedIcon />} color="#16a34a" hint={`${caixa.totalPedidos || 0} pedido(s)`} />
                  <CashKpi label="Dinheiro" value={money(caixa.totalDinheiro)} icon={<PaymentsRoundedIcon />} color="#f59e0b" />
                  <CashKpi label="PIX" value={money(caixa.totalPix)} icon={<PixRoundedIcon />} color="#06b6d4" />
                  <CashKpi label="Cartões" value={money(Number(caixa.totalCredito || 0) + Number(caixa.totalDebito || 0))} icon={<CreditCardRoundedIcon />} color="#7c3aed" />
                  <CashKpi label="Sangrias" value={money(caixa.totalSangrias)} icon={<RemoveCircleOutlineRoundedIcon />} color="#ef4444" />
                  <CashKpi label="Suprimentos" value={money(caixa.totalSuprimentos)} icon={<AddCircleOutlineRoundedIcon />} color="#2563eb" />
                  <CashKpi label="Dinheiro esperado" value={money(caixa.totalEsperadoDinheiro)} icon={<SavingsRoundedIcon />} color="#087246" hint="Para conferência" />
                </Box>

                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", xl: "minmax(0,1.35fr) minmax(340px,.65fr)" }, gap: 2 }}>
                  <Paper elevation={0} sx={{ p: 2.2, borderRadius: 4 }}>
                    <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" gap={1.4}>
                      <Box>
                        <Typography sx={{ color: "#0f172a", fontSize: 18, fontWeight: 950 }}>Sessão atual</Typography>
                        <Typography sx={{ color: "#64748b", fontSize: 12 }}>
                          Data operacional {dateBR(caixa.dataOperacional)} · aberta em {dateTime(caixa.abertoEm)}
                        </Typography>
                      </Box>
                      <Stack direction="row" gap={1}>
                        <Button variant="outlined" startIcon={<RefreshRoundedIcon />} onClick={carregar}>Recalcular</Button>
                        <Button color="error" variant="contained" onClick={() => setFecharOpen(true)}>Conferir e fechar</Button>
                      </Stack>
                    </Stack>
                    <Divider sx={{ my: 1.7 }} />
                    <Typography sx={{ color: "#0f172a", fontSize: 14, fontWeight: 950 }}>Movimentos recentes</Typography>
                    {movimentos.length ? (
                      <Stack divider={<Divider flexItem />}>
                        {movimentos.slice(0, 12).map((movement) => <MovementRow key={movement._id || movement.id} movement={movement} />)}
                      </Stack>
                    ) : (
                      <Box sx={{ py: 4, textAlign: "center" }}>
                        <SavingsRoundedIcon sx={{ color: "#94a3b8", fontSize: 36 }} />
                        <Typography sx={{ fontWeight: 900 }}>Nenhum movimento nesta sessão</Typography>
                        <Typography sx={{ color: "#64748b", fontSize: 12 }}>Vendas, sangrias e suprimentos aparecerão aqui.</Typography>
                      </Box>
                    )}
                  </Paper>

                  <Paper elevation={0} sx={{ p: 2.2, borderRadius: 4 }}>
                    <Stack direction="row" gap={1} alignItems="center">
                      <Box sx={{ width: 40, height: 40, borderRadius: 2.5, display: "grid", placeItems: "center", color: movForm.tipo === "sangria" ? "#dc2626" : "#15803d", bgcolor: movForm.tipo === "sangria" ? "rgba(239,68,68,.09)" : "rgba(22,163,74,.09)" }}>
                        <SavingsRoundedIcon />
                      </Box>
                      <Box>
                        <Typography sx={{ color: "#0f172a", fontSize: 17, fontWeight: 950 }}>Movimento manual</Typography>
                        <Typography sx={{ color: "#64748b", fontSize: 11.5 }}>Registre toda retirada ou entrada de dinheiro.</Typography>
                      </Box>
                    </Stack>
                    <Stack gap={1.5} sx={{ mt: 2 }}>
                      <FormControl fullWidth>
                        <InputLabel>Tipo</InputLabel>
                        <Select label="Tipo" value={movForm.tipo} onChange={(event) => setMovForm((current) => ({ ...current, tipo: event.target.value }))}>
                          <MenuItem value="sangria">Sangria · retirada</MenuItem>
                          <MenuItem value="suprimento">Suprimento · entrada</MenuItem>
                        </Select>
                      </FormControl>
                      <TextField label="Valor" value={movForm.valor} onChange={(event) => setMovForm((current) => ({ ...current, valor: maskBRLInput(event.target.value) }))} placeholder="0,00" />
                      <TextField label="Motivo / descrição" value={movForm.descricao} onChange={(event) => setMovForm((current) => ({ ...current, descricao: event.target.value }))} multiline minRows={2} />
                      <Alert severity="info" sx={{ borderRadius: 3 }}>
                        O movimento ficará associado ao operador e à sessão atual.
                      </Alert>
                      <Button
                        variant="contained"
                        onClick={onMovimento}
                        disabled={busy === "movement" || numberBR(movForm.valor) <= 0 || !movForm.descricao.trim()}
                        startIcon={busy === "movement" ? <CircularProgress size={16} color="inherit" /> : movForm.tipo === "sangria" ? <RemoveCircleOutlineRoundedIcon /> : <AddCircleOutlineRoundedIcon />}
                      >
                        Registrar {movForm.tipo}
                      </Button>
                    </Stack>
                  </Paper>
                </Box>
              </>
            ) : (
              <Paper elevation={0} sx={{ p: { xs: 2, md: 3 }, borderRadius: 4 }}>
                <Stack direction={{ xs: "column", lg: "row" }} gap={3}>
                  <Box sx={{ minWidth: { lg: 310 } }}>
                    <Chip color="warning" icon={<WarningAmberRoundedIcon />} label="Abertura necessária" />
                    <Typography sx={{ mt: 1.2, color: "#0f172a", fontSize: 25, fontWeight: 950 }}>Prepare o caixa em três passos</Typography>
                    <Typography sx={{ mt: 0.5, color: "#64748b", fontSize: 13 }}>
                      A sessão separa vendas por turno, operador e data operacional.
                    </Typography>
                    <Stack gap={1.1} sx={{ mt: 2 }}>
                      {[
                        ["1", "Escolha o operador", "Permissões e PIN são validados."],
                        ["2", "Informe o troco inicial", "Será usado na conferência do dinheiro."],
                        ["3", "Confirme a data", "Pode atravessar a meia-noite sem misturar turnos."],
                      ].map(([number, title, detail]) => (
                        <Stack key={number} direction="row" gap={1} alignItems="center">
                          <Box sx={{ width: 30, height: 30, borderRadius: 2, display: "grid", placeItems: "center", color: "#7c3aed", bgcolor: "rgba(124,58,237,.09)", fontWeight: 950 }}>{number}</Box>
                          <Box>
                            <Typography sx={{ color: "#172033", fontSize: 12.5, fontWeight: 950 }}>{title}</Typography>
                            <Typography sx={{ color: "#8491a5", fontSize: 10.8 }}>{detail}</Typography>
                          </Box>
                        </Stack>
                      ))}
                    </Stack>
                  </Box>

                  <Box sx={{ flex: 1, display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2,minmax(0,1fr))" }, gap: 1.5, alignContent: "start" }}>
                    <FormControl fullWidth>
                      <InputLabel>Operador</InputLabel>
                      <Select label="Operador" value={abrirForm.operadorId} onChange={(event) => setAbrirForm((current) => ({ ...current, operadorId: event.target.value, pin: "" }))}>
                        {operadoresAtivos.map((operator) => (
                          <MenuItem key={operator._id} value={operator._id}>{operator.nome}{String(operator.pin || "").trim() ? " · PIN" : ""}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                    {aberturaExigePin ? (
                      <TextField type="password" label="PIN do operador" value={abrirForm.pin} onChange={(event) => setAbrirForm((current) => ({ ...current, pin: event.target.value.replace(/\D/g, "").slice(0, 8) }))} />
                    ) : <Box />}
                    <TextField type="date" label="Data operacional" InputLabelProps={{ shrink: true }} value={abrirForm.dataOperacional} onChange={(event) => setAbrirForm((current) => ({ ...current, dataOperacional: event.target.value }))} />
                    <TextField label="Troco inicial" value={abrirForm.saldoInicial} onChange={(event) => setAbrirForm((current) => ({ ...current, saldoInicial: maskBRLInput(event.target.value) }))} />
                    <TextField label="Observação da abertura" value={abrirForm.observacaoAbertura} onChange={(event) => setAbrirForm((current) => ({ ...current, observacaoAbertura: event.target.value }))} sx={{ gridColumn: { md: "1 / -1" } }} />
                    {!operadoresAtivos.length && (
                      <Alert severity="warning" sx={{ gridColumn: { md: "1 / -1" } }}>
                        Cadastre um operador na aba “Operadores” antes de abrir o caixa.
                      </Alert>
                    )}
                    <Button
                      variant="contained"
                      size="large"
                      onClick={onAbrir}
                      disabled={busy === "open" || !abrirForm.operadorId || (aberturaExigePin && !abrirForm.pin)}
                      startIcon={busy === "open" ? <CircularProgress size={17} color="inherit" /> : <PointOfSaleRoundedIcon />}
                      sx={{ gridColumn: { md: "1 / -1" } }}
                    >
                      Abrir caixa e iniciar operação
                    </Button>
                  </Box>
                </Stack>
              </Paper>
            )}
          </Stack>
        )}

        {tab === 1 && (
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", xl: "minmax(330px,.7fr) minmax(0,1.3fr)" }, gap: 2, mt: 2 }}>
            <Paper elevation={0} sx={{ p: 2.2, borderRadius: 4 }}>
              <Typography sx={{ color: "#0f172a", fontSize: 18, fontWeight: 950 }}>{operadorForm.id ? "Editar operador" : "Novo operador"}</Typography>
              <Typography sx={{ color: "#64748b", fontSize: 12 }}>Defina identidade, PIN e o que esta pessoa pode fazer.</Typography>
              <Stack gap={1.5} sx={{ mt: 2 }}>
                <TextField label="Nome" value={operadorForm.nome} onChange={(event) => setOperadorForm((current) => ({ ...current, nome: event.target.value }))} />
                <TextField label="Apelido" value={operadorForm.apelido} onChange={(event) => setOperadorForm((current) => ({ ...current, apelido: event.target.value }))} />
                <TextField label="PIN opcional" type="password" helperText="Use de 4 a 8 números." value={operadorForm.pin} onChange={(event) => setOperadorForm((current) => ({ ...current, pin: event.target.value.replace(/\D/g, "").slice(0, 8) }))} />
                <Box>
                  <Typography sx={{ color: "#172033", fontSize: 13, fontWeight: 950, mb: 0.7 }}>Permissões</Typography>
                  {[
                    ["abrirCaixa", "Abrir caixa"],
                    ["fecharCaixa", "Fechar caixa"],
                    ["movimentarCaixa", "Sangria e suprimento"],
                    ["visualizarRelatorios", "Visualizar relatórios"],
                  ].map(([key, label]) => (
                    <FormControlLabel
                      key={key}
                      control={<Checkbox checked={operadorForm.permissoes?.[key] !== false} onChange={(event) => setOperadorForm((current) => ({ ...current, permissoes: { ...(current.permissoes || {}), [key]: event.target.checked } }))} />}
                      label={label}
                    />
                  ))}
                </Box>
                <Stack direction="row" gap={1}>
                  <Button variant="contained" onClick={onSalvarOperador} disabled={busy === "operator" || !operadorForm.nome.trim()}>
                    {operadorForm.id ? "Atualizar operador" : "Salvar operador"}
                  </Button>
                  {operadorForm.id && <Button onClick={() => setOperadorForm(emptyOperator())}>Cancelar</Button>}
                </Stack>
              </Stack>
            </Paper>

            <Paper elevation={0} sx={{ p: 2.2, borderRadius: 4 }}>
              <Typography sx={{ color: "#0f172a", fontSize: 18, fontWeight: 950 }}>Equipe do caixa</Typography>
              <Typography sx={{ color: "#64748b", fontSize: 12, mb: 1.5 }}>{operadoresAtivos.length} operador(es) ativo(s).</Typography>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2,minmax(0,1fr))" }, gap: 1.2 }}>
                {operadores.map((operator) => (
                  <Card key={operator._id} variant="outlined" sx={{ borderRadius: 3 }}>
                    <CardContent>
                      <Stack direction="row" justifyContent="space-between" gap={1}>
                        <Box>
                          <Typography sx={{ color: "#172033", fontWeight: 950 }}>{operator.nome}</Typography>
                          <Typography sx={{ color: "#64748b", fontSize: 11.5 }}>{operator.apelido || "Sem apelido"}</Typography>
                        </Box>
                        <Chip size="small" color={operator.ativo === false ? "default" : "success"} label={operator.ativo === false ? "Inativo" : "Ativo"} />
                      </Stack>
                      <Stack direction="row" gap={0.7} flexWrap="wrap" sx={{ mt: 1.2 }}>
                        {Object.entries(operator.permissoes || {}).filter(([, allowed]) => allowed !== false).slice(0, 4).map(([permission]) => (
                          <Chip key={permission} size="small" variant="outlined" label={permission.replace(/([A-Z])/g, " $1").toLowerCase()} />
                        ))}
                      </Stack>
                      <Stack direction="row" gap={0.7} sx={{ mt: 1.4 }}>
                        <Button size="small" onClick={() => setOperadorForm({
                          id: operator._id,
                          nome: operator.nome || "",
                          apelido: operator.apelido || "",
                          pin: operator.pin || "",
                          permissoes: {
                            abrirCaixa: operator.permissoes?.abrirCaixa !== false,
                            fecharCaixa: operator.permissoes?.fecharCaixa !== false,
                            movimentarCaixa: operator.permissoes?.movimentarCaixa !== false,
                            visualizarRelatorios: operator.permissoes?.visualizarRelatorios !== false,
                          },
                        })}>Editar</Button>
                        <Button size="small" color={operator.ativo === false ? "success" : "warning"} onClick={async () => {
                          await alternarOperadorCaixa(restauranteId, operator._id, !(operator.ativo !== false));
                          carregar();
                        }}>{operator.ativo === false ? "Ativar" : "Inativar"}</Button>
                      </Stack>
                    </CardContent>
                  </Card>
                ))}
              </Box>
            </Paper>
          </Box>
        )}

        {tab === 2 && (
          <Stack gap={2} sx={{ mt: 2 }}>
            <Paper elevation={0} sx={{ p: 2, borderRadius: 4 }}>
              <Stack direction={{ xs: "column", lg: "row" }} gap={1.3} alignItems={{ lg: "center" }}>
                <FormControl sx={{ minWidth: 190 }}>
                  <InputLabel>Agrupar por</InputLabel>
                  <Select label="Agrupar por" value={relTipo} onChange={(event) => setRelTipo(event.target.value)}>
                    <MenuItem value="data">Data operacional</MenuItem>
                    <MenuItem value="caixa">Sessão de caixa</MenuItem>
                    <MenuItem value="operador">Operador</MenuItem>
                  </Select>
                </FormControl>
                <TextField type="date" label="Início" InputLabelProps={{ shrink: true }} value={relInicio} onChange={(event) => setRelInicio(event.target.value)} />
                <TextField type="date" label="Fim" InputLabelProps={{ shrink: true }} value={relFim} onChange={(event) => setRelFim(event.target.value)} />
                <Button variant="contained" startIcon={busy === "report" ? <CircularProgress size={16} color="inherit" /> : <AssessmentRoundedIcon />} onClick={carregarRelatorio} disabled={busy === "report"}>
                  Gerar relatório
                </Button>
                <Tooltip title={!rel ? "Gere o relatório antes de imprimir" : "Imprimir relatório financeiro"}>
                  <span>
                    <Button variant="outlined" startIcon={<PrintRoundedIcon />} disabled={!rel} onClick={() => window.print()}>
                      Imprimir
                    </Button>
                  </span>
                </Tooltip>
              </Stack>
            </Paper>

            {rel && (
              <Box className="printable-content" sx={{ display: "block !important" }}>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2,minmax(0,1fr))", md: "repeat(4,minmax(0,1fr))" }, gap: 1.3 }}>
                  {[
                    ["Vendas", rel.resumo.totalVendas, <PaidRoundedIcon />, "#16a34a"],
                    ["Dinheiro", rel.resumo.dinheiro, <PaymentsRoundedIcon />, "#f59e0b"],
                    ["PIX", rel.resumo.pix, <PixRoundedIcon />, "#06b6d4"],
                    ["Crédito", rel.resumo.credito, <CreditCardRoundedIcon />, "#7c3aed"],
                    ["Débito", rel.resumo.debito, <CreditCardRoundedIcon />, "#2563eb"],
                    ["Online", rel.resumo.online, <PaidRoundedIcon />, "#087246"],
                    ["Sangrias", rel.resumo.sangrias, <RemoveCircleOutlineRoundedIcon />, "#ef4444"],
                    ["Suprimentos", rel.resumo.suprimentos, <AddCircleOutlineRoundedIcon />, "#15803d"],
                  ].map(([label, value, icon, color]) => <CashKpi key={label} label={label} value={money(value)} icon={icon} color={color} />)}
                </Box>

                <Paper elevation={0} sx={{ mt: 2, p: 2.2, borderRadius: 4 }}>
                  <Stack direction="row" justifyContent="space-between" gap={2}>
                    <Box>
                      <Typography sx={{ color: "#0f172a", fontSize: 18, fontWeight: 950 }}>Conferência financeira</Typography>
                      <Typography sx={{ color: "#64748b", fontSize: 12 }}>{dateBR(relInicio)} a {dateBR(relFim)} · {rel.resumo.caixas || 0} caixa(s)</Typography>
                    </Box>
                    <Chip label={`${rel.resumo.pedidos || 0} pedido(s)`} />
                  </Stack>
                  <Divider sx={{ my: 1.5 }} />
                  <Stack gap={1}>
                    {rel.linhas.map((row) => (
                      <Paper key={row.chave} variant="outlined" sx={{ p: 1.5, borderRadius: 3 }}>
                        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" gap={1}>
                          <Box>
                            <Typography sx={{ color: "#172033", fontWeight: 950 }}>{row.label}</Typography>
                            <Typography sx={{ color: "#64748b", fontSize: 11.5 }}>{row.caixas} caixa(s) · {row.pedidos} pedido(s)</Typography>
                          </Box>
                          <Typography sx={{ color: "#0f172a", fontSize: 20, fontWeight: 950 }}>{money(row.totalVendas)}</Typography>
                        </Stack>
                      </Paper>
                    ))}
                  </Stack>
                </Paper>
              </Box>
            )}
          </Stack>
        )}
      </Box>

      <Dialog open={fecharOpen} onClose={() => !busy && setFecharOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 950 }}>
          Conferir e fechar caixa
          <IconButton onClick={() => setFecharOpen(false)} sx={{ position: "absolute", right: 10, top: 10 }}><CloseRoundedIcon /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Stack gap={2}>
            <Alert severity="info" sx={{ borderRadius: 3 }}>
              Conte somente o dinheiro físico. PIX, cartões e pagamentos online já estão conciliados separadamente.
            </Alert>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 1.2 }}>
              <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 3 }}>
                <Typography sx={{ color: "#64748b", fontSize: 11.5, fontWeight: 850 }}>Esperado em dinheiro</Typography>
                <Typography sx={{ fontSize: 22, fontWeight: 950 }}>{money(esperado)}</Typography>
              </Paper>
              <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 3, bgcolor: fecharForm.saldoFinalInformado ? Math.abs(diferenca) < 0.01 ? "rgba(22,163,74,.06)" : "rgba(245,158,11,.07)" : "#fff" }}>
                <Typography sx={{ color: "#64748b", fontSize: 11.5, fontWeight: 850 }}>Diferença</Typography>
                <Typography sx={{ color: Math.abs(diferenca) < 0.01 ? "#15803d" : "#b45309", fontSize: 22, fontWeight: 950 }}>
                  {fecharForm.saldoFinalInformado ? money(diferenca) : "—"}
                </Typography>
              </Paper>
            </Box>
            {fechamentoExigePin && <TextField type="password" label="PIN do operador" value={fecharForm.pin} onChange={(event) => setFecharForm((current) => ({ ...current, pin: event.target.value.replace(/\D/g, "").slice(0, 8) }))} />}
            <TextField autoFocus label="Dinheiro físico contado" value={fecharForm.saldoFinalInformado} onChange={(event) => setFecharForm((current) => ({ ...current, saldoFinalInformado: maskBRLInput(event.target.value) }))} />
            {fecharForm.saldoFinalInformado && Math.abs(diferenca) >= 0.01 && (
              <Alert severity="warning" sx={{ borderRadius: 3 }}>
                {diferenca > 0 ? "Sobra" : "Falta"} de {money(Math.abs(diferenca))}. Informe uma observação para registrar a conferência.
              </Alert>
            )}
            <TextField label="Observação do fechamento" multiline minRows={3} value={fecharForm.observacaoFechamento} onChange={(event) => setFecharForm((current) => ({ ...current, observacaoFechamento: event.target.value }))} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setFecharOpen(false)} disabled={busy === "close"}>Voltar</Button>
          <Button
            color="error"
            variant="contained"
            disabled={
              busy === "close" ||
              !fecharForm.saldoFinalInformado ||
              (fechamentoExigePin && !fecharForm.pin) ||
              (Math.abs(diferenca) >= 0.01 && !fecharForm.observacaoFechamento.trim())
            }
            onClick={onFechar}
            startIcon={busy === "close" ? <CircularProgress size={16} color="inherit" /> : <PointOfSaleRoundedIcon />}
          >
            Confirmar fechamento
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
