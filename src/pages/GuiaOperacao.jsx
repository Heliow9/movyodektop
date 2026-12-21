import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Divider,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import RocketLaunchRoundedIcon from "@mui/icons-material/RocketLaunchRounded";
import StorefrontRoundedIcon from "@mui/icons-material/StorefrontRounded";
import Inventory2RoundedIcon from "@mui/icons-material/Inventory2Rounded";
import PointOfSaleRoundedIcon from "@mui/icons-material/PointOfSaleRounded";
import PrintRoundedIcon from "@mui/icons-material/PrintRounded";
import ShoppingCartCheckoutRoundedIcon from "@mui/icons-material/ShoppingCartCheckoutRounded";
import SettingsRoundedIcon from "@mui/icons-material/SettingsRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import ReplayRoundedIcon from "@mui/icons-material/ReplayRounded";
import TipsAndUpdatesRoundedIcon from "@mui/icons-material/TipsAndUpdatesRounded";
import { useNavigate } from "react-router-dom";
import { fetchCaixaAtual, fetchOperadoresCaixa } from "../services/api";
import { readPrintOperationSettings } from "../services/printProfiles";

function initialChecklist(restauranteId) {
  try {
    return JSON.parse(localStorage.getItem(`movyo:onboarding:${restauranteId || "local"}`) || "{}");
  } catch {
    return {};
  }
}

const STEPS = [
  {
    id: "restaurant",
    title: "Complete os dados do restaurante",
    description: "Nome, endereço, horários e mensagens usadas no atendimento.",
    icon: <SettingsRoundedIcon />,
    color: "#7c3aed",
    route: "/configuracoes",
    action: "Abrir configurações",
  },
  {
    id: "products",
    title: "Organize produtos e setores",
    description: "Defina produtos, adicionais e o setor de impressão de cada item.",
    icon: <StorefrontRoundedIcon />,
    color: "#087246",
    route: "/produtos",
    action: "Configurar cardápio",
  },
  {
    id: "stock",
    title: "Cadastre insumos e receitas",
    description: "Use base + sabores + frações para pizzas e receitas normais para os demais produtos.",
    icon: <Inventory2RoundedIcon />,
    color: "#16a34a",
    route: "/estoque",
    action: "Configurar estoque",
  },
  {
    id: "cash",
    title: "Prepare operadores e caixa",
    description: "Cadastre permissões, PIN e faça uma abertura de teste.",
    icon: <PointOfSaleRoundedIcon />,
    color: "#f59e0b",
    route: "/caixa",
    action: "Preparar caixa",
  },
  {
    id: "printing",
    title: "Configure e teste a impressão",
    description: "Escolha cliente, financeiro e cozinha; depois imprima uma via de teste.",
    icon: <PrintRoundedIcon />,
    color: "#2563eb",
    route: "/configuracoes",
    state: { tab: 4 },
    action: "Configurar impressão",
  },
  {
    id: "test_order",
    title: "Faça um pedido completo de teste",
    description: "Crie um pedido de balcão e avance por produção, saída e conclusão.",
    icon: <ShoppingCartCheckoutRoundedIcon />,
    color: "#ef4444",
    route: "/dashboard",
    action: "Testar operação",
  },
];

