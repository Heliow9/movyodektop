import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import FolderOpenRoundedIcon from "@mui/icons-material/FolderOpenRounded";
import PrintRoundedIcon from "@mui/icons-material/PrintRounded";
import RestartAltRoundedIcon from "@mui/icons-material/RestartAltRounded";
import BuildRoundedIcon from "@mui/icons-material/BuildRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import ErrorRoundedIcon from "@mui/icons-material/ErrorRounded";
import WifiRoundedIcon from "@mui/icons-material/WifiRounded";
import CloudDoneRoundedIcon from "@mui/icons-material/CloudDoneRounded";
import PointOfSaleRoundedIcon from "@mui/icons-material/PointOfSaleRounded";
import ComputerRoundedIcon from "@mui/icons-material/ComputerRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import ReplayRoundedIcon from "@mui/icons-material/ReplayRounded";
import CancelRoundedIcon from "@mui/icons-material/CancelRounded";
import SettingsRoundedIcon from "@mui/icons-material/SettingsRounded";
import SecurityRoundedIcon from "@mui/icons-material/SecurityRounded";
import QueueRoundedIcon from "@mui/icons-material/QueueRounded";
import { useNavigate } from "react-router-dom";
import { API_URL, fetchCaixaAtual } from "../services/api";
import {
  cancelPrintJob,
  clearFinishedPrintJobs,
  getPrintQueueStatus,
  processPrintQueue,
  removePrintJob,
  retryAllFailedPrintJobs,
  retryPrintJob,
} from "../services/printQueue";
import { readPrintOperationSettings } from "../services/printProfiles";
import { checkPrintServiceHealth } from "../services/printServiceHealth";
import { SOCKET_STATUS_EVENT } from "../services/sockets";
import { getOfflineGrace } from "../utils/offlineLicense";
import TerminalServerPicker from "../components/TerminalServerPicker";
import DatabaseMaintenance from "../components/DatabaseMaintenance";
import ConfigurarServidorLocal from "../components/ConfigurarServidorLocal";
import RetornarNuvem from "../components/RetornarNuvem";
import { getOperationalDiagnostic, pairDesktopStoreSession } from "../services/operationalConnection";
import { getStoredRestaurantePlano } from "../utils/planRules";

const UPDATE_LABELS = {
  idle: "Aguardando",
  checking: "Verificando",
  "up-to-date": "Atualizado",
  available: "Atualização disponível",
  downloading: "Baixando atualização",
  ready: "Pronta para instalar",
  unavailable: "Temporariamente indisponível",
  development: "Modo desenvolvimento",
  error: "Falha na atualização",
};

const INSTALLATION_LABELS = { cloud: "Nuvem", server: "Servidor", terminal: "Terminal" };

const DESTINATION_LABELS = {
  cliente: "Cliente",
  financeiro: "Financeiro",
  cozinha: "Cozinha",
  balcao: "Balcão",
};

const STATUS_CONFIG = {
  pendente: { label: "Pendente", color: "warning" },
  processando: { label: "Processando", color: "info" },
  impresso: { label: "Impresso", color: "success" },
  falha: { label: "Falha", color: "error" },
  cancelado: { label: "Cancelado", color: "default" },
};

function dateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("pt-BR");
}

function durationFrom(value) {
  if (!value) return "—";
  const milliseconds = Math.max(0, Date.now() - Number(value));
  const minutes = Math.floor(milliseconds / 60000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}min`;
  return `${Math.floor(hours / 24)} dia(s)`;
}

function StatusIcon({ state }) {
  if (state === "ok") return <CheckCircleRoundedIcon />;
  if (state === "error") return <ErrorRoundedIcon />;
  return <WarningAmberRoundedIcon />;
}

function HealthCard({ icon, label, value, detail, state = "ok", action }) {
  const colors = {
    ok: { color: "#15803d", bg: "rgba(22,163,74,.09)" },
    warn: { color: "#b45309", bg: "rgba(245,158,11,.10)" },
    error: { color: "#b91c1c", bg: "rgba(239,68,68,.09)" },
  }[state];

  return (
    <Paper
      elevation={0}
      sx={{
        p: 2,
        minHeight: 146,
        borderRadius: 4,
        border: `1px solid ${colors.color}20`,
        background: `radial-gradient(circle at 100% 0%, ${colors.color}16, transparent 55%), #fff`,
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}>
        <Box sx={{ width: 42, height: 42, borderRadius: 2.8, display: "grid", placeItems: "center", color: colors.color, bgcolor: colors.bg }}>
          {icon}
        </Box>
        <Chip
          size="small"
          icon={<StatusIcon state={state} />}
          label={state === "ok" ? "OK" : state === "warn" ? "Atenção" : "Falha"}
          color={state === "ok" ? "success" : state === "warn" ? "warning" : "error"}
          variant="outlined"
        />
      </Stack>
      <Typography sx={{ mt: 1.25, color: "#64748b", fontSize: 11.5, fontWeight: 850 }}>{label}</Typography>
      <Typography sx={{ color: "#0f172a", fontSize: 18, fontWeight: 950, lineHeight: 1.2 }}>{value}</Typography>
      <Typography sx={{ mt: 0.35, color: "#8491a5", fontSize: 11.3 }}>{detail}</Typography>
      {action}
    </Paper>
  );
}

