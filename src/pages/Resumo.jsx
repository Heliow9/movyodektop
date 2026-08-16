import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  LinearProgress,
  Paper,
  Skeleton,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import TrendingDownRoundedIcon from "@mui/icons-material/TrendingDownRounded";
import PaidRoundedIcon from "@mui/icons-material/PaidRounded";
import ReceiptLongRoundedIcon from "@mui/icons-material/ReceiptLongRounded";
import ShoppingBagRoundedIcon from "@mui/icons-material/ShoppingBagRounded";
import CancelRoundedIcon from "@mui/icons-material/CancelRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import AutoGraphRoundedIcon from "@mui/icons-material/AutoGraphRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import TimerRoundedIcon from "@mui/icons-material/TimerRounded";
import DeliveryDiningRoundedIcon from "@mui/icons-material/DeliveryDiningRounded";
import { fetchResumoOperacao } from "../services/api";

const COLORS = ["#ff3b8a", "#ff8a34", "#7c3aed", "#16a34a", "#2563eb", "#06b6d4"];

function pad(value) {
  return String(value).padStart(2, "0");
}

function currentReference(period) {
  const date = new Date();
  if (period === "ano") return String(date.getFullYear());
  if (period === "mes") return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shiftReference(period, reference, amount) {
  if (period === "ano") return String((Number(reference) || new Date().getFullYear()) + amount);
  const parts = String(reference).split("-").map(Number);
  const date = period === "mes"
    ? new Date(parts[0], (parts[1] || 1) - 1 + amount, 1)
    : new Date(parts[0], (parts[1] || 1) - 1, (parts[2] || 1) + amount);
  return period === "mes"
    ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
    : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function money(value) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function compact(value) {
  return new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value || 0));
}

function normalizeProductName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isFreteProduto(item = {}) {
  const nome = normalizeProductName(item.nome);
  const tipo = normalizeProductName(item.tipo || item.categoria);
  return ["frete", "entrega", "taxa entrega", "taxa de entrega", "delivery fee"].includes(nome) ||
    ["frete", "taxa entrega", "taxa de entrega"].includes(tipo);
}

