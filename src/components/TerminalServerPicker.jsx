import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from "@mui/material";
import { changeDesktopStore, getDesktopStoreOrigin } from "../services/operationalConnection";

export default function TerminalServerPicker() {
  const [open, setOpen] = useState(false);
  const [servers, setServers] = useState([]);
  const [origin, setOrigin] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  if (window.movyoInstall?.role !== "terminal" || !window.electron?.descobrirServidoresMovyo) return null;

  async function search() {
    setBusy("search");
    setError("");
    setMessage("");
    try {
      const found = await window.electron.descobrirServidoresMovyo();
      setServers(found);
      setMessage(found.length ? "" : "Nenhum servidor MV Sistemas encontrado. Confira a rede ou informe o endereço HTTPS.");
    } catch {
      setError("A busca de servidores falhou. Tente novamente ou informe o endereço HTTPS.");
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setBusy("save");
    setError("");
    try {
      await changeDesktopStore(origin.trim());
      window.location.reload();
    } catch (err) {
      setError(err?.message || "Não foi possível conectar ao servidor.");
      setBusy("");
    }
  }

  return (
    <>
      <Button variant="outlined" fullWidth onClick={() => {
        setOrigin(getDesktopStoreOrigin());
        setOpen(true);
        search();
      }}>
        Localizar servidor da loja
      </Button>
      <Dialog open={open} onClose={() => !busy && setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Servidor da loja</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            {message && <Alert severity="info">{message}</Alert>}
            {servers.length > 0 && (
              <TextField select label="Servidores encontrados" value={servers.some((server) => server.origin === origin) ? origin : ""}
                onChange={(event) => setOrigin(event.target.value)} disabled={Boolean(busy)}>
                {servers.map((server) => <MenuItem key={server.origin} value={server.origin}>{server.name} ({server.origin})</MenuItem>)}
              </TextField>
            )}
            <TextField label="Endereço HTTPS" value={origin} onChange={(event) => setOrigin(event.target.value)}
              disabled={Boolean(busy)} />
            <Button onClick={search} disabled={Boolean(busy)}>{busy === "search" ? "Buscando..." : "Buscar novamente"}</Button>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={Boolean(busy)}>Cancelar</Button>
          <Button variant="contained" onClick={save} disabled={Boolean(busy) || !origin.trim()}>
            {busy === "save" ? "Verificando..." : "Conectar e salvar"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
