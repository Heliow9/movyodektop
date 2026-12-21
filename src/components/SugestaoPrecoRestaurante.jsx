import { useState } from "react";
import { Box, Button, Chip, Collapse, Stack, TextField, Typography } from "@mui/material";
import { increasedPriceCents, priceCents, priceIncreasePoints } from "../utils/restaurantPrice.mjs";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export default function SugestaoPrecoRestaurante({ precoAtual, categoryPercentage, onApply }) {
  const [open, setOpen] = useState(false);
  const [override, setOverride] = useState(null);
  const percentage = override ?? categoryPercentage ?? "";
  const currentCents = priceCents(precoAtual);
  if (!currentCents) return null;
  const basisPoints = priceIncreasePoints(percentage);
  const suggestedCents = increasedPriceCents(currentCents, basisPoints);

  return <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, px: 1.5, py: 1 }}>
    <Button type="button" size="small" aria-expanded={open} onClick={() => setOpen(!open)}>
      {suggestedCents != null ? `Preço sugerido ${money.format(suggestedCents / 100)}` : "Simular reajuste de preço"}
    </Button>
    <Collapse in={open} unmountOnExit>
      <Stack spacing={1.5} sx={{ px: 1, pt: 1, pb: 1 }}>
        <Typography variant="body2">Preço cadastrado {money.format(currentCents / 100)}</Typography>
        <Typography variant="body2" color="text.secondary">
          Informe o repasse esperado com base no custo ou na cotação do fornecedor. Os percentuais abaixo servem para simulação comercial.
        </Typography>
        <Stack direction="row" spacing={1}>
          {[5, 10, 20].map((value) => <Chip key={value} component="button" type="button" clickable
            label={`+${value}%`} variant={percentage === String(value) ? "filled" : "outlined"}
            onClick={() => setOverride(String(value))} />)}
        </Stack>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "center" }}>
          <TextField size="small" label="Reajuste estimado (%)" value={percentage}
            inputProps={{ inputMode: "decimal", maxLength: 6 }}
            error={Boolean(percentage.trim()) && suggestedCents == null}
            onChange={(event) => setOverride(event.target.value)} />
          <Typography variant="body2" role="status">
            {suggestedCents != null && <strong>Preço sugerido {money.format(suggestedCents / 100)}</strong>}
          </Typography>
          <Button type="button" variant="outlined" size="small"
            disabled={suggestedCents == null || suggestedCents <= currentCents}
            onClick={() => onApply((suggestedCents / 100).toFixed(2))}>
            Usar no formulário
          </Button>
        </Stack>
      </Stack>
    </Collapse>
  </Box>;
}
