import { useState } from "react";
import { Alert, Button, Stack } from "@mui/material";
import BackupRoundedIcon from "@mui/icons-material/BackupRounded";
import RestoreRoundedIcon from "@mui/icons-material/RestoreRounded";

export default function DatabaseMaintenance() {
  const [busy, setBusy] = useState(null);
  const [feedback, setFeedback] = useState(null);
  if (window.movyoInstall?.role !== "server" || !window.electron?.manterBancoMovyo) return null;

  async function maintain(action) {
    setBusy(action);
    setFeedback(null);
    try {
      const result = await window.electron.manterBancoMovyo(action);
      if (result.ok) {
        setFeedback({ severity: "success", message: action === "backup" ? "Backup salvo." : "Banco restaurado." });
      }
    } catch (error) {
      const message = error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
      setFeedback({ severity: "error", message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Stack gap={0.85}>
      <Button fullWidth variant="outlined" startIcon={<BackupRoundedIcon />} disabled={Boolean(busy)} onClick={() => maintain("backup")}>
        {busy === "backup" ? "Gerando backup..." : "Fazer backup do banco"}
      </Button>
      <Button fullWidth variant="outlined" startIcon={<RestoreRoundedIcon />} disabled={Boolean(busy)} onClick={() => maintain("restore")}>
        {busy === "restore" ? "Restaurando banco..." : "Restaurar backup"}
      </Button>
      {feedback && <Alert severity={feedback.severity}>{feedback.message}</Alert>}
    </Stack>
  );
}