function IssueRow({ severity, title, detail, actionLabel, onAction }) {
  const error = severity === "error";
  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      alignItems={{ sm: "center" }}
      justifyContent="space-between"
      gap={1.2}
      sx={{
        p: 1.3,
        borderRadius: 2.8,
        bgcolor: error ? "rgba(239,68,68,.055)" : "rgba(245,158,11,.065)",
        border: `1px solid ${error ? "rgba(239,68,68,.15)" : "rgba(245,158,11,.18)"}`,
      }}
    >
      <Stack direction="row" gap={1} alignItems="flex-start">
        <Box sx={{ color: error ? "#dc2626" : "#d97706", mt: 0.1 }}>
          {error ? <ErrorRoundedIcon fontSize="small" /> : <WarningAmberRoundedIcon fontSize="small" />}
        </Box>
        <Box>
          <Typography sx={{ color: "#172033", fontSize: 13, fontWeight: 950 }}>{title}</Typography>
          <Typography sx={{ color: "#64748b", fontSize: 11.5 }}>{detail}</Typography>
        </Box>
      </Stack>
      {onAction && (
        <Button size="small" color={error ? "error" : "warning"} onClick={onAction} sx={{ whiteSpace: "nowrap" }}>
          {actionLabel}
        </Button>
      )}
    </Stack>
  );
}

