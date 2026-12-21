import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Box,
  Button,
  Chip,
  Collapse,
  LinearProgress,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import WifiRoundedIcon from "@mui/icons-material/WifiRounded";
import PrintRoundedIcon from "@mui/icons-material/PrintRounded";
import PointOfSaleRoundedIcon from "@mui/icons-material/PointOfSaleRounded";
import QueueRoundedIcon from "@mui/icons-material/QueueRounded";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRoundedIcon from "@mui/icons-material/KeyboardArrowUpRounded";
import { useNavigate } from "react-router-dom";
import { getPrintQueueStatus } from "../services/printQueue";
import { checkPrintServiceHealth } from "../services/printServiceHealth";

function HealthItem({ icon, label, value, state, onClick }) {
  const palette = {
    ok: { color: "#15803d", bg: "rgba(22,163,74,.09)", border: "rgba(22,163,74,.18)" },
    warn: { color: "#b45309", bg: "rgba(245,158,11,.10)", border: "rgba(245,158,11,.2)" },
    error: { color: "#b91c1c", bg: "rgba(239,68,68,.09)", border: "rgba(239,68,68,.18)" },
  }[state] || { color: "#475569", bg: "#f8fafc", border: "#e2e8f0" };

  return (
    <Tooltip title={onClick ? `Abrir ${label.toLowerCase()}` : ""}>
      <Box
        component={onClick ? "button" : "div"}
        type={onClick ? "button" : undefined}
        onClick={onClick}
        sx={{
          appearance: "none",
          display: "flex",
          alignItems: "center",
          gap: 0.8,
          px: 1.05,
          py: 0.72,
          borderRadius: 2.4,
          border: `1px solid ${palette.border}`,
          bgcolor: palette.bg,
          color: palette.color,
          cursor: onClick ? "pointer" : "default",
          font: "inherit",
          textAlign: "left",
          transition: "transform .16s ease, box-shadow .16s ease",
          "&:hover": onClick ? { transform: "translateY(-1px)", boxShadow: "0 8px 20px rgba(15,23,42,.07)" } : {},
        }}
      >
        <Box sx={{ display: "grid", placeItems: "center", "& svg": { fontSize: 17 } }}>{icon}</Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: 10.5, lineHeight: 1.1, opacity: 0.72, fontWeight: 850 }}>{label}</Typography>
          <Typography noWrap sx={{ fontSize: 12.2, lineHeight: 1.25, fontWeight: 950 }}>{value}</Typography>
        </Box>
      </Box>
    </Tooltip>
  );
}

