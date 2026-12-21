import { useEffect, useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField } from "@mui/material";
import { receiptPluginInfo } from "../services/retailReceiptPrinter";
import { errorMessage } from "./VarejoAdmin";
import { printRetailReceipt } from "./VarejoPos";

export default function VarejoImpressoras({ empresa, caixa, settings, onSave, onClose }) {
  const [draft, setDraft] = useState(settings);
  const [printers, setPrinters] = useState([]);
  const [notice, setNotice] = useState(null);
  const [loading, setLoading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [revision, setRevision] = useState(0);
  const native = Boolean(window.electron?.listarImpressoras);
  const direct = draft.mode !== "system";
  const available = !direct || printers.some((item) => item.name === draft.name);

  useEffect(() => {
    let cancelled = false;
    setPrinters([]);
    if (draft.mode === "system") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setNotice(null);
    const query = draft.mode === "escpos" ? receiptPluginInfo() : native ? window.electron.listarImpressoras() :
      Promise.reject(new Error("Abra o Desktop Windows para listar as impressoras instaladas."));
    query.then((items) => { if (!cancelled) setPrinters(items); })
      .catch((error) => { if (!cancelled) setNotice({ error: true, message: errorMessage(error) }); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [draft.mode, native, revision]);

  async function testPrint() {
    setNotice(null);
    setPrinting(true);
    try {
      await printRetailReceipt(empresa, {
        teste: true, data: new Date(), operador: "Teste do caixa", total: 1, troco: 0,
        itens: [{ nome: "Linha de teste", quantidade: 1, unidadeVenda: "un", subtotal: 1 }],
        pagamentos: [{ forma: "dinheiro", valor: 1 }],
      }, draft, caixa);
      setNotice({ message: "Teste enviado para impressão. Confira a saída na impressora." });
    } catch (error) {
      setNotice({ error: true, message: errorMessage(error) });
    } finally {
      setPrinting(false);
    }
  }

  return <Dialog open fullWidth maxWidth="sm" onClose={printing ? undefined : onClose}>
    <DialogTitle>Configurar impressora {caixa ? "· " + caixa : "do PDV"}</DialogTitle>
    <DialogContent dividers className="mv-retail-cash-dialog">
      <TextField fullWidth size="small" select label="Modo de impressão" value={draft.mode} disabled={printing}
        onChange={(event) => {
          setNotice(null);
          setDraft({ ...draft, mode: event.target.value, name: "" });
        }}>
        <MenuItem value="system">Janela de impressão do sistema</MenuItem>
        <MenuItem value="windows">Driver do Windows</MenuItem>
        <MenuItem value="escpos">Térmica ESC/POS · Serviço MV</MenuItem>
      </TextField>
      {direct && <>
        <TextField fullWidth size="small" select label="Impressora" value={draft.name} disabled={loading || printing || !printers.length}
          onChange={(event) => { setNotice(null); setDraft({ ...draft, name: event.target.value }); }}>
          <MenuItem value="">Selecione a impressora</MenuItem>
          {draft.name && !available && <MenuItem value={draft.name} disabled>{draft.name} (indisponível)</MenuItem>}
          {printers.map((printer) => <MenuItem key={printer.name} value={printer.name}>
            {printer.displayName || printer.name}{printer.isDefault ? " (padrão)" : ""}
          </MenuItem>)}
        </TextField>
        <Button size="small" disabled={loading || printing} onClick={() => setRevision((value) => value + 1)}>
          {loading ? "Consultando impressoras…" : "Atualizar lista"}
        </Button>
      </>}
      {draft.mode !== "system" && !loading && !notice && !printers.length &&
        <Alert severity="info">Nenhuma impressora encontrada neste computador.</Alert>}
      <TextField fullWidth size="small" select label="Largura da bobina" value={draft.width} disabled={printing}
        onChange={(event) => setDraft({ ...draft, width: Number(event.target.value) })}>
        <MenuItem value={58}>58 mm</MenuItem>
        <MenuItem value={80}>80 mm</MenuItem>
      </TextField>
      {draft.mode === "escpos" && <TextField fullWidth size="small" select label="Corte de papel" value={draft.cut} disabled={printing}
        onChange={(event) => setDraft({ ...draft, cut: event.target.value })}>
        <MenuItem value="none">Sem corte automático</MenuItem>
        <MenuItem value="partial">Corte parcial</MenuItem>
        <MenuItem value="full">Corte total</MenuItem>
      </TextField>}
      {notice && <Alert severity={notice.error ? "error" : "success"}>{notice.message}</Alert>}
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose} disabled={printing}>Fechar</Button>
      <Button onClick={testPrint} disabled={printing || loading || !available}>Imprimir teste</Button>
      <Button variant="contained" onClick={() => onSave(draft)} disabled={printing || loading || !available}>Salvar</Button>
    </DialogActions>
  </Dialog>;
}