function StepCard({ step, checked, autoChecked, onToggle, onOpen, index }) {
  const done = checked || autoChecked;
  return (
    <Paper
      elevation={0}
      sx={{
        position: "relative",
        overflow: "hidden",
        p: 2,
        minHeight: 190,
        borderRadius: 4,
        border: done ? "1px solid rgba(22,163,74,.2)" : "1px solid rgba(15,23,42,.075)",
        background: done
          ? "radial-gradient(circle at 100% 0%,rgba(22,163,74,.11),transparent 55%),#fff"
          : `radial-gradient(circle at 100% 0%,${step.color}13,transparent 55%),#fff`,
        transition: "transform .18s ease, box-shadow .18s ease",
        "&:hover": { transform: "translateY(-2px)", boxShadow: "0 18px 45px rgba(15,23,42,.09)" },
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
        <Stack direction="row" alignItems="center" gap={1}>
          <Box sx={{ width: 44, height: 44, borderRadius: 3, display: "grid", placeItems: "center", color: done ? "#15803d" : step.color, bgcolor: done ? "rgba(22,163,74,.1)" : `${step.color}12` }}>
            {done ? <CheckCircleRoundedIcon /> : step.icon}
          </Box>
          <Chip size="small" label={`Passo ${index + 1}`} variant="outlined" />
        </Stack>
        <Checkbox
          checked={done}
          disabled={autoChecked}
          onChange={(event) => onToggle(step.id, event.target.checked)}
          inputProps={{ "aria-label": `Marcar ${step.title} como concluído` }}
        />
      </Stack>
      <Typography sx={{ mt: 1.25, color: "#172033", fontSize: 16, fontWeight: 950 }}>{step.title}</Typography>
      <Typography sx={{ mt: 0.35, minHeight: 38, color: "#64748b", fontSize: 12 }}>{step.description}</Typography>
      <Button
        size="small"
        variant={done ? "text" : "outlined"}
        endIcon={<ArrowForwardRoundedIcon />}
        onClick={onOpen}
        sx={{ mt: 1.35 }}
      >
        {done ? "Revisar configuração" : step.action}
      </Button>
      {autoChecked && <Typography sx={{ mt: 0.6, color: "#15803d", fontSize: 10.5, fontWeight: 850 }}>Detectado automaticamente pelo MV Sistemas</Typography>}
    </Paper>
  );
}

export default function GuiaOperacao() {
  const navigate = useNavigate();
  const restauranteId = String(localStorage.getItem("_id") || "");
  const [checklist, setChecklist] = useState(() => initialChecklist(restauranteId));
  const [auto, setAuto] = useState({});
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    localStorage.setItem(`movyo:onboarding:${restauranteId || "local"}`, JSON.stringify(checklist));
  }, [checklist, restauranteId]);

  useEffect(() => {
    let alive = true;
    const verify = async () => {
      setChecking(true);
      const operation = readPrintOperationSettings();
      const printConfigured = Object.values(operation.routes || {}).some((route) => route.enabled && route.printerName);
      let cashConfigured = false;
      try {
        const [operators, cash] = await Promise.all([
          fetchOperadoresCaixa(restauranteId),
          fetchCaixaAtual(restauranteId),
        ]);
        cashConfigured = Boolean((operators.data?.operadores || []).length || cash.data?.caixa);
      } catch {
        cashConfigured = false;
      }
      if (alive) {
        setAuto({
          restaurant: Boolean(restauranteId),
          printing: printConfigured,
          cash: cashConfigured,
        });
        setChecking(false);
      }
    };
    if (restauranteId) verify();
    else setChecking(false);
    return () => { alive = false; };
  }, [restauranteId]);

  const completed = useMemo(
    () => STEPS.filter((step) => checklist[step.id] || auto[step.id]).length,
    [auto, checklist]
  );
  const percent = Math.round((completed / STEPS.length) * 100);

  const toggle = (id, value) => setChecklist((current) => ({ ...current, [id]: value }));

  return (
    <Box sx={{ minHeight: "100vh", p: { xs: 1.5, md: 3 }, bgcolor: "#f6f8fc" }}>
      <Box sx={{ maxWidth: 1380, mx: "auto" }}>
        <Paper
          className="movyo-dark-hero"
          elevation={0}
          sx={{
            position: "relative",
            overflow: "hidden",
            p: { xs: 2.2, md: 3.2 },
            borderRadius: 5,
            color: "white",
            background: "linear-gradient(125deg,#101827 0%,#242044 52%,#6f1e51 100%) !important",
            boxShadow: "0 26px 70px rgba(15,23,42,.2)",
            "&::after": {
              content: '""',
              position: "absolute",
              width: 340,
              height: 340,
              borderRadius: "50%",
              right: -95,
              top: -190,
              background: "linear-gradient(135deg,rgba(8,114,70,.62),rgba(7,50,89,.56))",
            },
          }}
        >
          <Stack direction={{ xs: "column", lg: "row" }} justifyContent="space-between" gap={2.5} sx={{ position: "relative", zIndex: 1 }}>
            <Box>
              <Chip icon={<RocketLaunchRoundedIcon />} label="Primeiros passos MV Sistemas" sx={{ color: "white", bgcolor: "rgba(255,255,255,.12)", "& .MuiChip-icon": { color: "#6CE6A4" } }} />
              <Typography sx={{ mt: 1.2, fontSize: { xs: 29, md: 38 }, fontWeight: 950, letterSpacing: -1.2 }}>Prepare a operação com confiança</Typography>
              <Typography sx={{ mt: 0.55, maxWidth: 670, color: "rgba(255,255,255,.72)" }}>
                Um roteiro curto para configurar cardápio, estoque, caixa e impressão antes do primeiro pedido real.
              </Typography>
            </Box>
            <Stack direction="row" alignItems="center" gap={2}>
              <Box sx={{ position: "relative", width: 94, height: 94, display: "grid", placeItems: "center" }}>
                <CircularProgress variant="determinate" value={100} size={94} thickness={4} sx={{ position: "absolute", color: "rgba(255,255,255,.13)" }} />
                <CircularProgress variant="determinate" value={percent} size={94} thickness={4} sx={{ position: "absolute", color: percent === 100 ? "#4ade80" : "#6CE6A4" }} />
                <Box textAlign="center">
                  <Typography sx={{ fontSize: 23, lineHeight: 1, fontWeight: 950 }}>{percent}%</Typography>
                  <Typography sx={{ fontSize: 9.5, opacity: 0.7 }}>{completed}/{STEPS.length} passos</Typography>
                </Box>
              </Box>
              {percent === 100 && <Chip icon={<CheckCircleRoundedIcon />} color="success" label="Pronto para operar" />}
            </Stack>
          </Stack>
          <LinearProgress
            variant="determinate"
            value={percent}
            sx={{ position: "relative", zIndex: 1, mt: 2.2, height: 5, borderRadius: 99, bgcolor: "rgba(255,255,255,.12)", "& .MuiLinearProgress-bar": { borderRadius: 99, background: "linear-gradient(90deg,#087246,#6CE6A4)" } }}
          />
        </Paper>

        {checking && <Alert icon={<CircularProgress size={16} />} severity="info" sx={{ mt: 2 }}>Verificando configurações já concluídas...</Alert>}

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2,minmax(0,1fr))", xl: "repeat(3,minmax(0,1fr))" }, gap: 1.6, mt: 2 }}>
          {STEPS.map((step, index) => (
            <StepCard
              key={step.id}
              step={step}
              index={index}
              checked={Boolean(checklist[step.id])}
              autoChecked={Boolean(auto[step.id])}
              onToggle={toggle}
              onOpen={() => navigate(step.route, step.state ? { state: step.state } : undefined)}
            />
          ))}
        </Box>

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "minmax(0,1.2fr) minmax(320px,.8fr)" }, gap: 2, mt: 2 }}>
          <Paper elevation={0} sx={{ p: 2.2, borderRadius: 4 }}>
            <Stack direction="row" gap={1} alignItems="center">
              <TipsAndUpdatesRoundedIcon sx={{ color: "#f59e0b" }} />
              <Typography sx={{ color: "#0f172a", fontSize: 17, fontWeight: 950 }}>Boas práticas para o primeiro dia</Typography>
            </Stack>
            <Divider sx={{ my: 1.4 }} />
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2,minmax(0,1fr))" }, gap: 1 }}>
              {[
                "Faça um pedido de teste e confirme as três vias antes de abrir.",
                "Conte o estoque inicial usando Inventário, não Entrada manual.",
                "Use um PIN diferente para cada operador do caixa.",
                "Confira os setores de impressão de bebidas, cozinha e chapa.",
              ].map((tip, index) => (
                <Stack key={tip} direction="row" gap={0.8} sx={{ p: 1.1, borderRadius: 2.5, bgcolor: "#f8fafc" }}>
                  <Box sx={{ width: 23, height: 23, flex: "0 0 auto", borderRadius: 1.5, display: "grid", placeItems: "center", color: "#7c3aed", bgcolor: "rgba(124,58,237,.09)", fontSize: 11, fontWeight: 950 }}>{index + 1}</Box>
                  <Typography sx={{ color: "#526076", fontSize: 11.7 }}>{tip}</Typography>
                </Stack>
              ))}
            </Box>
          </Paper>

          <Paper elevation={0} sx={{ p: 2.2, borderRadius: 4 }}>
            <Typography sx={{ color: "#0f172a", fontSize: 17, fontWeight: 950 }}>Precisa revisar?</Typography>
            <Typography sx={{ mt: 0.4, color: "#64748b", fontSize: 12 }}>
              A Central de Saúde mostra internet, caixa, serviço de impressão e falhas da fila.
            </Typography>
            <Stack gap={0.8} sx={{ mt: 1.5 }}>
              <Button variant="contained" onClick={() => navigate("/diagnostico")}>Abrir Central de Saúde</Button>
              <Button startIcon={<ReplayRoundedIcon />} color="inherit" onClick={() => {
                setChecklist({});
                localStorage.removeItem(`movyo:onboarding:${restauranteId || "local"}`);
              }}>
                Reiniciar checklist
              </Button>
            </Stack>
          </Paper>
        </Box>
      </Box>
    </Box>
  );
}
