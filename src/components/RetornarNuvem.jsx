import { useState } from "react";
import axios from "axios";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from "@mui/material";
import { API_ORIGIN } from "../config";

export default function RetornarNuvem() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);

  async function request() {
    setBusy(true);
    setMessage("");
    try {
      const token = localStorage.getItem("_token") || localStorage.getItem("tokenRestaurante");
      localStorage.removeItem(`movyoReactivation:${localStorage.getItem("_id")}`);
      const { data } = await axios.post(API_ORIGIN + "/api/operacao/vinculo/retornar-nuvem", {}, {
        headers: { Authorization: token.startsWith("Bearer ") ? token : "Bearer " + token }, timeout: 10000,
      });
      setSuccess(data.status === "cloud");
      setMessage(data.status === "cloud"
        ? "A nuvem já possui a autoridade de operação."
        : "Transferência solicitada. Mantenha o servidor local ligado e conectado até concluir a sincronização. Confira o estado novamente.");
    } catch (error) {
      setSuccess(false);
      setMessage(error.response?.data?.mensagem || "Não foi possível solicitar a transferência.");
    } finally { setBusy(false); }
  }
  return <>
    <Button variant="outlined" sx={{ mt: 2 }} onClick={() => setOpen(true)}>Retornar operação para a nuvem</Button>
    <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
      <DialogTitle>Retornar operação para a nuvem</DialogTitle>
      <DialogContent><Stack spacing={2}>
        <Alert severity="info">O servidor local enviará as pendências de pedidos, caixa e estoque antes de devolver a escrita à nuvem. A operação offline ficará desativada após a transferência.</Alert>
        {message && <Alert severity={success ? "success" : "warning"}>{message}</Alert>}
      </Stack></DialogContent>
      <DialogActions><Button onClick={() => setOpen(false)}>Fechar</Button><Button variant="contained" disabled={busy} onClick={request}>{busy ? "Consultando..." : message ? "Conferir estado" : "Solicitar transferência"}</Button></DialogActions>
    </Dialog>
  </>;
}
