import { useState } from "react";
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from "@mui/material";
import DnsOutlinedIcon from "@mui/icons-material/DnsOutlined";

export default function ConfigurarServidorLocal({ segmento, sx }) {
  const [open, setOpen] = useState(false);
  const [business, setBusiness] = useState("restaurante");
  const [state, setState] = useState("idle");
  const [error, setError] = useState("");
  const knownSegment = Boolean(segmento);

  if (!window.movyoInstall?.canEnableLocalServer || typeof window.electron?.configurarServidorLocal !== "function") return null;

  async function configure() {
    setError("");
    setState("installing");
    try {
      const result = await window.electron.configurarServidorLocal(business);
      if (!result?.ok) throw new Error("O Windows não confirmou a instalação.");
      setState("ready");
    } catch (error) {
      setError(error.message?.replace(/^Error invoking remote method '[^']+': Error: /, "") || "Não foi possível configurar o servidor local.");
      setState("idle");
    }
  }

  async function restart() {
    try {
      ["_token", "_refreshToken", "_id", "movyoRestaurantePlano", "movyoPlanoInfo", "movyoStoreSession",
        "movyoLicenseValidationV1", "movyoLicenseValidationV2", "movyoLicenseValidationV3"].forEach((key) => localStorage.removeItem(key));
      sessionStorage.removeItem("movyoAccessBlockMessage");
      const result = await window.electron.reiniciarAposConfigurarServidor();
      if (!result) throw new Error("Feche e abra o MV Sistemas para entrar no modo Servidor.");
    } catch (error) {
      setError(error.message);
    }
  }

  return <>
    <Button sx={sx} variant="outlined" startIcon={<DnsOutlinedIcon />} onClick={() => {
      if (state === "idle") setBusiness(knownSegment && segmento !== "restaurante" ? "varejo" : "restaurante");
      setOpen(true);
    }}>Configurar para local</Button>
    <Dialog open={open} onClose={state === "installing" ? undefined : () => setOpen(false)} fullWidth maxWidth="xs">
      <DialogTitle>Configurar servidor local</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {state === "ready" ? <Alert severity="success">Servidor local configurado. Reinicie o MV Sistemas e entre novamente.</Alert> : <>
            <Typography variant="body2">O Windows vai pedir autorização para instalar a API e o banco de dados neste computador.</Typography>
            <TextField select label="Tipo de operação" value={business} onChange={(event) => setBusiness(event.target.value)}
              disabled={state === "installing" || knownSegment}>
              <MenuItem value="restaurante">Restaurante</MenuItem>
              <MenuItem value="varejo">Varejo</MenuItem>
            </TextField>
            <Typography variant="body2" color="text.secondary">
              {business === "varejo" ? "Depois de reiniciar, entre com a conta Master para ativar a licença. A primeira ativação exige internet."
                : "O histórico da nuvem permanece na conta. A operação offline depende da vinculação e da sincronização da loja com este servidor."}
            </Typography>
          </>}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button disabled={state === "installing"} onClick={() => setOpen(false)}>{state === "ready" ? "Mais tarde" : "Cancelar"}</Button>
        {state === "ready" ? <Button variant="contained" onClick={restart}>Reiniciar MV Sistemas</Button>
          : <Button variant="contained" disabled={state === "installing"} onClick={configure}>
            {state === "installing" ? "Configurando..." : "Instalar servidor local"}
          </Button>}
      </DialogActions>
    </Dialog>
  </>;
}
