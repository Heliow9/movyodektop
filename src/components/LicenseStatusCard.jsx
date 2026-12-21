import React, { useEffect, useState } from "react";
import { Box, Button, Chip, CircularProgress, Paper, Typography } from "@mui/material";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import TimerOutlinedIcon from "@mui/icons-material/TimerOutlined";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import QrCode2RoundedIcon from "@mui/icons-material/QrCode2Rounded";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import { api } from "../services/api";

const PALETTES = {
  success: {
    background: "linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 100%)",
    border: "#bbf7d0",
    iconBackground: "#dcfce7",
    iconColor: "#16a34a",
    titleColor: "#166534",
    chipBackground: "#bbf7d0",
    chipColor: "#166534",
  },
  warning: {
    background: "linear-gradient(135deg, #fffbeb 0%, #fff7ed 100%)",
    border: "#fde68a",
    iconBackground: "#fef3c7",
    iconColor: "#f59e0b",
    titleColor: "#92400e",
    chipBackground: "#fde68a",
    chipColor: "#92400e",
  },
  danger: {
    background: "linear-gradient(135deg, #fff1f2 0%, #fff7ed 100%)",
    border: "#fecdd3",
    iconBackground: "#ffe4e6",
    iconColor: "#ef4444",
    titleColor: "#be123c",
    chipBackground: "#fecdd3",
    chipColor: "#be123c",
  },
  neutral: {
    background: "linear-gradient(135deg, #f8fafc 0%, #ffffff 100%)",
    border: "#e2e8f0",
    iconBackground: "#f1f5f9",
    iconColor: "#64748b",
    titleColor: "#334155",
    chipBackground: "#e2e8f0",
    chipColor: "#334155",
  },
};

function StatusIcon({ tone, sx }) {
  if (tone === "danger") return <WarningAmberRoundedIcon sx={sx} />;
  if (tone === "warning") return <TimerOutlinedIcon sx={sx} />;
  return <VerifiedUserOutlinedIcon sx={sx} />;
}

