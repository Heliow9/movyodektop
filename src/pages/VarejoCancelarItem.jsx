import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from "@mui/material";
import { api } from "../services/api";
import { errorMessage } from "./VarejoAdmin";

export default function VarejoCancelarItem({ item, onClose, onConfirmed }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/api/restaurantes/varejo/itens/cancelar", {
        pin, idLinha: item.idLinha, produtoId: item.product.id, quantidadeBase: item.grams || item.units || 1,
      });
      if (!data.autorizado || data.idLinha !== item.idLinha) throw new Error("O servidor não confirmou esta autorização.");
      onConfirmed(item.idLinha);
    } catch (error) {
      setError(errorMessage(error));
      setPin("");
    } finally {
      setBusy(false);
    }
  }
  return <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="varejo-cancelar-item">
    <form onSubmit={confirm}>
      <DialogTitle id="varejo-cancelar-item">Cancelar item da venda</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2"><strong>{item.product.nome}</strong> · Autorização do Master ou supervisor</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField label="PIN de cancelamento" type="password" autoComplete="off" autoFocus required disabled={busy}
            value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
            slotProps={{ htmlInput: { inputMode: "numeric", maxLength: 8 } }} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Voltar</Button>
        <Button type="submit" color="error" variant="contained" disabled={busy || pin.length < 6}>Cancelar item</Button>
      </DialogActions>
    </form>
  </Dialog>;
}