function Delta({ value, inverse = false }) {
  const number = Number(value || 0);
  const trendingUp = number >= 0;
  const favorable = inverse ? number <= 0 : number >= 0;
  return (
    <Chip
      size="small"
      icon={trendingUp ? <TrendingUpRoundedIcon /> : <TrendingDownRoundedIcon />}
      label={`${trendingUp ? "+" : ""}${number.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}
      sx={{
        height: 25,
        fontWeight: 900,
        bgcolor: favorable ? "rgba(22,163,74,.11)" : "rgba(239,68,68,.10)",
        color: favorable ? "#15803d" : "#b91c1c",
        "& .MuiChip-icon": { color: "inherit" },
      }}
    />
  );
}

function Kpi({ label, value, delta, icon, color, hint, inverseDelta = false }) {
  return (
    <Paper
      elevation={0}
      sx={{
        p: 2.1,
        minHeight: 142,
        borderRadius: 4,
        border: "1px solid rgba(15,23,42,.07)",
        boxShadow: "0 18px 50px rgba(15,23,42,.07)",
        background: `radial-gradient(circle at 100% 0%, ${color}18, transparent 56%), #fff`,
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
        <Box
          sx={{
            width: 44,
            height: 44,
            borderRadius: 3,
            display: "grid",
            placeItems: "center",
            bgcolor: `${color}14`,
            color,
          }}
        >
          {icon}
        </Box>
        <Delta value={delta} inverse={inverseDelta} />
      </Stack>
      <Typography sx={{ mt: 1.4, fontSize: 12, color: "#64748b", fontWeight: 800 }}>{label}</Typography>
      <Typography sx={{ fontSize: 25, lineHeight: 1.15, color: "#0f172a", fontWeight: 950, letterSpacing: -0.7 }}>
        {value}
      </Typography>
      <Typography sx={{ mt: 0.45, fontSize: 11.5, color: "#94a3b8" }}>{hint}</Typography>
    </Paper>
  );
}

function ChartCard({ title, subtitle, action, children, sx }) {
  return (
    <Paper
      elevation={0}
      sx={{
        p: { xs: 1.8, md: 2.3 },
        borderRadius: 4,
        border: "1px solid rgba(15,23,42,.07)",
        boxShadow: "0 20px 60px rgba(15,23,42,.07)",
        minWidth: 0,
        ...sx,
      }}
    >
      <Stack direction="row" alignItems="flex-start" justifyContent="space-between" gap={2} sx={{ mb: 2 }}>
        <Box>
          <Typography sx={{ color: "#0f172a", fontWeight: 950, fontSize: 17 }}>{title}</Typography>
          <Typography sx={{ color: "#64748b", fontSize: 12.5, mt: 0.25 }}>{subtitle}</Typography>
        </Box>
        {action}
      </Stack>
      {children}
    </Paper>
  );
}

const loadingMetrics = [
  {
    label: "Faturamento",
    hint: "Somando vendas válidas",
    color: "#16a34a",
    icon: <PaidRoundedIcon fontSize="small" />,
  },
  {
    label: "Pedidos",
    hint: "Conferindo pedidos confirmados",
    color: "#7c3aed",
    icon: <ReceiptLongRoundedIcon fontSize="small" />,
  },
  {
    label: "Ticket médio",
    hint: "Calculando valor por pedido",
    color: "#2563eb",
    icon: <ShoppingBagRoundedIcon fontSize="small" />,
  },
  {
    label: "Cancelamentos",
    hint: "Validando ocorrências do período",
    color: "#ef4444",
    icon: <CancelRoundedIcon fontSize="small" />,
  },
];

const loadingBars = [34, 48, 42, 67, 54, 76, 62, 84, 70, 91, 73, 86];

function LoadingKpi({ metric, index }) {
  return (
    <Paper
      elevation={0}
      sx={{
        p: 2.1,
        minHeight: 142,
        borderRadius: 4,
        border: "1px solid rgba(15,23,42,.07)",
        boxShadow: "0 18px 50px rgba(15,23,42,.06)",
        background: `radial-gradient(circle at 100% 0%, ${metric.color}15, transparent 56%), #fff`,
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
        <Box
          sx={{
            width: 44,
            height: 44,
            borderRadius: 3,
            display: "grid",
            placeItems: "center",
            bgcolor: `${metric.color}14`,
            color: metric.color,
            animation: `movyoLoadingBreathe 1.8s ease-in-out ${index * 120}ms infinite`,
          }}
        >
          {metric.icon}
        </Box>
        <Skeleton animation="wave" variant="rounded" width={62} height={25} sx={{ borderRadius: 99 }} />
      </Stack>
      <Typography sx={{ mt: 1.4, fontSize: 12, color: "#64748b", fontWeight: 800 }}>
        {metric.label}
      </Typography>
      <Skeleton
        animation="wave"
        variant="rounded"
        width={index === 0 || index === 2 ? "58%" : "38%"}
        height={26}
        sx={{ mt: 0.4, borderRadius: 1.5, bgcolor: `${metric.color}12` }}
      />
      <Typography sx={{ mt: 0.65, fontSize: 11.5, color: "#94a3b8" }}>{metric.hint}</Typography>
    </Paper>
  );
}

function LoadingChart() {
  return (
    <ChartCard
      title="Pulso de vendas"
      subtitle="Preparando faturamento e volume de pedidos"
      action={
        <Chip
          size="small"
          label="Sincronizando"
          sx={{ bgcolor: "#f1f5f9", color: "#64748b", fontWeight: 850 }}
        />
      }
    >
      <Box
        sx={{
          position: "relative",
          height: { xs: 300, md: 380 },
          overflow: "hidden",
          borderRadius: 3,
          bgcolor: "#fbfcfe",
          border: "1px solid #f1f5f9",
          "&::after": {
            content: '""',
            position: "absolute",
            inset: 0,
            transform: "translateX(-110%)",
            background: "linear-gradient(105deg, transparent 38%, rgba(255,255,255,.78) 50%, transparent 62%)",
            animation: "movyoLoadingSweep 2.1s ease-in-out infinite",
            pointerEvents: "none",
          },
        }}
      >
        <Box sx={{ position: "absolute", inset: { xs: "20px 14px 36px 14px", md: "24px 28px 40px 28px" } }}>
          {[0, 25, 50, 75, 100].map((top) => (
            <Box
              key={top}
              sx={{
                position: "absolute",
                top: `${top}%`,
                left: 0,
                right: 0,
                borderTop: "1px dashed #e7ebf1",
              }}
            />
          ))}

          <Box
            component="svg"
            viewBox="0 0 1000 260"
            preserveAspectRatio="none"
            aria-hidden="true"
            sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}
          >
            <defs>
              <linearGradient id="movyoLoadingArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ff3b8a" stopOpacity=".19" />
                <stop offset="100%" stopColor="#ff3b8a" stopOpacity=".015" />
              </linearGradient>
            </defs>
            <path
              d="M0 215 C65 200 90 210 145 182 S250 198 305 148 S405 165 465 122 S570 146 625 98 S725 125 780 73 S890 96 1000 35 L1000 260 L0 260 Z"
              fill="url(#movyoLoadingArea)"
            />
            <path
              d="M0 215 C65 200 90 210 145 182 S250 198 305 148 S405 165 465 122 S570 146 625 98 S725 125 780 73 S890 96 1000 35"
              fill="none"
              stroke="#ff3b8a"
              strokeWidth="5"
              strokeLinecap="round"
              opacity=".58"
            />
          </Box>

          <Box sx={{ position: "absolute", inset: 0, display: "flex", alignItems: "flex-end", justifyContent: "space-around", gap: 1 }}>
            {loadingBars.map((height, index) => (
              <Box
                key={height + index}
                sx={{
                  width: { xs: 8, sm: 13, md: 18 },
                  maxWidth: 20,
                  height: `${height}%`,
                  borderRadius: "7px 7px 2px 2px",
                  background: "linear-gradient(180deg, rgba(124,58,237,.5), rgba(124,58,237,.16))",
                  transformOrigin: "bottom",
                  animation: `movyoLoadingBar 1.7s ease-in-out ${index * 65}ms infinite`,
                }}
              />
            ))}
          </Box>
        </Box>

        <Stack
          direction="row"
          justifyContent="space-between"
          sx={{ position: "absolute", left: { xs: 14, md: 28 }, right: { xs: 14, md: 28 }, bottom: 12 }}
        >
          {["Início", "Meio do período", "Agora"].map((label) => (
            <Typography key={label} sx={{ color: "#a1aabd", fontSize: 10.5, fontWeight: 750 }}>
              {label}
            </Typography>
          ))}
        </Stack>
      </Box>
    </ChartCard>
  );
}

function LoadingDetails() {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "minmax(0, .9fr) minmax(0, 1.1fr)" }, gap: 2 }}>
      <ChartCard title="Meios de pagamento" subtitle="Organizando a participação no faturamento">
        <Box sx={{ minHeight: 245, display: "grid", placeItems: "center" }}>
          <Box
            sx={{
              position: "relative",
              width: 164,
              height: 164,
              borderRadius: "50%",
              background: "conic-gradient(#ff3b8a 0 29%, #ffb15c 29% 52%, #7c3aed 52% 73%, #e8edf4 73% 100%)",
              opacity: 0.64,
              animation: "movyoLoadingBreathe 1.8s ease-in-out infinite",
              "&::after": {
                content: '""',
                position: "absolute",
                inset: 34,
                borderRadius: "50%",
                bgcolor: "#fff",
                boxShadow: "inset 0 0 0 1px #f1f5f9",
              },
            }}
          />
        </Box>
      </ChartCard>

      <ChartCard title="Produtos que puxam a operação" subtitle="Montando o ranking por quantidade vendida">
        <Stack gap={1.7} sx={{ pt: 0.6 }}>
          {[88, 74, 61, 47, 35].map((width, index) => (
            <Box key={width}>
              <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 0.75 }}>
                <Typography sx={{ width: 22, color: index < 3 ? "#ff3b8a" : "#94a3b8", fontWeight: 950 }}>
                  {index + 1}
                </Typography>
                <Skeleton animation="wave" width={`${Math.max(32, width - 16)}%`} height={19} sx={{ borderRadius: 1 }} />
                <Skeleton animation="wave" width={70} height={19} sx={{ ml: "auto", borderRadius: 1 }} />
              </Stack>
              <Box sx={{ ml: 4, height: 7, bgcolor: "#f1f5f9", borderRadius: 99, overflow: "hidden" }}>
                <Box
                  sx={{
                    height: "100%",
                    width: `${width}%`,
                    borderRadius: 99,
                    background: "linear-gradient(90deg, rgba(255,59,138,.48), rgba(255,155,45,.42))",
                    animation: `movyoLoadingBreathe 1.8s ease-in-out ${index * 90}ms infinite`,
                  }}
                />
              </Box>
            </Box>
          ))}
        </Stack>
      </ChartCard>
    </Box>
  );
}