function formatBRL(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function LicenseStatusCard({ info }) {
  const [billing, setBilling] = useState(info?.billing || null);
  const [pixLoading, setPixLoading] = useState(false);
  const [pixError, setPixError] = useState("");
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);

  useEffect(() => {
    setBilling(info?.billing || null);
    setPixError("");
  }, [info?.billing]);

  const tone = info?.tone || "neutral";
  const palette = PALETTES[tone] || PALETTES.neutral;
  const descontoPct = Number(billing?.descontoPercentual || 0);
  const cobranca = billing?.cobranca || null;
  const mostrarPix = !!billing?.mostrarPix;
  const isPontoCerto = billing?.source === "PONTO_CERTO";
  const pixCode = cobranca?.pixCopyPaste || cobranca?.qrCode || cobranca?.pixCopiaECola || "";
  const qrCodeBase64 = cobranca?.pixQrCode || cobranca?.qrCodeBase64 || "";
  const digitableLine = cobranca?.digitableLine || "";
  const boletoUrl = cobranca?.paymentUrl || cobranca?.pdfUrl || "";
  const isProrata = Boolean(cobranca?.isProrata || billing?.isProrata);
  const prorataDays = Number(cobranca?.prorataDays ?? billing?.prorataDays ?? 0);
  const prorataCycleDays = Number(cobranca?.prorataCycleDays ?? billing?.prorataCycleDays ?? 0);
  const confirmed = paymentConfirmed || !!billing?.pagamentoConfirmado;
  const chipText = confirmed
    ? "Pago"
    : info?.hasDate
    ? info.daysLeft < 0
      ? "Vencida"
      : info.daysLeft === 0
        ? "Vence hoje"
        : `${info.daysLeft} ${info.daysLeft === 1 ? "dia" : "dias"}`
    : "Sem data";
  useEffect(() => {
    const shouldPoll = Boolean(cobranca?.id || cobranca?.paymentId || pixCode || digitableLine || boletoUrl);
    if (!shouldPoll || confirmed) return undefined;
    let cancelled = false;
    let reloadTimer = null;

    const consultarStatus = async () => {
      try {
        const res = await api.get("/api/restaurantes/cobranca/resumo");
        if (cancelled) return;
        const next = res?.data || null;
        if (next) setBilling(next);
        const aprovado =
          !!next?.pagamentoConfirmado ||
          (Number(next?.diasParaVencer) > 3 && !next?.mostrarPix && !next?.cobranca);
        if (aprovado) {
          setPaymentConfirmed(true);
          reloadTimer = setTimeout(() => window.location.reload(), 1500);
        }
      } catch {
        // Mantem o polling silencioso; o usuario ainda pode copiar/pagar normalmente.
      }
    };

    const firstTimer = setTimeout(consultarStatus, 2500);
    const interval = setInterval(consultarStatus, 7000);
    return () => {
      cancelled = true;
      clearTimeout(firstTimer);
      clearInterval(interval);
      if (reloadTimer) clearTimeout(reloadTimer);
    };
  }, [pixCode, digitableLine, boletoUrl, cobranca?.id, cobranca?.paymentId, confirmed]);

  async function gerarPix() {
    if (isPontoCerto) return;
    try {
      setPixLoading(true);
      setPixError("");
      const res = await api.post("/api/restaurantes/cobranca/pix");
      setBilling(res?.data?.resumo || billing);
    } catch (err) {
      setPixError(err?.response?.data?.mensagem || err?.response?.data?.message || err?.message || "Nao foi possivel gerar o Pix agora.");
    } finally {
      setPixLoading(false);
    }
  }

  async function copiarTexto(value) {
    if (!value || typeof navigator === "undefined") return;
    try {
      await navigator.clipboard?.writeText(value);
    } catch {
      // Permissao de clipboard pode falhar em alguns shells do Electron.
    }
  }

  function abrirBoleto() {
    if (!boletoUrl) return;
    if (window.electron?.openExternal) window.electron.openExternal(boletoUrl);
    else window.open?.(boletoUrl, "_blank", "noopener,noreferrer");
  }

  return (
    <Paper
      elevation={0}
      sx={{
        p: { xs: 1.5, md: 1.8 },
        borderRadius: 3,
        border: `1px solid ${palette.border}`,
        background: palette.background,
        boxShadow: "0 12px 34px rgba(15, 23, 42, 0.08)",
      }}
    >
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "auto 1fr", sm: "auto 1fr auto" },
          alignItems: "center",
          gap: 1.35,
        }}
      >
        <Box
          sx={{
            width: 48,
            height: 48,
            borderRadius: 2.5,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            bgcolor: palette.iconBackground,
            flexShrink: 0,
          }}
        >
          <StatusIcon tone={tone} sx={{ color: palette.iconColor, fontSize: 27 }} />
        </Box>

        <Box sx={{ minWidth: 0 }}>
          <Typography
            sx={{
              color: palette.titleColor,
              fontSize: 10.5,
              fontWeight: 950,
              letterSpacing: 1.1,
              lineHeight: 1.1,
            }}
          >
            LICENCA MV Sistemas
          </Typography>
          <Typography sx={{ mt: 0.35, color: palette.titleColor, fontWeight: 950, fontSize: 17, lineHeight: 1.2 }}>
            {confirmed ? "Pagamento aprovado" : info?.title || "Status da licenca"}
          </Typography>
          <Typography sx={{ mt: 0.35, color: "#475569", fontSize: 12.5, lineHeight: 1.35 }}>
            {confirmed
              ? "Mensalidade confirmada. Estamos atualizando a licenca automaticamente."
              : info?.subtitle || "Acompanhe o vencimento da licenca do restaurante."}
          </Typography>

          {billing?.valorPlano > 0 ? (
            <Box sx={{ mt: 1.1, display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              <Typography sx={{ color: "#334155", fontSize: 12.5, fontWeight: 800 }}>
                Plano {billing.planoNome || billing.planoCodigo || "MV Sistemas"}: {formatBRL(billing.valorPlano)}
              </Typography>
              {descontoPct > 0 ? (
                <Chip
                  size="small"
                  label={`Desconto especial ${descontoPct}% - economia de ${formatBRL(billing.descontoValor)}`}
                  sx={{ bgcolor: "#dcfce7", color: "#166534", fontWeight: 950, borderRadius: 999 }}
                />
              ) : null}
              <Typography sx={{ color: "#111827", fontSize: 12.5, fontWeight: 950 }}>
                Total: {formatBRL(billing.valorFinal)}
              </Typography>
              {isProrata && prorataDays > 0 && prorataCycleDays > 0 ? (
                <Chip size="small" label={`1ª cobrança proporcional • ${prorataDays}/${prorataCycleDays} dias`} sx={{ bgcolor: "#e0f2fe", color: "#075985", fontWeight: 950, borderRadius: 999 }} />
              ) : null}
              {mostrarPix && !isPontoCerto ? (
                <Button
                  size="small"
                  variant="contained"
                  disabled={pixLoading}
                  startIcon={pixLoading ? <CircularProgress size={14} color="inherit" /> : <QrCode2RoundedIcon />}
                  onClick={gerarPix}
                  sx={{
                    borderRadius: 999,
                    textTransform: "none",
                    fontWeight: 950,
                    px: 1.6,
                    bgcolor: "#087246",
                    "&:hover": { bgcolor: "#e11d72" },
                  }}
                >
                  {pixCode ? "Pix gerado" : "Gerar Pix"}
                </Button>
              ) : null}
            </Box>
          ) : null}

          {isPontoCerto && cobranca && !confirmed ? (
            <Box sx={{ mt: 1, display: "flex", gap: 0.8, flexWrap: "wrap" }}>
              {boletoUrl ? <Button size="small" variant="contained" onClick={abrirBoleto} sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}>Abrir boleto</Button> : null}
              {digitableLine ? <Button size="small" variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={()=>copiarTexto(digitableLine)} sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}>Copiar linha digitável</Button> : null}
              {pixCode ? <Button size="small" variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={()=>copiarTexto(pixCode)} sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}>Copiar Pix</Button> : null}
            </Box>
          ) : null}

          {pixError ? (
            <Typography sx={{ mt: 0.8, color: "#be123c", fontSize: 12, fontWeight: 800 }}>
              {pixError}
            </Typography>
          ) : null}

          {confirmed ? (
            <Typography sx={{ mt: 0.8, color: "#166534", fontSize: 13, fontWeight: 950 }}>
              Pagamento recebido. A licenca sera renovada nesta tela em instantes.
            </Typography>
          ) : null}

          {pixCode ? (
            <Box sx={{ mt: 1, display: "flex", alignItems: "center", gap: 1.2, flexWrap: "wrap" }}>
              {qrCodeBase64 ? (
                <Box
                  component="img"
                  src={`data:image/png;base64,${qrCodeBase64}`}
                  alt="QR Code Pix da mensalidade"
                  sx={{
                    width: { xs: 154, sm: 178 },
                    height: { xs: 154, sm: 178 },
                    borderRadius: 2,
                    border: "1px solid #e2e8f0",
                    bgcolor: "#fff",
                    p: 1,
                    imageRendering: "pixelated",
                    boxSizing: "border-box",
                  }}
                />
              ) : null}
              <Box sx={{ minWidth: 0, flex: "1 1 260px" }}>
                <Typography sx={{ color: "#475569", fontSize: 11.5, fontWeight: 800 }}>
                  Pix copia e cola da mensalidade
                </Typography>
                <Typography
                  title={pixCode}
                  sx={{ mt: 0.25, color: "#0f172a", fontSize: 11, lineHeight: 1.35, wordBreak: "break-all", maxHeight: 31, overflow: "hidden" }}
                >
                  {pixCode}
                </Typography>
              </Box>
              {!isPontoCerto ? <Button size="small" variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={()=>copiarTexto(pixCode)} sx={{ borderRadius: 999, textTransform: "none", fontWeight: 900 }}>
                Copiar
              </Button> : null}
            </Box>
          ) : null}
        </Box>

        <Chip
          label={chipText}
          sx={{
            gridColumn: { xs: "1 / -1", sm: "auto" },
            justifySelf: { xs: "start", sm: "end" },
            bgcolor: palette.chipBackground,
            color: palette.chipColor,
            fontWeight: 950,
            borderRadius: 999,
            px: 0.5,
          }}
        />
      </Box>
    </Paper>
  );
}
