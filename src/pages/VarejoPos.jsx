import { useEffect, useState } from "react";
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, TextField } from "@mui/material";
import { api } from "../services/api";
import { amountOf, errorMessage, paymentName } from "./VarejoAdmin";
import { defaultReceiptPrinter, printRawReceipt } from "../services/retailReceiptPrinter";

const base = "/api/restaurantes/varejo";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const html = (value) => String(value ?? "").replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

export async function printRetailReceipt(empresa, sale, settings = defaultReceiptPrinter, caixa) {
  const payments = (sale.pagamentos || [{ forma: sale.pagamento, valor: sale.total }]).map((part) =>
    ({ ...part, label: paymentName[part.forma] || part.forma }));
  const date = new Date(sale.data).toLocaleString("pt-BR");
  if (settings.mode === "escpos") {
    return printRawReceipt({ ...sale, nomeRestaurante: empresa.nome, dataFormatada: date, caixa, pagamentos: payments }, settings);
  }
  const title = sale.teste ? "Teste de impressão do PDV" : "Comprovante não fiscal";
  const width = settings.width === 58 ? 50 : 72;
  const content = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title>
    <style>@page{margin:4mm}body{font:12px monospace;max-width:${width}mm}table{width:100%;overflow-wrap:anywhere}td:last-child,th:last-child{text-align:right;white-space:nowrap}</style>
    <h1>${html(empresa.nome)}</h1><strong>${title}</strong>
    <p>${caixa ? `${html(caixa)}<br>` : ""}${sale.numero ? `Venda ${html(sale.numero)} · ` : ""}${html(date)}<br>Operador: ${html(sale.operador)}</p>
    ${sale.trocaDe ? `<p>Troca da venda ${html(sale.trocaDe)}</p>` : ""}
    <table><thead><tr><th>Item</th><th>Valor</th></tr></thead><tbody>${sale.itens.map((item) =>
      `<tr><td>${html(item.quantidade)} ${html(item.unidadeVenda)} · ${html(item.nome)}</td><td>${html(money.format(item.subtotal))}</td></tr>`).join("")}</tbody></table>
    <p>Total: <strong>${html(money.format(sale.total))}</strong>
    ${sale.desconto ? `<br>Desconto: ${html(money.format(sale.desconto))}` : ""}
    ${sale.devolvido ? `<br>Devolvido: ${html(money.format(sale.devolvido))}` : ""}</p>
    <p>${payments.map((part) => `${html(part.label)}: ${html(money.format(part.valor))}`).join("<br>")}
    <br>Troco: ${html(money.format(sale.troco || 0))}</p></html>`;
  return printDocument(content, settings.mode === "windows" ? settings.name : undefined);
}

export async function printDocument(content, deviceName) {
  if (window.electron?.printContent) {
    const printed = await window.electron.printContent(content, deviceName);
    if (printed?.ok === false || printed?.success === false) throw new Error(printed.error || "Impressão indisponível.");
    return;
  }
  if (deviceName) throw new Error("Use o Desktop para imprimir na impressora selecionada.");
  const popup = window.open("", "_blank", "popup");
  if (!popup) throw new Error("O navegador bloqueou a janela de impressão.");
  popup.opener = null;
  popup.document.write(content);
  popup.document.close();
  popup.focus();
  popup.print();
}

export function SuspendedSales({ items, suspendKey, onSuspended, onResume, onClose }) {
  const [rows, setRows] = useState([]);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(suspendKey) || "null"); }
    catch { return null; }
  });
  useEffect(() => {
    const controller = new AbortController();
    api.get(`${base}/vendas-suspensas`, { signal: controller.signal }).then(({ data }) => setRows(data))
      .catch((err) => { if (!controller.signal.aborted) setError(errorMessage(err)); });
    return () => controller.abort();
  }, []);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const payload = pending || { idOperacao: crypto.randomUUID(), referencia: reference,
      itens: items.map((item) => ({ produtoId: item.product.id, quantidadeBase: item.grams || item.units || 1 })) };
    setPending(payload);
    sessionStorage.setItem(suspendKey, JSON.stringify(payload));
    try {
      await api.post(`${base}/vendas-suspensas`, payload);
      sessionStorage.removeItem(suspendKey);
      onSuspended();
    } catch (err) {
      if (err.response?.status >= 400 && err.response.status < 500 && err.response.status !== 408) {
        sessionStorage.removeItem(suspendKey);
        setPending(null);
      }
      setError(errorMessage(err));
    } finally { setBusy(false); }
  }
  return <Dialog open onClose={busy || pending ? undefined : onClose} fullWidth maxWidth="sm">
    <DialogTitle>Vendas suspensas</DialogTitle>
    <DialogContent dividers className="mv-retail-cash-dialog">
      {error && <Alert severity="error">{error}</Alert>}
      {Boolean(items.length || pending) && <form className="mv-retail-fields" onSubmit={save}>
        <TextField size="small" label="Referência (opcional)" disabled={Boolean(pending)}
          value={pending?.referencia ?? reference} inputProps={{ maxLength: 100 }} onChange={(e) => setReference(e.target.value)} />
        <Button type="submit" variant="contained" disabled={busy}>{pending ? "Confirmar suspensão" : "Suspender venda atual"}</Button>
      </form>}
      {!rows.length && <p>Nenhuma venda suspensa.</p>}
      {rows.map((row) => <div className="mv-retail-cash-desk" key={row._id}>
        <span><strong>{row.referencia || "Venda suspensa"}</strong>
          <small>{row.itens.length} itens · {row.operadorNome} · {new Date(row.createdAt).toLocaleString("pt-BR")}</small></span>
        <Button disabled={Boolean(items.length || pending)} onClick={() => onResume(row)}>Retomar</Button>
      </div>)}
    </DialogContent>
    <DialogActions><Button disabled={busy || Boolean(pending)} onClick={onClose}>Fechar</Button></DialogActions>
  </Dialog>;
}

export function SalesLookup({ empresa, cash, printer, headers, available, canExchange, refundKey, onUpdated, onExchange, onClose }) {
  const [number, setNumber] = useState("");
  const [sales, setSales] = useState(null);
  const [selection, selectSale] = useState(null);
  const [quantities, setQuantities] = useState({});
  const [note, setNote] = useState("");
  const [restock, setRestock] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(refundKey) || "null"); }
    catch { return null; }
  });
  async function search(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setReceipt(null);
    setError("");
    try {
      const { data } = await api.get(`${base}/vendas`, { params: { numero: number } });
      setSales(data);
    } catch (err) { setError(errorMessage(err)); setSales(null); }
    finally { setBusy(false); }
  }
  async function refund(event) {
    event.preventDefault();
    const selected = Object.entries(quantities).filter(([, value]) => value !== "");
    const parsed = selected.map(([key, value]) => ({ linha: Number(key), quantidadeBase: amountOf(value,
      selection?.itens[key].unidadeVenda === "kg" ? 3 : 0), reporEstoque: restock }));
    if (!pending && (!parsed.length || parsed.some((line) => !Number.isSafeInteger(line.quantidadeBase) || line.quantidadeBase <= 0))) {
      return setError("Informe pelo menos uma quantidade válida.");
    }
    const payload = pending || { idOperacao: crypto.randomUUID(), vendaId: selection.id, turnoId: cash.turno.id,
      motivo: note, itens: parsed };
    setBusy(true);
    setError("");
    setPending(payload);
    sessionStorage.setItem(refundKey, JSON.stringify(payload));
    try {
      const { data } = await api.post(`${base}/vendas/devolver`, { ...payload, pin }, { headers });
      setMessage(`Devolução registrada: ${money.format(data.valor)}`);
      setReceipt(data);
      setSales((rows) => rows?.map((sale) => sale.id === payload.vendaId ?
        { ...sale, devolvido: data.devolvido, quantidadesDevolvidas: data.quantidades } : sale));
      sessionStorage.removeItem(refundKey);
      selectSale(null);
      setPending(null);
      setPin("");
      onUpdated();
    } catch (err) {
      if (err.response?.status >= 400 && err.response.status < 500 && err.response.status !== 408) {
        sessionStorage.removeItem(refundKey);
        setPending(null);
      }
      setError(errorMessage(err));
    } finally { setBusy(false); }
  }
  return <Dialog open onClose={busy || pending ? undefined : onClose} fullWidth maxWidth="sm">
    <DialogTitle>Consultar venda</DialogTitle>
    <DialogContent dividers className="mv-retail-cash-dialog">
      {error && <Alert severity="error">{error}</Alert>}
      {message && <Alert severity="success">{message}</Alert>}
      {receipt && canExchange && <Button variant="outlined" onClick={() => onExchange(receipt)}>Iniciar troca vinculada</Button>}
      {pending && !selection && <form className="mv-retail-fields" onSubmit={refund}>
        <Alert severity="warning">Há uma devolução aguardando confirmação no servidor.</Alert>
        <TextField label="PIN (se solicitado)" type="password" size="small" value={pin} onChange={(e) => setPin(e.target.value)} />
        <Button type="submit" disabled={busy}>Confirmar devolução</Button>
      </form>}
      {!selection && !pending && <>
        <form className="mv-retail-fields" onSubmit={search}>
          <TextField autoFocus label="Número da venda" size="small" value={number}
            inputProps={{ maxLength: 8, minLength: 8 }} onChange={(e) => setNumber(e.target.value)} required />
          <Button type="submit" variant="contained" disabled={busy}>Consultar</Button>
        </form>
        {sales?.length === 0 && <p>Nenhuma venda encontrada.</p>}
        {sales?.map((sale) => <div className="mv-retail-cash-desk" key={sale.id}>
          <span><strong>{sale.numero} · {money.format(sale.total)}</strong>
            <small>{paymentName[sale.pagamento]} · {sale.operador} · {new Date(sale.data).toLocaleString("pt-BR")}</small>
            {sale.devolvido > 0 && <small>Devolvido {money.format(sale.devolvido)}</small>}</span>
          <div className="mv-retail-cash-actions">
            <Button onClick={() => printRetailReceipt(empresa, sale, printer).catch((err) => setError(errorMessage(err)))}>Imprimir</Button>
            <Button disabled={!available || sale.pagamento !== "dinheiro" || sale.devolvido >= sale.total}
              onClick={() => { selectSale(sale); setQuantities({}); setNote(""); setPin(""); setRestock(false); setError(""); }}>Devolver</Button>
          </div>
          {sale.pagamento !== "dinheiro" && <small>Devolução depende do estorno no meio de pagamento original.</small>}
        </div>)}
      </>}
      {selection && <form className="mv-retail-cash-dialog" onSubmit={refund}>
        <Button onClick={() => setQuantities(Object.fromEntries(selection.itens.map((item, index) => {
          const quantity = item.quantidadeBase - Number(selection.quantidadesDevolvidas[index] || 0);
          return [index, quantity > 0 ? String(quantity / (item.unidadeVenda === "kg" ? 1000 : 1)) : ""];
        })))} disabled={Boolean(pending)}>Preencher devolução integral</Button>
        {selection.itens.map((item, index) => {
          const availableBase = item.quantidadeBase - Number(selection.quantidadesDevolvidas[index] || 0);
          const unit = item.unidadeVenda === "kg" ? 1000 : 1;
          return availableBase > 0 && <TextField key={index} size="small" label={`${item.nome} (${item.unidadeVenda})`}
            helperText={`Disponível: ${(availableBase / unit).toLocaleString("pt-BR")}`}
            inputProps={{ inputMode: unit === 1 ? "numeric" : "decimal" }}
            value={quantities[index] || ""} disabled={Boolean(pending)} onChange={(e) => setQuantities({ ...quantities, [index]: e.target.value })} />;
        })}
        <TextField size="small" label="Motivo da devolução" required value={note}
          inputProps={{ maxLength: 180 }} disabled={Boolean(pending)} onChange={(e) => setNote(e.target.value)} />
        <FormControlLabel label="Devolver os itens ao estoque disponível" control={<Checkbox checked={restock}
          disabled={Boolean(pending)} onChange={(e) => setRestock(e.target.checked)} />} />
        <TextField size="small" type="password" label="PIN do Master ou supervisor" value={pin}
          inputProps={{ inputMode: "numeric", maxLength: 8 }} required={!pending} onChange={(e) => setPin(e.target.value)} />
        <div className="mv-retail-cash-actions">
          <Button onClick={() => selectSale(null)} disabled={Boolean(pending)}>Voltar</Button>
          <Button variant="contained" type="submit" disabled={busy}>{pending ? "Confirmar devolução" : "Registrar devolução em dinheiro"}</Button>
        </div>
      </form>}
    </DialogContent>
    <DialogActions><Button onClick={onClose} disabled={busy || Boolean(pending)}>Fechar</Button></DialogActions>
  </Dialog>;
}