export function LoadingResumo() {
  return (
    <Stack
      role="status"
      aria-live="polite"
      aria-busy="true"
      gap={2}
      sx={{
        "@keyframes movyoLoadingBreathe": {
          "0%, 100%": { opacity: 0.58, transform: "scale(1)" },
          "50%": { opacity: 1, transform: "scale(1.025)" },
        },
        "@keyframes movyoLoadingSweep": {
          "0%": { transform: "translateX(-110%)" },
          "65%, 100%": { transform: "translateX(110%)" },
        },
        "@keyframes movyoLoadingBar": {
          "0%, 100%": { transform: "scaleY(.9)", opacity: 0.58 },
          "50%": { transform: "scaleY(1)", opacity: 0.92 },
        },
        "@media (prefers-reduced-motion: reduce)": {
          "&, & *": {
            animationDuration: "0.01ms !important",
            animationIterationCount: "1 !important",
          },
        },
      }}
    >
      <Paper
        elevation={0}
        sx={{
          position: "relative",
          overflow: "hidden",
          px: { xs: 1.8, md: 2.2 },
          py: { xs: 1.7, md: 1.8 },
          borderRadius: 4,
          border: "1px solid rgba(124,58,237,.12)",
          boxShadow: "0 16px 42px rgba(30,41,59,.055)",
          background: "linear-gradient(118deg, #ffffff 0%, #fcf8ff 58%, #fff8f1 100%)",
        }}
      >
        <Stack direction={{ xs: "column", md: "row" }} alignItems={{ md: "center" }} justifyContent="space-between" gap={1.6}>
          <Stack direction="row" alignItems="center" gap={1.4}>
            <Box
              sx={{
                width: 46,
                height: 46,
                flex: "0 0 auto",
                borderRadius: 3,
                display: "grid",
                placeItems: "center",
                color: "white",
                background: "linear-gradient(135deg, #7c3aed, #ff3b8a 62%, #ff9b2d)",
                boxShadow: "0 10px 24px rgba(124,58,237,.22)",
                animation: "movyoLoadingBreathe 1.8s ease-in-out infinite",
              }}
            >
              <AutoGraphRoundedIcon />
            </Box>
            <Box>
              <Typography sx={{ color: "#172033", fontWeight: 950, fontSize: 15.5 }}>
                Montando sua visão executiva
              </Typography>
              <Typography sx={{ color: "#64748b", fontSize: 12.3, mt: 0.15 }}>
                Consolidando vendas, pagamentos e produtos do período selecionado.
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" flexWrap="wrap" gap={0.7} sx={{ pl: { xs: 0, md: 1 } }}>
            {["Vendas", "Pagamentos", "Produtos"].map((label, index) => (
              <Chip
                key={label}
                size="small"
                label={label}
                icon={
                  <Box
                    component="span"
                    sx={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      bgcolor: COLORS[index],
                      animation: `movyoLoadingBreathe 1.7s ease-in-out ${index * 180}ms infinite`,
                    }}
                  />
                }
                sx={{
                  bgcolor: "rgba(255,255,255,.78)",
                  border: "1px solid rgba(100,116,139,.12)",
                  color: "#526076",
                  fontWeight: 800,
                  "& .MuiChip-icon": { ml: 1.1 },
                }}
              />
            ))}
          </Stack>
        </Stack>
        <LinearProgress
          aria-label="Carregando resumo da operação"
          sx={{
            mt: 1.45,
            height: 4,
            borderRadius: 99,
            bgcolor: "rgba(124,58,237,.08)",
            "& .MuiLinearProgress-bar": {
              borderRadius: 99,
              background: "linear-gradient(90deg,#7c3aed,#ff3b8a,#ff9b2d)",
            },
          }}
        />
      </Paper>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0,1fr))", xl: "repeat(4, minmax(0,1fr))" }, gap: 1.6 }}>
        {loadingMetrics.map((metric, index) => (
          <LoadingKpi key={metric.label} metric={metric} index={index} />
        ))}
      </Box>

      <LoadingChart />
      <LoadingDetails />
    </Stack>
  );
}

