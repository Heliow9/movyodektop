import { useEffect, useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField } from "@mui/material";

const defaults = { port: "", baud: 9600, format: "grams5", parity: "N81" };
const key = "mv:varejo:balanca";
const formats = {
  grams5: "STX/ETX · 5 dígitos (Toledo, Elgin, Filizola BP)",
  grams4: "STX/ETX · 4 dígitos",
  grams6: "STX/ETX · 6 dígitos",
  "decimal-enq": "STX/ETX · Decimal (Filizola MF / Pluris)",
  "decimal-cr": "STX/CR · Contínuo decimal (Toledo PRT2)",
  ascii: "ASCII contínuo · Linha em kg",
};

export function scaleSettings() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(key) || "null") }; }
  catch { return { ...defaults }; }
}

export async function readScale(settings) {
  if (!window.electron?.lerPesoBalanca) throw new Error("Use o Desktop Windows para conectar à porta da balança.");
  if (!settings.port) throw new Error("Selecione a porta COM em Configurar balança.");
  const data = await window.electron.lerPesoBalanca(settings);
  if (data.error) throw new Error(data.error);
  return (data.grams / 1000).toFixed(3).replace(".", ",");
}

export default function VarejoBalanca({ onClose }) {
  const [settings, setSettings] = useState(scaleSettings);
  const [ports, setPorts] = useState([]);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const available = Boolean(window.electron?.listarPortasBalanca);
  useEffect(() => {
    if (available) window.electron.listarPortasBalanca().then(setPorts)
      .catch(() => setNotice({ error: true, text: "Não foi possível listar as portas deste computador." }));
  }, [available]);
  async function test() {
    setBusy(true);
    setNotice(null);
    try { setNotice({ text: `Leitura: ${await readScale(settings)} kg. Compare com o visor antes de salvar.` }); }
    catch (err) { setNotice({ error: true, text: err.message }); }
    finally { setBusy(false); }
  }
  function save(event) {
    event.preventDefault();
    localStorage.setItem(key, JSON.stringify(settings));
    onClose();
  }
  const change = (field) => ({ value: settings[field], onChange: (e) => {
    setSettings({ ...settings, [field]: e.target.value }); setNotice(null);
  } });
  return <Dialog open fullWidth maxWidth="sm" onClose={busy ? undefined : onClose}>
    <form onSubmit={save}>
      <DialogTitle>Configurar balança deste terminal</DialogTitle>
      <DialogContent dividers className="mv-retail-cash-dialog">
        {!available && <Alert severity="info">A prévia no navegador permite conferir a tela. A leitura da porta COM está no Desktop Windows.</Alert>}
        {available && !ports.length && <Alert severity="info">Nenhuma porta COM encontrada. Conecte a balança e abra novamente esta tela.</Alert>}
        {notice && <Alert severity={notice.error ? "error" : "success"}>{notice.text}</Alert>}
        <TextField select size="small" label="Porta COM" disabled={!available || busy} {...change("port")}>
          <MenuItem value="">Sem balança serial</MenuItem>
          {[...new Set([...ports, settings.port].filter(Boolean))].map((port) => <MenuItem key={port} value={port}>{port}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Protocolo selecionado no equipamento" disabled={!available || busy} {...change("format")}>
          {Object.entries(formats).map(([id, name]) => <MenuItem key={id} value={id}>{name}</MenuItem>)}
        </TextField>
        <div className="mv-retail-fields">
          <TextField select size="small" label="Velocidade (bps)" disabled={!available || busy} {...change("baud")}>
            {[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map((baud) => <MenuItem key={baud} value={baud}>{baud}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Paridade e bits" disabled={!available || busy} {...change("parity")}>
            {["N81", "E71", "O71"].map((format) => <MenuItem key={format} value={format}>{format}</MenuItem>)}
          </TextField>
        </div>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={busy}>Fechar</Button>
        <Button onClick={test} disabled={!available || busy || !settings.port}>Testar leitura</Button>
        <Button type="submit" variant="contained" disabled={!available || busy}>Salvar configuração</Button>
      </DialogActions>
    </form>
  </Dialog>;
}
