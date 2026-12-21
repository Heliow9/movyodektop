import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button } from "@mui/material";
import { changeDesktopStore } from "../services/operationalConnection";

export default function TerminalConnectivity() {
  const [message, setMessage] = useState("");
  const pending = useRef(false);
  const enabled = window.movyoInstall?.role === "terminal" && Boolean(window.electron?.verificarServidorMovyo);
  const check = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    try {
      const result = await window.electron.verificarServidorMovyo();
      if (result.status === "found") await changeDesktopStore(result.origin, true);
      setMessage(result.status === "offline" ? "Servidor da loja indisponível." : "");
    } catch (error) {
      setMessage(error?.message || "Servidor da loja indisponível.");
    } finally {
      pending.current = false;
    }
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    check();
    const timer = setInterval(check, 15000);
    return () => clearInterval(timer);
  }, [check, enabled]);
  if (!enabled || !message) return null;
  return (
    <Box sx={{ position: "fixed", top: 12, right: 16, left: { xs: 16, md: "auto" }, zIndex: (theme) => theme.zIndex.snackbar }}>
      <Alert severity="warning" action={<Button color="inherit" size="small" onClick={check}>Buscar novamente</Button>}>
        {message}
      </Alert>
    </Box>
  );
}