export default function OperationHealthBar({ caixaAberto, autoPrintEnabled }) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [printService, setPrintService] = useState("checking");
  const [queue, setQueue] = useState(() => getPrintQueueStatus());

  const refresh = useCallback(async () => {
    setOnline(navigator.onLine);
    setQueue(getPrintQueueStatus());
    const health = await checkPrintServiceHealth({ timeoutMs: 1800, socketFallback: true });
    setPrintService(health.online ? "online" : "offline");
  }, []);

  useEffect(() => {
    refresh();
    const onConnectivity = () => refresh();
    const onQueue = (event) => setQueue(event.detail || getPrintQueueStatus());
    window.addEventListener("online", onConnectivity);
    window.addEventListener("offline", onConnectivity);
    window.addEventListener("movyo:print-queue-changed", onQueue);
    const timer = setInterval(refresh, 15000);
    return () => {
      window.removeEventListener("online", onConnectivity);
      window.removeEventListener("offline", onConnectivity);
      window.removeEventListener("movyo:print-queue-changed", onQueue);
      clearInterval(timer);
    };
  }, [refresh]);

  const issues = useMemo(() => {
    const list = [];
    if (!online) list.push("Sem internet; pedidos serão sincronizados quando a conexão voltar.");
    if (printService === "offline") list.push("Serviço de impressão offline.");
    if (queue.falhas) list.push(`${queue.falhas} impressão(ões) com falha.`);
    if (queue.pendentes) list.push(`${queue.pendentes} impressão(ões) aguardando processamento.`);
    if (!caixaAberto) list.push("Caixa fechado; vendas de balcão ficam bloqueadas.");
    if (!autoPrintEnabled) list.push("Impressão automática desativada nesta estação.");
    return list;
  }, [autoPrintEnabled, caixaAberto, online, printService, queue.falhas, queue.pendentes]);

  const healthy = issues.length === 0;
  const printState = printService === "online" ? (queue.falhas ? "error" : queue.pendentes ? "warn" : "ok") : "error";

  return (
    <Paper
      elevation={0}
      sx={{
        overflow: "hidden",
        borderRadius: 3,
        border: healthy ? "1px solid rgba(22,163,74,.18)" : "1px solid rgba(245,158,11,.22)",
        background: healthy
          ? "linear-gradient(110deg,rgba(240,253,244,.96),rgba(255,255,255,.96))"
          : "linear-gradient(110deg,rgba(255,251,235,.98),rgba(255,255,255,.96))",
      }}
    >
      <Stack
        direction={{ xs: "column", lg: "row" }}
        alignItems={{ lg: "center" }}
        justifyContent="space-between"
        gap={1.2}
        sx={{ px: 1.35, py: 1.15 }}
      >
        <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 210 }}>
          <Box
            sx={{
              width: 34,
              height: 34,
              borderRadius: 2.2,
              display: "grid",
              placeItems: "center",
              color: healthy ? "#15803d" : "#b45309",
              bgcolor: healthy ? "rgba(22,163,74,.11)" : "rgba(245,158,11,.13)",
            }}
          >
            {healthy ? <CheckCircleRoundedIcon /> : <WarningAmberRoundedIcon />}
          </Box>
          <Box>
            <Typography sx={{ color: "#0f172a", fontSize: 13.2, lineHeight: 1.2, fontWeight: 950 }}>
              {healthy ? "Operação saudável" : `${issues.length} ponto(s) precisam de atenção`}
            </Typography>
            <Typography sx={{ color: "#64748b", fontSize: 10.8 }}>
              Monitoramento local atualizado automaticamente
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" flexWrap="wrap" gap={0.7}>
          <HealthItem
            icon={<WifiRoundedIcon />}
            label="Internet"
            value={online ? "Conectada" : "Offline"}
            state={online ? "ok" : "error"}
          />
          <HealthItem
            icon={<PrintRoundedIcon />}
            label="Impressão"
            value={printService === "online" ? "Serviço ativo" : printService === "checking" ? "Verificando" : "Serviço offline"}
            state={printService === "checking" ? "warn" : printState}
            onClick={() => navigate("/configuracoes", { state: { tab: 4 } })}
          />
          <HealthItem
            icon={<QueueRoundedIcon />}
            label="Fila"
            value={queue.falhas ? `${queue.falhas} falha(s)` : queue.pendentes ? `${queue.pendentes} pendente(s)` : "Em dia"}
            state={queue.falhas ? "error" : queue.pendentes ? "warn" : "ok"}
            onClick={() => navigate("/diagnostico")}
          />
          <HealthItem
            icon={<PointOfSaleRoundedIcon />}
            label="Caixa"
            value={caixaAberto ? "Aberto" : "Fechado"}
            state={caixaAberto ? "ok" : "warn"}
            onClick={() => navigate("/caixa")}
          />
        </Stack>

        <Stack direction="row" gap={0.7}>
          <Button size="small" onClick={() => navigate("/diagnostico")} sx={{ whiteSpace: "nowrap" }}>
            Ver central
          </Button>
          <Button
            size="small"
            color="inherit"
            endIcon={expanded ? <KeyboardArrowUpRoundedIcon /> : <KeyboardArrowDownRoundedIcon />}
            onClick={() => setExpanded((value) => !value)}
            sx={{ minWidth: 0, px: 1 }}
          >
            {expanded ? "Ocultar" : "Detalhes"}
          </Button>
        </Stack>
      </Stack>

      <Collapse in={expanded}>
        <Box sx={{ px: 1.5, pb: 1.35 }}>
          <LinearProgress
            variant="determinate"
            value={Math.max(12, ((6 - issues.length) / 6) * 100)}
            sx={{
              height: 5,
              borderRadius: 99,
              bgcolor: "rgba(148,163,184,.14)",
              "& .MuiLinearProgress-bar": {
                borderRadius: 99,
                background: healthy ? "#16a34a" : "linear-gradient(90deg,#f59e0b,#087246)",
              },
            }}
          />
          <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mt: 1 }}>
            {healthy ? (
              <Chip size="small" color="success" variant="outlined" label="Nenhuma ação necessária agora" />
            ) : issues.map((issue) => (
              <Chip key={issue} size="small" variant="outlined" color="warning" label={issue} />
            ))}
            {queue.metrics?.duplicidadesEvitadas > 0 && (
              <Chip
                size="small"
                variant="outlined"
                color="success"
                label={`${queue.metrics.duplicidadesEvitadas} impressão(ões) duplicada(s) evitada(s)`}
              />
            )}
          </Stack>
        </Box>
      </Collapse>
    </Paper>
  );
}
