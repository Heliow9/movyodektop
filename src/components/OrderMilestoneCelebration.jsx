import React, { useEffect, useMemo } from "react";
import { Box, Button, Dialog, Typography } from "@mui/material";

const AUTO_CLOSE_MS = 15_000;
const COLORS = ["#ff3b8a", "#ff9b2d", "#7c3aed", "#22c55e", "#38bdf8", "#fde047"];

export default function OrderMilestoneCelebration({ milestone, open, onClose }) {
  const confetti = useMemo(() => Array.from({ length: 54 }, (_, index) => ({
    id: index,
    color: COLORS[index % COLORS.length],
    left: `${2 + ((index * 37) % 96)}%`,
    delay: `${(index % 12) * 0.08}s`,
    duration: `${2.5 + (index % 7) * 0.18}s`,
    rotate: `${180 + (index % 6) * 90}deg`,
    size: 7 + (index % 4) * 3,
  })), []);

  useEffect(() => {
    if (!open) return undefined;
    const timeout = setTimeout(onClose, AUTO_CLOSE_MS);
    return () => clearTimeout(timeout);
  }, [onClose, open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="movyo-order-milestone-title"
      slotProps={{
        backdrop: {
          sx: {
            background: "rgba(3, 6, 18, 0.86)",
            backdropFilter: "blur(8px)",
          },
        },
        paper: {
          sx: {
            background: "transparent",
            boxShadow: "none",
            overflow: "visible",
          },
        },
      }}
      sx={{ zIndex: 15000 }}
    >
      <Box
        sx={{
          position: "fixed",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
          "@keyframes movyoConfettiFall": {
            "0%": { opacity: 0, transform: "translateY(-12vh) rotate(0deg)" },
            "12%": { opacity: 1 },
            "88%": { opacity: 1 },
            "100%": { opacity: 0, transform: "translateY(112vh) rotate(var(--movyo-rotate))" },
          },
        }}
      >
        {confetti.map((piece) => (
          <Box
            key={piece.id}
            sx={{
              "--movyo-rotate": piece.rotate,
              animation: `movyoConfettiFall ${piece.duration} ${piece.delay} ease-in infinite`,
              bgcolor: piece.color,
              borderRadius: piece.id % 3 === 0 ? "50%" : "3px",
              height: piece.size * 1.7,
              left: piece.left,
              opacity: 0,
              position: "absolute",
              top: 0,
              width: piece.size,
            }}
          />
        ))}
      </Box>

      <Box
        sx={{
          "@keyframes movyoMilestoneEnter": {
            from: { opacity: 0, transform: "translateY(34px) scale(.76)" },
            to: { opacity: 1, transform: "translateY(0) scale(1)" },
          },
          "@keyframes movyoGlow": {
            "0%, 100%": { boxShadow: "0 28px 80px rgba(255,59,138,.42), 0 0 0 1px rgba(255,255,255,.34) inset" },
            "50%": { boxShadow: "0 34px 100px rgba(255,183,3,.55), 0 0 44px rgba(255,255,255,.22) inset" },
          },
          animation: "movyoMilestoneEnter .55s cubic-bezier(.2,.85,.25,1.25), movyoGlow 2s ease-in-out infinite",
          background: "linear-gradient(135deg, #ff1678 0%, #f97316 58%, #ffb703 100%)",
          border: "1px solid rgba(255,255,255,.6)",
          borderRadius: 7,
          color: "#fff",
          overflow: "hidden",
          px: { xs: 3, sm: 6 },
          py: { xs: 4, sm: 5 },
          position: "relative",
          textAlign: "center",
        }}
      >
        <Box
          sx={{
            alignItems: "center",
            bgcolor: "#fff",
            borderRadius: "50%",
            boxShadow: "0 14px 36px rgba(120,53,15,.3)",
            display: "flex",
            fontSize: 54,
            height: 96,
            justifyContent: "center",
            mx: "auto",
            width: 96,
          }}
        >
          🏆
        </Box>

        <Typography id="movyo-order-milestone-title" sx={{ fontSize: 15, fontWeight: 950, letterSpacing: 2, mt: 2.2 }}>
          NOVO MARCO DE PEDIDOS!
        </Typography>
        <Typography sx={{ fontSize: { xs: 70, sm: 92 }, fontWeight: 1000, letterSpacing: -4, lineHeight: 1, mt: 1, textShadow: "0 8px 24px rgba(120,53,15,.28)" }}>
          {Number(milestone || 0).toLocaleString("pt-BR")}
        </Typography>
        <Typography sx={{ fontSize: { xs: 24, sm: 30 }, fontWeight: 950 }}>
          pedidos realizados
        </Typography>
        <Typography sx={{ color: "#fff9ed", fontSize: 17, fontWeight: 700, mt: 2 }}>
          Parabéns, equipe! Vocês estão fazendo acontecer.
        </Typography>

        <Button
          onClick={onClose}
          variant="contained"
          sx={{
            bgcolor: "#fff",
            borderRadius: 999,
            color: "#c2410c",
            fontSize: 15,
            fontWeight: 950,
            mt: 3.2,
            px: 4,
            py: 1.25,
            textTransform: "none",
            "&:hover": { bgcolor: "#fff7ed" },
          }}
        >
          Fechar comemoração
        </Button>

        <Box sx={{ bgcolor: "rgba(255,255,255,.22)", borderRadius: 999, height: 4, mt: 3, overflow: "hidden" }}>
          <Box
            sx={{
              "@keyframes movyoMilestoneCountdown": { from: { width: "100%" }, to: { width: "0%" } },
              animation: "movyoMilestoneCountdown 15s linear forwards",
              bgcolor: "#fff",
              height: "100%",
            }}
          />
        </Box>
        <Typography sx={{ color: "rgba(255,255,255,.82)", fontSize: 12, fontWeight: 700, mt: 1 }}>
          Esta comemoração fecha automaticamente em 15 segundos.
        </Typography>
      </Box>
    </Dialog>
  );
}