export default function Diagnostico() {
  const navigate = useNavigate();
  const restauranteId = String(localStorage.getItem("_id") || "");
  const [diag, setDiag] = useState(null);
  const [apiState, setApiState] = useState({ status: "verificando" });
  const [reactivating, setReactivating] = useState(false);
  const [reactivationMessage, setReactivationMessage] = useState("");
  const [operationState, setOperationState] = useState({ mode: "checking" });
  const [socket, setSocket] = useState({ status: "desconhecido" });
  const [queue, setQueue] = useState(() => getPrintQueueStatus());
  const [printService, setPrintService] = useState({ status: "verificando" });
  const [caixa, setCaixa] = useState({ status: "verificando", aberto: false });
  const [serviceAction, setServiceAction] = useState("");
  const [loading, setLoading] = useState(false);
  const [lastCheck, setLastCheck] = useState(null);
  const [queueFilter, setQueueFilter] = useState("todos");

  const load = useCallback(async () => {
    setLoading(true);
    const diagnostic = await window.electron?.obterDiagnostico?.();
    setDiag(diagnostic || null);

    try {
      const state = await getOperationalDiagnostic(restauranteId);
      setOperationState(state);
      setApiState(state.cloudStatus >= 200 && state.cloudStatus < 500
        ? { status: "online", ms: state.cloudMs }
        : { status: "erro", error: "API externa indisponível" });
    } catch {
      setOperationState({ mode: "unknown" });
      setApiState({ status: "erro", error: "Não foi possível confirmar o estado da operação" });
    }

    const printHealth = await checkPrintServiceHealth({ timeoutMs: 2500, socketFallback: true });
    setPrintService(printHealth.online
      ? { status: "online", ...printHealth }
      : { status: "offline", ...printHealth, error: printHealth.message });

    try {
      if (!restauranteId) throw new Error("Restaurante não identificado");
      const response = await fetchCaixaAtual(restauranteId);
      const current = response.data?.caixa || null;
      setCaixa({ status: "online", aberto: Boolean(response.data?.aberto || current?.status === "aberto"), data: current });
    } catch (error) {
      setCaixa({ status: "erro", aberto: false, error: error?.message });
    }

    setQueue(getPrintQueueStatus());
    setLastCheck(new Date());
    setLoading(false);
  }, [restauranteId]);

  useEffect(() => {
    load();
    const onSocket = (event) => setSocket(event.detail || {});
    const onQueue = (event) => setQueue(event.detail || getPrintQueueStatus());
    const offUpdater = window.electron?.onStatusAtualizacao?.((nextUpdater) => {
      setDiag((current) => ({ ...(current || {}), updater: nextUpdater }));
    });
    const timer = setInterval(load, 30000);

    window.addEventListener(SOCKET_STATUS_EVENT, onSocket);
    window.addEventListener("movyo:print-queue-changed", onQueue);
    return () => {
      window.removeEventListener(SOCKET_STATUS_EVENT, onSocket);
      window.removeEventListener("movyo:print-queue-changed", onQueue);
      offUpdater?.();
      clearInterval(timer);
    };
  }, [load]);

  async function reactivateLocal() {
    setReactivating(true);
    setReactivationMessage("");
    try {
      await pairDesktopStoreSession({restaurantId,token:localStorage.getItem("_token"),reactivate:true});
      const state = await getOperationalDiagnostic(restauranteId);
      setOperationState(state);
      setReactivationMessage(state.mode === "local" && state.accessible
        ? "Servidor local reativado com o histórico atualizado."
        : "Reativação em andamento. Mantenha a conexão até finalizar.");
      await load();
    } catch (error) {
      setReactivationMessage(error?.response?.data?.mensagem || error?.message || "Reativação pendente.");
    } finally { setReactivating(false); }
  }

  const serviceCommand = useCallback(async (type) => {
    setServiceAction(type);
    const action = type === "repair"
      ? window.electron?.repararServicoImpressao
      : window.electron?.reiniciarServicoImpressao;
    try {
      const result = await action?.();
      if (!result?.ok) throw new Error(result?.error || "A manutenção não foi concluída.");
      setPrintService({ status: "verificando" });
      setTimeout(load, 1500);
    } catch (error) {
      setPrintService((current) => ({ ...current, status: "offline", error: error?.message || String(error) }));
    } finally {
      setServiceAction("");
    }
  }, [load]);

  const checkUpdate = useCallback(async () => {
    const nextUpdater = await window.electron?.verificarAtualizacao?.();
    if (nextUpdater) setDiag((current) => ({ ...(current || {}), updater: nextUpdater }));
  }, []);

  const grace = getOfflineGrace();
  const operation = readPrintOperationSettings();
  const printers = printService?.printers?.length ? printService.printers : (diag?.printers || []);
  const defaultPrinter = printers.find((printer) => printer.isDefault)?.name;
  const updater = diag?.updater || {};
  const installation = diag?.installation || window.movyoInstall || {};
  const localMode = ["server", "terminal"].includes(installation.role);
  const localApiLabel = { online: "Online", offline: "Sem resposta" }[installation.localApi] || "Verificando";
  const database = installation.databaseInfo;
  const databaseLabel = {
    ready: "Conectado", unavailable: "Indisponível", unknown: "Sem leitura",
  }[installation.database] || "Verificando";
  const updaterLabel = updater.status === "downloading"
    ? `${UPDATE_LABELS[updater.status]} · ${updater.progress || 0}%`
    : updater.availableVersion && ["available", "ready"].includes(updater.status)
      ? `${UPDATE_LABELS[updater.status]} · v${updater.availableVersion}`
      : UPDATE_LABELS[updater.status] || updater.status || "—";

  const checks = useMemo(() => [
    { ok: navigator.onLine, important: operationState.mode !== "local" || !operationState.accessible },
    { ok: apiState.status === "online", important: operationState.mode !== "local" || !operationState.accessible },
    { ok: operationState.mode === "cloud" || (operationState.mode === "local" && operationState.accessible), important: true },
    { ok: printService.status === "online", important: true },
    { ok: queue.falhas === 0, important: true },
    { ok: caixa.status === "online", important: false },
    { ok: printers.length > 0, important: false },
    { ok: grace.allowed, important: false },
  ], [apiState.status, caixa.status, grace.allowed, printService.status, printers.length, queue.falhas, operationState.mode, operationState.accessible]);

  const score = Math.round((checks.filter((item) => item.ok).length / checks.length) * 100);
  const critical = checks.some((item) => item.important && !item.ok);
  const overallState = critical ? "error" : score < 100 ? "warn" : "ok";

  const issues = useMemo(() => {
    const list = [];
    if (!navigator.onLine) list.push({ severity: "error", title: "Computador sem internet", detail: operationState.mode === "local" && operationState.accessible ? "A operação local está disponível. A sincronização depende da internet." : "A continuidade das vendas depende da autoridade de operação e da conexão com o servidor responsável.", actionLabel: "Verificar novamente", onAction: load });
    if (apiState.status !== "online") list.push({ severity: operationState.mode === "local" && operationState.accessible ? "warn" : "error", title: "API externa do MV Sistemas indisponível", detail: apiState.error || "Não foi possível validar a conexão com o servidor.", actionLabel: "Tentar novamente", onAction: load });
    if (printService.status === "offline") list.push({ severity: "error", title: "Serviço local de impressão offline", detail: "As vias ficam na fila até o serviço voltar.", actionLabel: "Reiniciar serviço", onAction: () => serviceCommand("restart") });
    if (queue.falhas > 0) list.push({ severity: "error", title: `${queue.falhas} impressão(ões) com falha`, detail: "Revise a impressora e reenvie as vias abaixo.", actionLabel: "Repetir falhas", onAction: retryAllFailedPrintJobs });
    if (queue.pendentes > 0) list.push({ severity: "warn", title: `${queue.pendentes} impressão(ões) aguardando`, detail: `A mais antiga está na fila há ${durationFrom(queue.maisAntigoPendenteEm)}.`, actionLabel: "Processar agora", onAction: processPrintQueue });
    if (!printers.length) list.push({ severity: "warn", title: "Nenhuma impressora detectada", detail: "Confirme o cabo, o driver do Windows e a instalação do equipamento.", actionLabel: "Configurar impressão", onAction: () => navigate("/configuracoes", { state: { tab: 4 } }) });
    if (!caixa.aberto) list.push({ severity: "warn", title: "Caixa fechado", detail: "Pedidos de balcão e lançamentos financeiros ficam bloqueados.", actionLabel: "Abrir caixa", onAction: () => navigate("/caixa") });
    return list;
  }, [apiState.error, apiState.status, caixa.aberto, load, navigate, printService.status, printers.length, queue.falhas, queue.maisAntigoPendenteEm, queue.pendentes, serviceCommand, operationState.mode, operationState.accessible]);

  const filteredJobs = useMemo(() => {
    const list = [...(queue.items || [])].sort((a, b) =>
      new Date(b.criadoEm || 0).getTime() - new Date(a.criadoEm || 0).getTime()
    );
    return queueFilter === "todos" ? list : list.filter((item) => item.status === queueFilter);
  }, [queue.items, queueFilter]);

  const routesConfigured = Object.values(operation.routes || {}).filter((route) => route.enabled);

  return (
    <Box sx={{ minHeight: "100vh", p: { xs: 1.5, md: 3 }, bgcolor: "#f6f8fc" }}>
      <Box sx={{ maxWidth: 1480, mx: "auto" }}>
        <Paper
          className="movyo-dark-hero"
          elevation={0}
          sx={{
            position: "relative",
            overflow: "hidden",
            p: { xs: 2.2, md: 3 },
            borderRadius: 5,
            color: "white",
            background: "linear-gradient(125deg,#101827 0%,#123C55 52%,#075039 100%) !important",
            boxShadow: "0 26px 70px rgba(15,23,42,.2)",
            "&::after": {
              content: '""',
              position: "absolute",
              width: 310,
              height: 310,
              borderRadius: "50%",
              right: -85,
              top: -170,
              background: "linear-gradient(135deg,rgba(8,114,70,.6),rgba(7,50,89,.56))",
            },
          }}
        >
          <Stack direction={{ xs: "column", lg: "row" }} justifyContent="space-between" gap={2.5} sx={{ position: "relative", zIndex: 1 }}>
            <Box>
              <Chip icon={<SecurityRoundedIcon />} label="Central de saúde da operação" sx={{ color: "white", bgcolor: "rgba(255,255,255,.12)", "& .MuiChip-icon": { color: "#6CE6A4" } }} />
              <Typography sx={{ mt: 1.2, fontSize: { xs: 28, md: 37 }, fontWeight: 950, letterSpacing: -1.2 }}>
                Tudo funcionando para vender
              </Typography>
              <Typography sx={{ mt: 0.5, maxWidth: 680, color: "rgba(255,255,255,.72)" }}>
                Internet, API, caixa, impressão e atualizações reunidos em um único lugar.
              </Typography>
              {lastCheck && (
                <Typography sx={{ mt: 1.5, fontSize: 11.5, color: "rgba(255,255,255,.6)" }}>
                  Última verificação: {lastCheck.toLocaleTimeString("pt-BR")}
                </Typography>
              )}
            </Box>

            <Stack direction="row" alignItems="center" gap={2}>
              <Box sx={{ position: "relative", width: 92, height: 92, display: "grid", placeItems: "center" }}>
                <CircularProgress
                  variant="determinate"
                  value={100}
                  size={92}
                  thickness={4}
                  sx={{ position: "absolute", color: "rgba(255,255,255,.12)" }}
                />
                <CircularProgress
                  variant="determinate"
                  value={score}
                  size={92}
                  thickness={4}
                  sx={{ position: "absolute", color: overallState === "ok" ? "#4ade80" : overallState === "warn" ? "#fbbf24" : "#fb7185" }}
                />
                <Box sx={{ textAlign: "center" }}>
                  <Typography sx={{ fontSize: 23, lineHeight: 1, fontWeight: 950 }}>{score}%</Typography>
                  <Typography sx={{ fontSize: 9.5, opacity: 0.7 }}>saúde</Typography>
                </Box>
              </Box>
              <Stack gap={0.8}>
                <Chip
                  color={overallState === "ok" ? "success" : overallState === "warn" ? "warning" : "error"}
                  label={overallState === "ok" ? "Operação saudável" : overallState === "warn" ? "Requer atenção" : "Ação necessária"}
                  sx={{ fontWeight: 950 }}
                />
                <Button
                  variant="contained"
                  startIcon={loading ? <CircularProgress size={16} color="inherit" /> : <RefreshRoundedIcon />}
                  onClick={load}
                  disabled={loading}
                >
                  Verificar agora
                </Button>
              </Stack>
            </Stack>
          </Stack>
        </Paper>

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2,minmax(0,1fr))", xl: "repeat(4,minmax(0,1fr))" }, gap: 1.5, mt: 2 }}>
          <HealthCard
            icon={<CloudDoneRoundedIcon />}
            label="API externa do MV Sistemas"
            value={apiState.status === "online" ? `Online · ${apiState.ms} ms` : "Sem resposta"}
            detail={apiState.status === "online" ? API_URL : apiState.error || "Verificando conexão"}
            state={apiState.status === "online" ? "ok" : "error"}
          />
          <HealthCard
            icon={<PrintRoundedIcon />}
            label="Impressão local"
            value={printService.status === "online" ? `Serviço ativo · v${printService.version || "?"}` : "Serviço offline"}
            detail={`${printers.length} impressora(s) detectada(s) · ${routesConfigured.length} destino(s) ativo(s)${printService.source ? ` · ${printService.source}` : ""}`}
            state={printService.status === "online" ? (queue.falhas ? "error" : queue.pendentes ? "warn" : "ok") : "error"}
          />
          <HealthCard
            icon={<PointOfSaleRoundedIcon />}
            label="Caixa"
            value={caixa.aberto ? "Aberto para vendas" : "Caixa fechado"}
            detail={caixa.aberto ? `${caixa.data?.operadorNome || "Operador"} · ${dateTime(caixa.data?.abertoEm)}` : "Abra antes de iniciar o balcão"}
            state={caixa.status === "erro" ? "error" : caixa.aberto ? "ok" : "warn"}
          />
          <HealthCard
            icon={<ComputerRoundedIcon />}
            label="Aplicativo"
            value={`MV Sistemas ${diag?.app?.version ? `v${diag.app.version}` : "Desktop"}`}
            detail={`Atualizações · ${updaterLabel}`}
            state={["error", "unavailable"].includes(updater.status) ? "warn" : "ok"}
          />
        </Box>

        <Paper component="section" aria-labelledby="diagnostico-instalacao" elevation={0} sx={{ mt: 2, p: 2, borderRadius: 4 }}>
          <Typography id="diagnostico-instalacao" sx={{ color: "#0f172a", fontSize: 16, fontWeight: 950 }}>
            Operação da loja e instalação
          </Typography>
          <Alert severity={operationState.mode === "cloud" || (operationState.mode === "local" && operationState.accessible) ? "success" : "warning"} sx={{ mt: 2 }}>
            <Typography fontWeight={800}>
              {operationState.mode === "cloud" ? "Operação ativa: Nuvem (AWS)" :
                operationState.mode === "local" ? "Operação atribuída ao servidor local" :
                operationState.mode === "checking" ? "Consultando modo de operação..." : "Modo de operação não confirmado"}
            </Typography>
            {operationState.mode === "cloud" && localMode && "Os serviços locais estão instalados. A loja está gravando na nuvem e a operação offline está desativada."}
            {operationState.mode === "local" && (operationState.accessible
              ? operationState.confirmedBy === "local" ? "Confirmado pelo servidor local. A nuvem está indisponível." : "Este computador consegue acessar o servidor responsável pelas gravações."
              : "Este computador não conseguiu acessar o servidor que está autorizado a gravar. Confira a rede local ou solicite o retorno para a nuvem.")}
            {operationState.mode === "unknown" && "Confira a conexão e atualize o diagnóstico."}
          </Alert>
          <Box component="dl" sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3,minmax(0,1fr))" }, gap: 2, mb: 0 }}>
            <Box>
              <Typography component="dt" variant="body2" color="text.secondary">Tipo de instalação no Windows</Typography>
              <Typography component="dd" sx={{ m: 0, fontWeight: 800 }}>{INSTALLATION_LABELS[installation.role] || "Não identificado"}</Typography>
              {diag?.system?.hostname && <Typography variant="caption" color="text.secondary">{diag.system.hostname}</Typography>}
            </Box>
            {localMode && (
              <Box>
                <Typography component="dt" variant="body2" color="text.secondary">API do servidor local</Typography>
                <Typography component="dd" sx={{ m: 0, fontWeight: 800 }}>{localApiLabel}</Typography>
                <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>{installation.apiOrigin}</Typography>
              </Box>
            )}
            <Box>
              <Typography component="dt" variant="body2" color="text.secondary">{localMode ? "Banco do servidor local" : "Banco de dados"}</Typography>
              <Typography component="dd" sx={{ m: 0, fontWeight: 800 }}>{localMode ? databaseLabel : "Gerenciado na nuvem"}</Typography>
              {database ? (
                <Typography variant="caption" color="text.secondary">{database.engine} {database.version}</Typography>
              ) : installation.database === "ready" && (
                <Typography variant="caption" color="text.secondary">Versão não informada pelo servidor</Typography>
              )}
            </Box>
          </Box>
          {localMode && operationState.mode !== "cloud" && sessionStorage.getItem("movyoOperationalLinkError") && (
            <Alert severity="warning" sx={{ mt: 2 }}>{sessionStorage.getItem("movyoOperationalLinkError")}</Alert>
          )}
          <ConfigurarServidorLocal segmento={getStoredRestaurantePlano().segmento} sx={{ mt: 2 }} />
          {operationState.mode === "local" && <RetornarNuvem />}
          {operationState.mode === "cloud" && installation.role === "server" &&
            <Button sx={{ mt: 2 }} variant="contained" onClick={reactivateLocal} disabled={reactivating}>
              {reactivating ? "Importando histórico..." : "Reativar operação local"}
            </Button>}
          {reactivationMessage && <Alert severity={operationState.mode === "local" && operationState.accessible ? "success" : "info"} sx={{ mt: 2 }}>{reactivationMessage}</Alert>}
        </Paper>

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", xl: "minmax(0,1.45fr) minmax(330px,.55fr)" }, gap: 2, mt: 2 }}>
          <Paper elevation={0} sx={{ p: { xs: 1.6, md: 2.2 }, borderRadius: 4 }}>
            <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" gap={1.5} alignItems={{ md: "center" }}>
              <Box>
                <Typography sx={{ color: "#0f172a", fontSize: 18, fontWeight: 950 }}>Fila de impressão</Typography>
                <Typography sx={{ color: "#64748b", fontSize: 12 }}>
                  Cada destino possui confirmação independente e proteção contra duplicidade.
                </Typography>
              </Box>
              <Stack direction="row" gap={0.7} flexWrap="wrap">
                <Chip icon={<QueueRoundedIcon />} label={`${queue.pendentes} pendente(s)`} color={queue.pendentes ? "warning" : "default"} variant="outlined" />
                <Chip label={`${queue.falhas} falha(s)`} color={queue.falhas ? "error" : "default"} variant="outlined" />
                <Chip label={`${queue.impressos} concluída(s)`} color="success" variant="outlined" />
                <Chip label={`${queue.metrics?.duplicidadesEvitadas || 0} duplicada(s) evitada(s)`} color="success" variant="outlined" />
              </Stack>
            </Stack>

            <Stack direction="row" gap={0.7} flexWrap="wrap" sx={{ mt: 1.7 }}>
              {[
                ["todos", "Todos", queue.total],
                ["pendente", "Pendentes", queue.pendentes],
                ["falha", "Falhas", queue.falhas],
                ["impresso", "Concluídas", queue.impressos],
                ["cancelado", "Canceladas", queue.cancelados],
              ].map(([id, label, count]) => (
                <Chip
                  key={id}
                  clickable
                  color={queueFilter === id ? "primary" : "default"}
                  variant={queueFilter === id ? "filled" : "outlined"}
                  label={`${label} · ${count || 0}`}
                  onClick={() => setQueueFilter(id)}
                />
              ))}
              <Button size="small" startIcon={<PrintRoundedIcon />} onClick={processPrintQueue}>Processar fila</Button>
              {queue.falhas > 0 && <Button size="small" color="error" startIcon={<ReplayRoundedIcon />} onClick={retryAllFailedPrintJobs}>Repetir falhas</Button>}
              <Button size="small" color="inherit" onClick={clearFinishedPrintJobs}>Limpar concluídas</Button>
            </Stack>

            <TableContainer sx={{ mt: 1.5, maxHeight: 430, border: "1px solid #edf0f4", borderRadius: 3 }}>
              <Table stickyHeader size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 900 }}>Pedido / destino</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>Status</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>Criada</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>Tentativas</TableCell>
                    <TableCell sx={{ fontWeight: 900 }}>Detalhe</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 900 }}>Ações</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredJobs.slice(0, 80).map((job) => {
                    const status = STATUS_CONFIG[job.status] || { label: job.status || "—", color: "default" };
                    return (
                      <TableRow key={job.jobId} hover>
                        <TableCell>
                          <Typography sx={{ fontSize: 12.5, fontWeight: 950 }}>#{job.pedido?.numeroPedido || String(job.pedidoId || "").slice(-8)}</Typography>
                          <Typography sx={{ color: "#64748b", fontSize: 10.8 }}>{DESTINATION_LABELS[job.destinationId] || job.destinationId}</Typography>
                        </TableCell>
                        <TableCell><Chip size="small" color={status.color} variant="outlined" label={status.label} /></TableCell>
                        <TableCell>
                          <Typography sx={{ fontSize: 11.5 }}>{dateTime(job.criadoEm)}</Typography>
                          {job.impressoEm && <Typography sx={{ color: "#64748b", fontSize: 10.5 }}>Concluída {dateTime(job.impressoEm)}</Typography>}
                        </TableCell>
                        <TableCell>{job.tentativas || 0}</TableCell>
                        <TableCell sx={{ maxWidth: 260 }}>
                          <Tooltip title={job.erro || job.options?.routeLabel || ""}>
                            <Typography noWrap sx={{ color: job.erro ? "#b91c1c" : "#64748b", fontSize: 11.2 }}>
                              {job.erro || job.options?.routeLabel || "Sem ocorrências"}
                            </Typography>
                          </Tooltip>
                        </TableCell>
                        <TableCell align="right">
                          {job.status === "falha" && (
                            <Tooltip title="Tentar novamente">
                              <IconButton size="small" color="primary" onClick={() => retryPrintJob(job.jobId)}><ReplayRoundedIcon fontSize="small" /></IconButton>
                            </Tooltip>
                          )}
                          {["pendente", "processando", "falha"].includes(job.status) && (
                            <Tooltip title="Cancelar esta via">
                              <IconButton size="small" color="warning" onClick={() => cancelPrintJob(job.jobId)}><CancelRoundedIcon fontSize="small" /></IconButton>
                            </Tooltip>
                          )}
                          {["impresso", "cancelado", "falha"].includes(job.status) && (
                            <Tooltip title="Remover do histórico">
                              <IconButton size="small" color="error" onClick={() => removePrintJob(job.jobId)}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
                            </Tooltip>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!filteredJobs.length && (
                    <TableRow>
                      <TableCell colSpan={6}>
                        <Box sx={{ py: 5, textAlign: "center" }}>
                          <CheckCircleRoundedIcon sx={{ color: "#16a34a", fontSize: 34 }} />
                          <Typography sx={{ mt: 0.7, fontWeight: 950 }}>Nenhuma impressão neste filtro</Typography>
                          <Typography sx={{ color: "#64748b", fontSize: 12 }}>A fila está organizada.</Typography>
                        </Box>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>

          <Stack gap={2}>
            <Paper elevation={0} sx={{ p: 2, borderRadius: 4 }}>
              <Typography sx={{ color: "#0f172a", fontSize: 16, fontWeight: 950 }}>Ações recomendadas</Typography>
              <Typography sx={{ color: "#64748b", fontSize: 11.7, mb: 1.4 }}>Somente o que exige sua atenção agora.</Typography>
              <Stack gap={0.9}>
                {issues.length ? issues.map((issue) => <IssueRow key={issue.title} {...issue} />) : (
                  <Box sx={{ p: 2, textAlign: "center", borderRadius: 3, bgcolor: "rgba(22,163,74,.06)", border: "1px solid rgba(22,163,74,.14)" }}>
                    <CheckCircleRoundedIcon sx={{ color: "#16a34a", fontSize: 34 }} />
                    <Typography sx={{ color: "#166534", fontWeight: 950 }}>Nenhuma ação necessária</Typography>
                    <Typography sx={{ color: "#64748b", fontSize: 11.5 }}>A operação está pronta para trabalhar.</Typography>
                  </Box>
                )}
              </Stack>
            </Paper>

            <Paper elevation={0} sx={{ p: 2, borderRadius: 4 }}>
              <Typography sx={{ color: "#0f172a", fontSize: 16, fontWeight: 950 }}>Manutenção e suporte</Typography>
              <Divider sx={{ my: 1.3 }} />
              <Stack gap={0.85}>
                <Button fullWidth variant="outlined" startIcon={<SettingsRoundedIcon />} onClick={() => navigate("/configuracoes", { state: { tab: 4 } })}>
                  Configurar impressão
                </Button>
                <Button fullWidth variant="outlined" startIcon={<RestartAltRoundedIcon />} disabled={Boolean(serviceAction)} onClick={() => serviceCommand("restart")}>
                  {serviceAction === "restart" ? "Reiniciando serviço..." : "Reiniciar serviço de impressão"}
                </Button>
                <Button fullWidth variant="outlined" color="warning" startIcon={<BuildRoundedIcon />} disabled={Boolean(serviceAction)} onClick={() => serviceCommand("repair")}>
                  {serviceAction === "repair" ? "Reparando instalação..." : "Reparar serviço de impressão"}
                </Button>
                <Button fullWidth variant="outlined" startIcon={<FolderOpenRoundedIcon />} onClick={() => window.electron?.abrirPastaLogs?.()}>
                  Abrir pasta de logs
                </Button>
                <Button fullWidth variant="outlined" startIcon={<RefreshRoundedIcon />} onClick={checkUpdate}>
                  Verificar atualização
                </Button>
                <TerminalServerPicker />
                <DatabaseMaintenance />
              </Stack>

              <Divider sx={{ my: 1.5 }} />
              <Stack gap={0.7}>
                <Stack direction="row" justifyContent="space-between" gap={2}>
                  <Typography sx={{ color: "#64748b", fontSize: 11.5 }}>Socket em tempo real</Typography>
                  <Chip size="small" label={socket.status || "desconhecido"} color={socket.status === "online" ? "success" : socket.status === "reconectando" ? "warning" : "default"} />
                </Stack>
                <Stack direction="row" justifyContent="space-between" gap={2}>
                  <Typography sx={{ color: "#64748b", fontSize: 11.5 }}>Impressora padrão</Typography>
                  <Typography noWrap sx={{ maxWidth: 190, fontSize: 11.5, fontWeight: 900 }}>{defaultPrinter || "Não definida"}</Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between" gap={2}>
                  <Typography sx={{ color: "#64748b", fontSize: 11.5 }}>Validação local até</Typography>
                  <Typography sx={{ fontSize: 11.5, fontWeight: 900 }}>{grace.allowed ? new Date(grace.deadline).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "revalidação necessária"}</Typography>
                </Stack>
              </Stack>
            </Paper>
          </Stack>
        </Box>

        {updater.status === "unavailable" && updater.error && (
          <Alert severity="warning" sx={{ mt: 2 }}>{updater.error}</Alert>
        )}
      </Box>
    </Box>
  );
}
