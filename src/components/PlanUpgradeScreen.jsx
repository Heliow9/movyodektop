import React from "react";
import { Box, Button, Paper, Stack, Typography, Chip } from "@mui/material";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";

import { PLAN_FEATURES, getEffectivePlanCode, normalizePlanCode } from "../utils/planRules";

const PLAN_LABELS = {
  free: "Teste gratis",
  "starter-mobile": "Start Mobile",
  essencial: "Essencial",
  professional: "Profissional",
  premium: "Premium",
  full: "Full",
};

export default function PlanUpgradeScreen({ feature = "desktop", restaurante = {}, onBack }) {
  const item = PLAN_FEATURES[feature] || { label: "Este recurso", minPlan: "essencial" };
  const atual = normalizePlanCode(restaurante?.plano || restaurante?.planoInfo?.codigo || "free");
  const efetivo = getEffectivePlanCode(restaurante || {});
  const necessario = item.minPlan;

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        p: 3,
        background:
          "radial-gradient(circle at top left, rgba(255,59,138,.18), transparent 30rem), radial-gradient(circle at bottom right, rgba(255,155,45,.20), transparent 28rem), #f8fafc",
      }}
    >
      <Paper
        elevation={0}
        sx={{
          width: "min(620px, 100%)",
          borderRadius: 3,
          border: "1px solid rgba(148,163,184,.28)",
          p: { xs: 3, md: 4 },
          boxShadow: "0 24px 70px rgba(15,23,42,.12)",
        }}
      >
        <Stack spacing={2.2} alignItems="flex-start">
          <Box
            sx={{
              width: 58,
              height: 58,
              borderRadius: 2,
              display: "grid",
              placeItems: "center",
              color: "#fff",
              background: "linear-gradient(135deg, #ff3b8a, #ff9b2d)",
            }}
          >
            <LockOutlinedIcon />
          </Box>

          <Box>
            <Typography variant="h4" sx={{ fontWeight: 950, color: "#0f172a", lineHeight: 1.08 }}>
              Recurso fora do plano
            </Typography>
            <Typography sx={{ color: "#64748b", mt: 1 }}>
              {item.label} esta disponivel a partir do plano {PLAN_LABELS[necessario] || necessario}.
            </Typography>
          </Box>

          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Chip label={`Plano atual: ${PLAN_LABELS[atual] || atual}`} />
            <Chip color="warning" label={`Acesso efetivo: ${PLAN_LABELS[efetivo] || efetivo}`} />
            <Chip color="success" icon={<WorkspacePremiumIcon />} label={`Necessario: ${PLAN_LABELS[necessario] || necessario}`} />
          </Stack>

          <Typography sx={{ color: "#475569" }}>
            Para liberar este recurso, ajuste o plano no Movyo SaaS Dashboard ou fale com o suporte Movyo.
          </Typography>

          {onBack && (
            <Button variant="contained" onClick={onBack} sx={{ borderRadius: 2, fontWeight: 900 }}>
              Voltar ao painel
            </Button>
          )}
        </Stack>
      </Paper>
    </Box>
  );
}
