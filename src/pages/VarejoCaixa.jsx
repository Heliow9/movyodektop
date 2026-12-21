import { useEffect, useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField } from "@mui/material";
import { api } from "../services/api";
import { amountOf, errorMessage } from "./VarejoAdmin";

export const cashEndpoint = "/api/restaurantes/varejo/caixa";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const titles = { abrir: "Abrir caixa", sangria: "Sangria", suprimento: "Suprimento", fechar: "Fechar caixa" };

export function retailDeviceId() {
  if (window.movyoInstall?.terminalId) return window.movyoInstall.terminalId;
  const key = "mv:varejo:terminal";
  const saved = localStorage.getItem(key);
  if (saved) return saved;
  const created = crypto.randomUUID();
  localStorage.setItem(key, created);
  return created;
}

export function CashClock({ cash }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const at = new Date(now + (cash?.offset || 0));
  return <time dateTime={at.toISOString()}>
    {at.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium", timeZone: cash?.fuso })}
  </time>;
}

export function CashActions({ cash, master, onRegister, onAction, canClose }) {
  if (!cash) return null;
  if (!cash.terminal) return <Alert severity="info" action={master &&
    <Button onClick={onRegister}>{cash.turnoAnteriorAberto ? "Transferir e vincular" : "Vincular como caixa"}</Button>}>
    {cash.turnoAnteriorAberto ? "Há um turno antigo aberto. Vincule este computador ao Caixa 1 para transferir o turno e manter os lançamentos." :
      "Terminal sem caixa. O Master pode vincular este computador no primeiro acesso."}
  </Alert>;
  return <div className="mv-retail-cash-actions">
    {!cash.aberto ? <Button variant="contained" onClick={() => onAction("abrir")}>Abrir caixa</Button> : <>
      {cash.mesmoOperador && <Button variant="outlined" onClick={() => onAction("movimento")}>Movimentar caixa</Button>}
      {(cash.mesmoOperador || master) && <Button variant="outlined" disabled={!canClose}
        onClick={() => onAction("fechar")}>Fechar caixa</Button>}
    </>}
  </div>;
}

export function CashDialog({ action, cash, headers, storageKey, onClose, onChange }) {
  const [request, setRequest] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) || "null"); }
    catch { return null; }
  });
  const [type, setType] = useState("sangria");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const mode = request?.action || action;
  const displayedType = request?.payload.tipo || type;
  const isMovement = mode === "movimento";
  const title = isMovement ? "Movimentar caixa" : titles[mode];
  const limit = cash?.limiteSangriaCentavos;
  const needsPin = isMovement && displayedType === "sangria" && limit != null &&
    (request?.payload.valorCentavos ?? amountOf(value, 2)) > limit;

  async function submit(event) {
    event.preventDefault();
    const amount = amountOf(value, 2);
    if (busy || result) return;
    if (!request && (!Number.isFinite(amount) || amount < (isMovement ? 1 : 0))) {
      setError("Informe um valor válido em reais.");
      return;
    }
    const pending = request || { action: mode, payload: {
      idOperacao: crypto.randomUUID(), turnoId: cash.turno?.id, valorCentavos: amount,
      ...(isMovement && { tipo: displayedType }), motivo: note.trim(),
    } };
    setBusy(true);
    setError("");
    setRequest(pending);
    sessionStorage.setItem(storageKey, JSON.stringify(pending));
    try {
      const { data } = await api.post(`${cashEndpoint}/${pending.action}`, { ...pending.payload, ...(pin && { pin }) }, { headers });
      setResult(data);
      setRequest(null);
      sessionStorage.removeItem(storageKey);
      onChange();
    } catch (err) {
      if (err.response?.status >= 400 && err.response.status < 500 && err.response.status !== 408) {
        setRequest(null);
        sessionStorage.removeItem(storageKey);
      }
      setError(errorMessage(err));
      onChange();
    } finally { setBusy(false); }
  }

  return <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
    <form onSubmit={submit}>
      <DialogTitle>{title}{cash?.terminal && ` · ${cash.terminal.nome}`}</DialogTitle>
      <DialogContent dividers className="mv-retail-cash-dialog">
        {error && <Alert severity="error">{error}</Alert>}
        {request && !busy && <Alert severity="warning">Confirme o lançamento pendente para verificar se o servidor o recebeu.</Alert>}
        {result ? <>
          <Alert severity="success">{mode === "fechar" ? "Caixa fechado." : mode === "abrir" ? "Caixa aberto." : "Movimentação registrada."}</Alert>
          {mode === "fechar" && <dl className="mv-retail-cash-summary">
            {Object.entries({ "Fundo de troco": result.fundo, "Vendas em dinheiro": result.dinheiro,
              Pix: result.pix, Débito: result.debito, Crédito: result.credito, Sangrias: result.sangrias,
              Suprimentos: result.suprimentos, "Dinheiro esperado": result.esperado, "Dinheiro contado": result.contado,
              Diferença: result.diferenca }).map(([label, amount]) => <div key={label}>
              <dt>{label}</dt><dd>{money.format(amount)}</dd>
            </div>)}
          </dl>}
        </> : <>
          {isMovement && <div className="mv-retail-cash-actions" aria-label="Tipo de movimentação">
            {["sangria", "suprimento"].map((kind) => <Button key={kind} type="button" disabled={Boolean(request)}
              variant={displayedType === kind ? "contained" : "outlined"}
              aria-pressed={displayedType === kind} onClick={() => setType(kind)}>{titles[kind]}</Button>)}
          </div>}
          <TextField autoFocus size="small" label={mode === "abrir" ? "Fundo de troco" :
            mode === "fechar" ? "Dinheiro contado" : "Valor em dinheiro"} required
            disabled={Boolean(request)} value={request ? (request.payload.valorCentavos / 100).toFixed(2).replace(".", ",") : value}
            inputProps={{ inputMode: "decimal" }} onChange={(e) => setValue(e.target.value)} />
          <TextField size="small" label={isMovement ? "Motivo" : "Observação"} required={isMovement}
            inputProps={{ maxLength: 180 }} disabled={Boolean(request)} value={request?.payload.motivo ?? note}
            onChange={(e) => setNote(e.target.value)} />
          {(needsPin || (isMovement && Boolean(request))) && <TextField size="small" type="password"
            label="PIN do Master ou supervisor" value={pin} required={needsPin && !request}
            inputProps={{ maxLength: 8, inputMode: "numeric" }} onChange={(e) => setPin(e.target.value)} />}
        </>}
      </DialogContent>
      <DialogActions>
        <Button type="button" onClick={onClose} disabled={busy}>{result ? "Concluir" : "Voltar"}</Button>
        {!result && <Button type="submit" variant="contained" disabled={busy}
          color={isMovement && displayedType === "sangria" ? "warning" : "primary"}>
          {request ? "Confirmar lançamento pendente" : isMovement ? `Registrar ${displayedType}` : title}
        </Button>}
      </DialogActions>
    </form>
  </Dialog>;
}

