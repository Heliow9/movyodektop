import { useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import { increasedPriceCents, priceCents, priceIncreasePoints } from "../utils/restaurantPrice.mjs";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const formatPrice = (cents) => cents == null ? "—" : money.format(cents / 100);

export default function ReajusteCategoriaRestaurante({ categoria, produtos, percentage, onChange, onApply, blocked, offline }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const points = priceIncreasePoints(percentage);
  const rows = open ? produtos.map((produto) => {
    const cents = priceCents(produto.precoBase);
    return { produto, cents, suggested: increasedPriceCents(cents, points) };
  }) : [];
  const changed = rows.filter(({ cents, suggested }) => suggested != null && cents !== suggested).length;
  const invalidPrices = points > 0 && rows.some(({ suggested }) => suggested == null);
  const canApply = changed > 0 && !invalidPrices && !blocked && !offline;

  function discard() {
    setOpen(false);
    setConfirming(false);
    setError("");
    onChange("");
  }

  async function apply(event) {
    event.preventDefault();
    if (busy || !canApply) return;
    setBusy(true);
    try {
      await onApply({ pontosBase: points, produtos: rows.map(({ produto, cents }) => ({ id: produto._id, centavos: cents })) });
      discard();
    } catch (err) {
      setConfirming(false);
      setError(err.response?.data?.erro || "Não foi possível confirmar o reajuste. Confira os preços antes de tentar novamente.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return <Button size="small" sx={{ mb: 1 }} onClick={() => setOpen(true)}>Reajustar preços da categoria</Button>;

  return <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, p: 2, mb: 2 }}>
    <Stack spacing={1.5}>
      <Typography variant="subtitle1" fontWeight={700}>Reajuste de preços</Typography>
      <Typography variant="body2" color="text.secondary">A prévia inclui toda a categoria, inclusive inativos e itens ocultos pelos filtros.</Typography>
      <TextField size="small" label="Aumento da categoria (%)" value={percentage} disabled={busy || confirming}
        sx={{ maxWidth: 250 }} inputProps={{ inputMode: "decimal", maxLength: 6 }}
        error={Boolean(percentage.trim()) && !points} onChange={(event) => {
          setError("");
          onChange(event.target.value);
        }} />
      {error && <Alert severity="error">{error}</Alert>}
      {invalidPrices && <Alert severity="warning">Há preço inválido ou acima do limite após o reajuste.</Alert>}
      {blocked && <Alert severity="info">Salve ou feche a edição individual para aplicar o reajuste à categoria.</Alert>}
      {offline && <Alert severity="info">Conecte-se à API do catálogo para gravar os preços.</Alert>}
      {points > 0 && <TableContainer sx={{ maxHeight: 340 }}>
        <Table size="small" stickyHeader aria-label={`Prévia de preços de ${categoria.nome}`}>
          <TableHead><TableRow>
            <TableCell>Produto</TableCell><TableCell align="right">Preço atual</TableCell><TableCell align="right">Preço sugerido</TableCell>
          </TableRow></TableHead>
          <TableBody>{rows.map(({ produto, cents, suggested }) => <TableRow key={produto._id}>
            <TableCell>{produto.nome}{produto.ativo === false && <Typography component="span" variant="caption" sx={{ ml: 1 }}>Inativo</Typography>}</TableCell>
            <TableCell align="right">{formatPrice(cents)}</TableCell><TableCell align="right">{formatPrice(suggested)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </TableContainer>}
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Button size="small" onClick={discard} disabled={busy}>Descartar prévia</Button>
        <Button size="small" variant="contained" onClick={() => setConfirming(true)} disabled={!canApply || busy}>Revisar e confirmar</Button>
      </Stack>
    </Stack>
    <Dialog open={confirming} onClose={busy ? undefined : () => setConfirming(false)} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={apply}>
        <DialogTitle>Confirmar reajuste?</DialogTitle>
        <DialogContent>
          O aumento de {percentage}% será gravado no preço base de {changed} {changed === 1 ? "produto" : "produtos"} da categoria {categoria.nome}.
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)} disabled={busy}>Voltar à prévia</Button>
          <Button type="submit" variant="contained" disabled={!canApply || busy}>{busy ? "Gravando…" : "Confirmar reajuste"}</Button>
        </DialogActions>
      </Box>
    </Dialog>
  </Box>;
}