export default function Resumo() {
  const restauranteId = String(localStorage.getItem("_id") || "");
  const [periodo, setPeriodo] = useState("dia");
  const [referencias, setReferencias] = useState({
    dia: currentReference("dia"),
    mes: currentReference("mes"),
    ano: currentReference("ano"),
  });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const referencia = referencias[periodo];
  const load = useCallback(async () => {
    if (!restauranteId) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetchResumoOperacao(restauranteId, { periodo, referencia });
      setData(response.data);
    } catch (err) {
      setError(err?.response?.data?.message || "Não foi possível carregar o resumo da operação.");
    } finally {
      setLoading(false);
    }
  }, [periodo, referencia, restauranteId]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPagamentos = useMemo(
    () => (data?.pagamentos || []).reduce((sum, item) => sum + Number(item.valor || 0), 0),
    [data]
  );
  const topProdutosVisiveis = useMemo(
    () => (data?.topProdutos || []).filter((item) => !isFreteProduto(item)),
    [data]
  );
  const topMax = Math.max(1, ...topProdutosVisiveis.map((item) => Number(item.quantidade || 0)));
  const resumo = data?.resumo || {};
  const comparacao = data?.comparacao || {};
  const operacao = data?.operacao || {};

  const exportCsv = useCallback(() => {
    if (!data) return;
    const rows = [
      ["Métrica", "Valor"],
      ["Período", data?.periodo?.label || referencia],
      ["Faturamento", Number(resumo.faturamento || 0).toFixed(2)],
      ["Pedidos", resumo.pedidos || 0],
      ["Ticket médio", Number(resumo.ticketMedio || 0).toFixed(2)],
      ["Cancelamentos", resumo.cancelamentos || 0],
      ["Tempo médio até aceite (min)", operacao.tempoAceiteMedioMin || 0],
      ["Tempo médio de preparo (min)", operacao.tempoPreparoMedioMin || 0],
      ["Tempo médio de entrega (min)", operacao.tempoEntregaMedioMin || 0],
      ["Pedidos iFood", operacao.pedidosIfood || 0],
      [],
      ["Canal", "Pedidos", "Faturamento", "Participação (%)"],
      ...(data?.origens || []).map((item) => [item.nome, item.pedidos, Number(item.faturamento || 0).toFixed(2), item.percentual || 0]),
      [],
      ["Produto", "Quantidade", "Faturamento"],
      ...topProdutosVisiveis.map((item) => [item.nome, item.quantidade, Number(item.faturamento || 0).toFixed(2)]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `resumo-movyo-${periodo}-${referencia}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [data, referencia, periodo, resumo, operacao, topProdutosVisiveis]);

  const referenceInput = periodo === "ano"
    ? { type: "number", inputProps: { min: 2020, max: 2100 } }
    : { type: periodo === "mes" ? "month" : "date", inputProps: {} };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        p: { xs: 1.5, md: 3 },
        background:
          "radial-gradient(circle at 0% 0%, rgba(255,59,138,.09), transparent 30rem), radial-gradient(circle at 100% 15%, rgba(255,155,45,.10), transparent 28rem), #f6f8fc",
      }}
    >
      <Box sx={{ maxWidth: 1480, mx: "auto" }}>
        <Paper
          className="movyo-summary-hero"
          elevation={0}
          sx={{
            position: "relative",
            overflow: "hidden",
            p: { xs: 2.2, md: 3.2 },
            mb: 2,
            borderRadius: 5,
            color: "white",
            backgroundColor: "#10172a !important",
            backgroundImage: "linear-gradient(125deg, #10172a 0%, #221b42 52%, #5f1847 100%) !important",
            boxShadow: "0 28px 80px rgba(30,41,59,.24)",
            "&::after": {
              content: '""',
              position: "absolute",
              width: 340,
              height: 340,
              borderRadius: "50%",
              right: -90,
              top: -180,
              background: "linear-gradient(135deg, rgba(255,59,138,.62), rgba(255,155,45,.54))",
              filter: "blur(2px)",
            },
          }}
        >
          <Box sx={{ position: "relative", zIndex: 1 }}>
            <Stack direction={{ xs: "column", lg: "row" }} justifyContent="space-between" gap={2.5}>
              <Box>
                <Stack direction="row" gap={1} alignItems="center" sx={{ mb: 1 }}>
                  <Chip
                    icon={<AutoGraphRoundedIcon />}
                    label="Visão executiva"
                    sx={{
                      bgcolor: "rgba(255,255,255,.12)",
                      color: "white",
                      border: "1px solid rgba(255,255,255,.16)",
                      fontWeight: 850,
                      "& .MuiChip-icon": { color: "#ffb15c" },
                    }}
                  />
                </Stack>
                <Typography sx={{ fontSize: { xs: 29, md: 38 }, fontWeight: 950, letterSpacing: -1.4 }}>
                  Resumo da operação
                </Typography>
                <Typography sx={{ mt: 0.7, color: "rgba(255,255,255,.72)", maxWidth: 620 }}>
                  Vendas, ritmo, canais e produtos em uma leitura única para decidir com confiança.
                </Typography>
              </Box>

              <Stack gap={1.1} alignItems={{ lg: "flex-end" }}>
                <ToggleButtonGroup
                  exclusive
                  value={periodo}
                  onChange={(_, value) => {
                    if (value) setPeriodo(value);
                  }}
                  size="small"
                  sx={{
                    bgcolor: "rgba(255,255,255,.08)",
                    borderRadius: 3,
                    p: 0.4,
                    "& .MuiToggleButton-root": {
                      border: 0,
                      borderRadius: "10px !important",
                      color: "rgba(255,255,255,.7)",
                      fontWeight: 900,
                      px: 2,
                    },
                    "& .Mui-selected": { bgcolor: "white !important", color: "#1e293b !important" },
                  }}
                >
                  <ToggleButton value="dia">Dia</ToggleButton>
                  <ToggleButton value="mes">Mês</ToggleButton>
                  <ToggleButton value="ano">Ano</ToggleButton>
                </ToggleButtonGroup>
                <Stack direction="row" gap={0.7} alignItems="center">
                  <IconButton
                    aria-label="Período anterior"
                    onClick={() => setReferencias((prev) => ({ ...prev, [periodo]: shiftReference(periodo, referencia, -1) }))}
                    sx={{ color: "white", bgcolor: "rgba(255,255,255,.09)" }}
                  >
                    <ArrowBackRoundedIcon />
                  </IconButton>
                  <TextField
                    {...referenceInput}
                    value={referencia}
                    onChange={(event) => setReferencias((prev) => ({ ...prev, [periodo]: event.target.value }))}
                    size="small"
                    sx={{
                      width: periodo === "ano" ? 112 : 162,
                      "& .MuiOutlinedInput-root": { bgcolor: "white", borderRadius: 2.5, fontWeight: 850 },
                    }}
                  />
                  <IconButton
                    aria-label="Próximo período"
                    onClick={() => setReferencias((prev) => ({ ...prev, [periodo]: shiftReference(periodo, referencia, 1) }))}
                    sx={{ color: "white", bgcolor: "rgba(255,255,255,.09)" }}
                  >
                    <ArrowForwardRoundedIcon />
                  </IconButton>
                  <Tooltip title="Atualizar">
                    <IconButton aria-label="Atualizar resumo" onClick={load} sx={{ color: "white" }}>
                      <RefreshRoundedIcon />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Exportar resumo em CSV">
                    <IconButton aria-label="Exportar resumo" onClick={exportCsv} disabled={!data} sx={{ color: "white", bgcolor: "rgba(255,255,255,.09)" }}>
                      <DownloadRoundedIcon />
                    </IconButton>
                  </Tooltip>
                </Stack>
              </Stack>
            </Stack>

            <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 2.5 }}>
              <Chip
                icon={<BoltRoundedIcon />}
                label={loading && !data ? "Preparando visão executiva" : data?.periodo?.label || "Período selecionado"}
                sx={{
                  bgcolor: "rgba(255,255,255,.1)",
                  color: "white",
                  "& .MuiChip-icon": {
                    color: "#ffb15c",
                    animation: loading && !data ? "movyoHeroLoading 1.15s ease-in-out infinite" : "none",
                  },
                  "@keyframes movyoHeroLoading": {
                    "0%, 100%": { opacity: 0.55, transform: "scale(.9)" },
                    "50%": { opacity: 1, transform: "scale(1.08)" },
                  },
                  "@media (prefers-reduced-motion: reduce)": {
                    "& .MuiChip-icon": { animation: "none" },
                  },
                }}
              />
              {data?.insights?.pico && (
                <Chip
                  label={`Pico: ${data.insights.pico.label} · ${data.insights.pico.pedidos} pedidos`}
                  sx={{ bgcolor: "rgba(255,255,255,.1)", color: "white" }}
                />
              )}
            </Stack>
          </Box>
        </Paper>

        {error && <Alert severity="error" sx={{ mb: 2, borderRadius: 3 }}>{error}</Alert>}
        {loading && !data ? (
          <LoadingResumo />
        ) : (
          <Stack gap={2}>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0,1fr))", xl: "repeat(4, minmax(0,1fr))" }, gap: 1.6 }}>
              <Kpi label="Faturamento" value={money(resumo.faturamento)} delta={comparacao.faturamento} icon={<PaidRoundedIcon />} color="#16a34a" hint="Vendas válidas no período" />
              <Kpi label="Pedidos" value={Number(resumo.pedidos || 0).toLocaleString("pt-BR")} delta={comparacao.pedidos} icon={<ReceiptLongRoundedIcon />} color="#7c3aed" hint="Pedidos confirmados" />
              <Kpi label="Ticket médio" value={money(resumo.ticketMedio)} delta={comparacao.ticketMedio} icon={<ShoppingBagRoundedIcon />} color="#2563eb" hint="Valor médio por pedido" />
              <Kpi label="Cancelamentos" value={Number(resumo.cancelamentos || 0).toLocaleString("pt-BR")} delta={comparacao.cancelamentos} inverseDelta icon={<CancelRoundedIcon />} color="#ef4444" hint={`${Number(resumo.taxaCancelamento || 0).toLocaleString("pt-BR")} % dos pedidos`} />
            </Box>

            <Paper elevation={0} sx={{ p: 1.6, borderRadius: 4, border: "1px solid rgba(15,23,42,.07)", boxShadow: "0 14px 45px rgba(15,23,42,.05)" }}>
              <Stack direction={{ xs: "column", md: "row" }} gap={1.2} alignItems={{ md: "center" }}>
                <Box sx={{ minWidth: { md: 190 } }}>
                  <Typography sx={{ fontWeight: 950, color: "#0f172a" }}>Ritmo operacional</Typography>
                  <Typography sx={{ fontSize: 12, color: "#64748b" }}>Médias dos pedidos com etapas registradas</Typography>
                </Box>
                {[
                  ["Até o aceite", operacao.tempoAceiteMedioMin, <TimerRoundedIcon />, "#7c3aed"],
                  ["Preparo", operacao.tempoPreparoMedioMin, <BoltRoundedIcon />, "#f97316"],
                  ["Entrega", operacao.tempoEntregaMedioMin, <DeliveryDiningRoundedIcon />, "#2563eb"],
                  ["Participação iFood", operacao.participacaoIfood, <ShoppingBagRoundedIcon />, "#ea1d2c", "%"],
                ].map(([label, value, icon, color, suffix]) => (
                  <Box key={label} sx={{ flex: 1, minWidth: 0, p: 1.25, borderRadius: 3, bgcolor: `${color}0b`, border: `1px solid ${color}18` }}>
                    <Stack direction="row" alignItems="center" gap={0.8} sx={{ color }}>
                      {icon}
                      <Typography sx={{ fontSize: 11.5, fontWeight: 850 }}>{label}</Typography>
                    </Stack>
                    <Typography sx={{ mt: 0.35, fontSize: 21, fontWeight: 950, color: "#0f172a" }}>{Number(value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}{suffix || " min"}</Typography>
                  </Box>
                ))}
              </Stack>
            </Paper>

            <ChartCard
              title="Pulso de vendas"
              subtitle="Faturamento e volume de pedidos ao longo do período"
              action={<Chip label={`${compact(resumo.pedidos)} pedidos`} sx={{ fontWeight: 900 }} />}
            >
              <Box sx={{ height: { xs: 300, md: 380 } }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data?.serie || []} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="movyoRevenue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ff3b8a" stopOpacity={0.34} />
                        <stop offset="100%" stopColor="#ff3b8a" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="4 7" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#64748b", fontSize: 11 }} minTickGap={18} />
                    <YAxis yAxisId="money" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} tickFormatter={(value) => compact(value)} />
                    <YAxis yAxisId="orders" orientation="right" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} allowDecimals={false} />
                    <ChartTooltip
                      contentStyle={{ border: 0, borderRadius: 14, boxShadow: "0 18px 48px rgba(15,23,42,.16)" }}
                      formatter={(value, name) => [name === "Faturamento" ? money(value) : value, name]}
                    />
                    <Legend iconType="circle" />
                    <Area yAxisId="money" type="monotone" dataKey="faturamento" name="Faturamento" stroke="#ff3b8a" strokeWidth={3} fill="url(#movyoRevenue)" />
                    <Bar yAxisId="orders" dataKey="pedidos" name="Pedidos" fill="#7c3aed" radius={[7, 7, 0, 0]} maxBarSize={22} />
                  </ComposedChart>
                </ResponsiveContainer>
              </Box>
            </ChartCard>

            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "minmax(0, .9fr) minmax(0, 1.1fr)" }, gap: 2 }}>
              <ChartCard title="Meios de pagamento" subtitle="Participação no faturamento">
                <Box sx={{ height: 285 }}>
                  {(data?.pagamentos || []).length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.pagamentos} dataKey="valor" nameKey="nome" innerRadius={68} outerRadius={100} paddingAngle={3}>
                          {data.pagamentos.map((entry, index) => <Cell key={entry.nome} fill={COLORS[index % COLORS.length]} />)}
                        </Pie>
                        <ChartTooltip formatter={(value) => money(value)} contentStyle={{ border: 0, borderRadius: 14 }} />
                        <Legend iconType="circle" />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <Box sx={{ height: "100%", display: "grid", placeItems: "center", color: "#94a3b8" }}>Sem vendas no período.</Box>
                  )}
                </Box>
                {totalPagamentos > 0 && (
                  <Typography textAlign="center" sx={{ mt: -1, fontWeight: 950, color: "#0f172a" }}>
                    {money(totalPagamentos)}
                  </Typography>
                )}
              </ChartCard>

              <ChartCard title="Produtos que puxam a operação" subtitle="Ranking por quantidade vendida">
                <Stack gap={1.45}>
                  {topProdutosVisiveis.length ? topProdutosVisiveis.map((item, index) => (
                    <Box key={`${item.nome}_${index}`}>
                      <Stack direction="row" justifyContent="space-between" gap={2} sx={{ mb: 0.55 }}>
                        <Stack direction="row" gap={1} minWidth={0}>
                          <Typography sx={{ width: 22, color: index < 3 ? "#ff3b8a" : "#94a3b8", fontWeight: 950 }}>
                            {index + 1}
                          </Typography>
                          <Typography noWrap sx={{ color: "#0f172a", fontWeight: 850 }}>{item.nome}</Typography>
                        </Stack>
                        <Typography sx={{ color: "#475569", whiteSpace: "nowrap", fontWeight: 900 }}>
                          {item.quantidade} un · {money(item.faturamento)}
                        </Typography>
                      </Stack>
                      <LinearProgress
                        variant="determinate"
                        value={Math.min(100, (Number(item.quantidade || 0) / topMax) * 100)}
                        sx={{
                          ml: 4,
                          height: 7,
                          borderRadius: 99,
                          bgcolor: "#f1f5f9",
                          "& .MuiLinearProgress-bar": { borderRadius: 99, background: "linear-gradient(90deg,#ff3b8a,#ff9b2d)" },
                        }}
                      />
                    </Box>
                  )) : (
                    <Box sx={{ minHeight: 250, display: "grid", placeItems: "center", color: "#94a3b8" }}>Sem produtos vendidos no período.</Box>
                  )}
                </Stack>
              </ChartCard>
            </Box>

            <ChartCard title="Canais da operação" subtitle="De onde os pedidos estão chegando">
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, 1fr)", md: "repeat(4, 1fr)" }, gap: 1.2 }}>
                {(data?.origens || []).map((item, index) => (
                  <Box key={item.nome} sx={{ p: 1.7, borderRadius: 3, bgcolor: `${COLORS[index % COLORS.length]}0d`, border: `1px solid ${COLORS[index % COLORS.length]}20` }}>
                    <Typography sx={{ fontSize: 12, color: "#64748b", fontWeight: 800 }}>{item.nome}</Typography>
                    <Typography sx={{ fontSize: 24, color: "#0f172a", fontWeight: 950 }}>{item.pedidos}</Typography>
                    <Typography sx={{ fontSize: 11.5, color: "#64748b", fontWeight: 750 }}>{money(item.faturamento)} · {Number(item.percentual || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</Typography>
                    <LinearProgress variant="determinate" value={Math.min(100, Number(item.percentual || 0))} sx={{ mt: 1, height: 5, borderRadius: 99, bgcolor: "rgba(148,163,184,.18)", "& .MuiLinearProgress-bar": { bgcolor: COLORS[index % COLORS.length], borderRadius: 99 } }} />
                  </Box>
                ))}
              </Box>
            </ChartCard>
          </Stack>
        )}
      </Box>
    </Box>
  );
}