export function CashOverview({ cash, master, header, actions, revision, terminalId, onChange }) {
  const [desks, setDesks] = useState([]);
  const [error, setError] = useState("");
  const [movements, setMovements] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [settingsMessage, setSettingsMessage] = useState(null);
  const [settingBusy, setSettingBusy] = useState(false);
  const deskId = cash?.terminal?.id;
  useEffect(() => {
    if (!master) return undefined;
    const controller = new AbortController();
    const load = () => api.get(`${cashEndpoint}s`, { signal: controller.signal })
      .then(({ data }) => { setDesks(data); setError(""); })
      .catch((err) => { if (!controller.signal.aborted) setError(errorMessage(err)); });
    load();
    const timer = setInterval(load, 15000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [master, revision]);
  useEffect(() => {
    if (!deskId) return undefined;
    const controller = new AbortController();
    const load = () => api.get(`${cashEndpoint}/movimentos`, {
      signal: controller.signal, headers: { "X-MV-Terminal": terminalId },
    }).then(({ data }) => { setMovements(data); setHistoryError(""); })
      .catch((err) => { if (!controller.signal.aborted) setHistoryError(errorMessage(err)); });
    load();
    const timer = setInterval(load, 15000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [deskId, revision, terminalId]);
  async function saveSettings(event, path) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSettingsMessage(null);
    setSettingBusy(true);
    try {
      if (path === "politica") {
        const value = String(values.get("limite")).trim();
        const limit = value ? amountOf(value, 2) : null;
        if (value && !Number.isSafeInteger(limit)) throw new Error("Informe um limite válido em reais.");
        await api.patch(`${cashEndpoint}/politica`, { limiteSangriaCentavos: limit });
      } else {
        await api.post(`${cashEndpoint}/substituir`, { caixaId: values.get("caixaId") },
          { headers: { "X-MV-Terminal": terminalId } });
      }
      setSettingsMessage({ text: path === "politica" ? "Limite atualizado." : "Computador substituído." });
      onChange();
    } catch (err) { setSettingsMessage({ error: true, text: errorMessage(err) }); }
    finally { setSettingBusy(false); }
  }
  return <>
    <header className="mv-retail-page-heading"><div><h1>Caixa</h1><p>Abertura, movimentações e fechamento do turno.</p></div></header>
    <section className="mv-retail-card mv-retail-cash-current">
      <header className="mv-retail-list-heading"><h2>{cash?.terminal?.nome || "Este terminal"}</h2>{header}</header>
      {cash?.turno && <p>Turno de <strong>{cash.turno.operador}</strong> · Abertura às {new Date(cash.turno.abertura).toLocaleTimeString("pt-BR", {
        timeZone: cash.fuso, hour: "2-digit", minute: "2-digit",
      })}</p>}
      {actions}
    </section>
    {deskId && <section className="mv-retail-card mv-retail-cash-overview">
      <header className="mv-retail-list-heading"><h2>Movimentações recentes</h2></header>
      {historyError && <Alert severity="error">{historyError}</Alert>}
      {!historyError && !movements.length && <p>Nenhuma sangria ou suprimento registrado.</p>}
      {movements.map((item) => <div className="mv-retail-cash-desk" key={item.id}>
        <span><strong>{titles[item.tipo]}</strong><small>{item.motivo}</small></span>
        <span>{item.operador}<small>{new Date(item.data).toLocaleString("pt-BR", { timeZone: cash.fuso })}</small></span>
        <strong>{money.format(item.valor)}</strong>
      </div>)}
    </section>}
    {master && <section className="mv-retail-card mv-retail-cash-overview">
      <header className="mv-retail-list-heading"><h2>Caixas da loja</h2><span>{desks.length} vinculados</span></header>
      {error && <Alert severity="error">{error}</Alert>}
      {!error && !desks.length && <p>Nenhum caixa vinculado.</p>}
      {desks.map((desk) => <div className="mv-retail-cash-desk" key={desk.id}>
        <strong>{desk.nome}{desk.id === cash?.terminal?.id ? " · Este terminal" : ""}</strong>
        <span>{desk.aberto ? `Aberto · ${desk.operador}` : "Fechado"}</span>
      </div>)}
      {settingsMessage && <Alert severity={settingsMessage.error ? "error" : "success"}>{settingsMessage.text}</Alert>}
      {!deskId && desks.some((desk) => !desk.aberto) && <form className="mv-retail-fields" onSubmit={(event) => saveSettings(event, "substituir")}>
        <TextField select name="caixaId" required defaultValue="" size="small" label="Caixa do computador anterior">
          {desks.filter((desk) => !desk.aberto).map((desk) => <MenuItem value={desk.id} key={desk.id}>{desk.nome}</MenuItem>)}
        </TextField>
        <Button type="submit" disabled={settingBusy}>Vincular como substituto</Button>
      </form>}
      {cash && <form className="mv-retail-fields" onSubmit={(event) => saveSettings(event, "politica")}
        key={cash.limiteSangriaCentavos ?? "sem-limite"}>
        <TextField name="limite" size="small" label="Limite sem PIN para sangria (R$)"
          helperText="Deixe vazio para desativar a exigência de PIN."
          defaultValue={cash.limiteSangriaCentavos == null ? "" : (cash.limiteSangriaCentavos / 100).toFixed(2).replace(".", ",")} />
        <Button type="submit" disabled={settingBusy}>Salvar limite</Button>
      </form>}
    </section>}
  </>;
}
