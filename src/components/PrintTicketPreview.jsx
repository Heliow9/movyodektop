import React, { useMemo } from "react";
import { Box, Chip, Paper, Stack, Typography } from "@mui/material";

const sampleItems = {
  pizza: [
    "1x PIZZA GRANDE",
    "  1/2 Calabresa",
    "  1/2 Frango c/ Catupiry",
    "  + Borda Catupiry",
    "  OBS: sem cebola",
  ],
  hamburguer: [
    "2x X-BURGER",
    "  + Bacon",
    "  - Cebola",
    "  Ponto: bem passado",
  ],
  refeicao: ["1x PRATO EXECUTIVO", "  Arroz / feijão / fritas", "  OBS: molho separado"],
  marmita: ["1x MARMITA GRANDE", "  Proteína: frango grelhado", "  + Farofa"],
  bebida: ["1x COCA-COLA 2L"],
  sobremesa: ["1x PUDIM"],
};

function linesForPreview({ operation, destination }) {
  const modules = operation.modules || [];
  const isProduction = destination === "cozinha";
  const isFinancial = destination === "financeiro";
  const layout = operation.routes?.[destination]?.layout || (isProduction ? "cozinhaA" : "entregaA");
  const isBalcao = destination === "cliente" && layout === "balcaoA";
  const isExpedicao = destination === "cliente" && layout === "entregaB";
  const title = isFinancial
    ? "*** VIA FINANCEIRO / RESTAURANTE ***"
    : isProduction
      ? "*** PRODUÇÃO ***"
      : isBalcao
        ? "*** RETIRADA 1042 ***"
        : isExpedicao
          ? "*** EXPEDIÇÃO / CONFERÊNCIA ***"
          : "COMPROVANTE DO CLIENTE";
  const lines = [
    "PIZZARIA BELLA NAPOLI",
    title,
    "PEDIDO #1042",
    !isProduction ? "Cliente: João da Silva" : "Origem: Balcão",
    isBalcao ? "Senha de retirada: 1042" : !isProduction ? "Pagamento: PIX — PAGO" : "Retirada: 20:42",
    "--------------------------------",
  ];

  modules.forEach((module) => {
    (sampleItems[module] || []).forEach((line) =>
      lines.push(isExpedicao && /^\d+x/.test(line) ? `[ ] ${line}` : line)
    );
    if (sampleItems[module]) lines.push("--------------------------------");
  });

  if (!isProduction) {
    if (!isBalcao) lines.push("Taxa de entrega          R$ 5,00");
    lines.push("TOTAL                   R$ 91,90");
    if (isBalcao) lines.push("AGUARDE A CHAMADA DA SUA SENHA");
    else lines.push("Rua das Flores, 123 — Centro");
    if (isExpedicao) lines.push("[ ] ITENS  [ ] BEBIDAS  [ ] PAGAMENTO");
  } else {
    lines.push("*** CONFERIR OBSERVAÇÕES ***");
  }
  return lines;
}

export default function PrintTicketPreview({ operation, destination = "cliente" }) {
  const lines = useMemo(
    () => linesForPreview({ operation, destination }),
    [operation, destination]
  );
  const width = operation.paperWidth === "58" ? 286 : 360;

  return (
    <Paper
      className="movyo-print-preview"
      elevation={0}
      sx={{
        p: 2,
        borderRadius: 4,
        bgcolor: "#101827",
        color: "white",
        border: "1px solid rgba(255,255,255,.08)",
        minHeight: 520,
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
        <Box>
          <Typography sx={{ fontWeight: 950 }}>Pré-visualização ao vivo</Typography>
          <Typography sx={{ fontSize: 11.5, color: "rgba(255,255,255,.62)" }}>
            Uma simulação; nenhum papel será impresso.
          </Typography>
        </Box>
        <Chip
          size="small"
          label={`${operation.paperWidth} mm`}
          sx={{ bgcolor: "rgba(255,255,255,.12)", color: "white", fontWeight: 900 }}
        />
      </Stack>

      <Box
        sx={{
          width: "100%",
          maxWidth: width,
          mx: "auto",
          p: operation.paperWidth === "58" ? 1.7 : 2.2,
          bgcolor: "#fffef8",
          color: "#111",
          minHeight: 440,
          boxShadow: "0 24px 60px rgba(0,0,0,.28)",
          fontFamily: '"Courier New", monospace',
          fontSize: operation.paperWidth === "58" ? 11.2 : 12.2,
          lineHeight: 1.45,
          whiteSpace: "pre-wrap",
          transition: "max-width 180ms ease",
        }}
      >
        {lines.map((line, index) => (
          <Box
            key={`${line}_${index}`}
            sx={{
              fontWeight:
                line.includes("***") || line.startsWith("PEDIDO") || line.startsWith("TOTAL")
                  ? 900
                  : 500,
              textAlign: index < 3 ? "center" : "left",
            }}
          >
            {line || "\u00a0"}
          </Box>
        ))}
      </Box>
    </Paper>
  );
}
