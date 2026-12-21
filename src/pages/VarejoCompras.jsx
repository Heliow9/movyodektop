import { useEffect, useState } from "react";
import { Alert, Button, MenuItem, TextField } from "@mui/material";
import { api } from "../services/api";
import { amountOf, errorMessage } from "./VarejoAdmin";
import VarejoReceberNfe from "./VarejoReceberNfe";

const base = "/api/restaurantes/varejo";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const supplierDraft = { nome: "", documento: "", telefone: "" };
const lineDraft = { produtoId: "", quantidade: "", custo: "", lote: "", validade: "" };
const unitsOf = (product, amount) => amountOf(amount, product?.unidadeVenda === "kg" ? 3 : 0);
const showQty = (product, value) => `${(value / (product.unidadeVenda === "kg" ? 1000 : 1)).toLocaleString("pt-BR")} ${product.unidadeVenda}`;
const lineKey = (line) => [line.produtoId, line.lote.trim().toLowerCase(), line.validade].join("|");

function useInventorySubmit(storeId, area) {
  const key = `mv:varejo:estoque:${storeId}:${area}`;
  const [pending, setPending] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(key) || "null"); }
    catch { return null; }
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  async function run(path, input, onSuccess) {
    if (busy) return;
    const payload = pending || { ...input, idOperacao: crypto.randomUUID() };
    setBusy(true);
    setMessage(null);
    setPending(payload);
    sessionStorage.setItem(key, JSON.stringify(payload));
    try {
      const { data } = await api.post(`${base}/${path}`, payload);
      sessionStorage.removeItem(key);
      setPending(null);
      onSuccess(data);
    } catch (error) {
      if (error.response?.status >= 400 && error.response.status < 500 && error.response.status !== 408) {
        sessionStorage.removeItem(key);
        setPending(null);
      }
      setMessage({ error: true, text: errorMessage(error) });
    } finally { setBusy(false); }
  }
  return { run, busy, pending, message, setMessage };
}

export function RetailBuying({ storeId, products, onStockUpdate,onCatalogImported }) {
  const [suppliers, setSuppliers] = useState([]);
  const [supplierForm, setSupplierForm] = useState(supplierDraft);
  const [supplierError, setSupplierError] = useState("");
  const [supplierBusy, setSupplierBusy] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [reference, setReference] = useState("");
  const [line, setLine] = useState(lineDraft);
  const [lines, setLines] = useState([]);
  const [receivingNfe, setReceivingNfe] = useState(false);
  const purchase = useInventorySubmit(storeId, "recebimento");
  const selected = products.find((product) => product.id === line.produtoId);
  const field = (key) => ({ value: line[key], onChange: (event) => setLine({ ...line, [key]: event.target.value }) });
  useEffect(() => {
    const abort = new AbortController();
    api.get(`${base}/fornecedores`, { signal: abort.signal }).then(({ data }) => setSuppliers(data))
      .catch((error) => { if (!abort.signal.aborted) setSupplierError(errorMessage(error)); });
    return () => abort.abort();
  }, []);
  async function saveSupplier(event) {
    event.preventDefault();
    setSupplierBusy(true);
    setSupplierError("");
    try {
      const { data } = await (supplierForm._id
        ? api.put(`${base}/fornecedores/${supplierForm._id}`, supplierForm)
        : api.post(`${base}/fornecedores`, supplierForm));
      setSuppliers((old) => [...old.filter((row) => row._id !== data._id), data].sort((a, b) => a.nome.localeCompare(b.nome)));
      setSupplierId(data._id);
      setSupplierForm(supplierDraft);
    } catch (error) { setSupplierError(errorMessage(error)); }
    finally { setSupplierBusy(false); }
  }
  function addLine(event) {
    event.preventDefault();
    const quantidadeBase = unitsOf(selected, line.quantidade);
    const custoCentavos = amountOf(line.custo, 2);
    if (!selected || !(quantidadeBase > 0) || !Number.isFinite(custoCentavos)) {
      return purchase.setMessage({ error: true, text: "Confira o produto, a quantidade e o custo." });
    }
    purchase.setMessage(null);
    setLines([...lines.filter((item) => lineKey(item) !== lineKey(line)),
      { ...line, quantidadeBase, custoCentavos }]);
    setLine(lineDraft);
  }
  return <>
    <header className="mv-retail-page-heading"><div><h1>Compras</h1><p>Cadastre fornecedores e confira a mercadoria recebida.</p></div></header>
    <form className="mv-retail-card mv-retail-editor" onSubmit={saveSupplier}>
      <h2>{supplierForm._id ? "Editar fornecedor" : "Novo fornecedor"}</h2>
      {supplierError && <Alert severity="error">{supplierError}</Alert>}
      <div className="mv-retail-fields">
        {Object.entries({ nome: "Nome", documento: "CNPJ ou CPF", telefone: "Telefone" }).map(([key, label]) =>
          <TextField key={key} size="small" label={label} value={supplierForm[key] || ""} required={key === "nome"}
            onChange={(e) => setSupplierForm({ ...supplierForm, [key]: e.target.value })} />)}
      </div>
      <div className="mv-retail-form-actions">
        {supplierForm._id && <Button onClick={() => setSupplierForm(supplierDraft)}>Cancelar edição</Button>}
        <Button type="submit" variant="contained" disabled={supplierBusy}>Salvar fornecedor</Button>
      </div>
      {suppliers.length > 0 && <div className="mv-retail-list">
        {suppliers.map((row) => <div key={row._id}><span><strong>{row.nome}</strong><small>{row.documento || row.telefone}</small></span>
          <Button onClick={() => setSupplierForm(row)}>Editar</Button></div>)}
      </div>}
    </form>
    <section className="mv-retail-card mv-retail-editor">
      <header className="mv-retail-list-heading">
        <h2>Receber mercadorias</h2>
        <Button variant="outlined" onClick={() => setReceivingNfe(true)}>Receber por NF-e</Button>
      </header>
      {purchase.message && <Alert severity={purchase.message.error ? "error" : "success"}>{purchase.message.text}</Alert>}
      <div className="mv-retail-fields">
        <TextField select size="small" label="Fornecedor" value={supplierId} disabled={Boolean(purchase.pending)}
          onChange={(event) => setSupplierId(event.target.value)}>
          {suppliers.map((row) => <MenuItem key={row._id} value={row._id}>{row.nome}</MenuItem>)}
        </TextField>
        <TextField size="small" label="Número da nota ou referência" value={reference} disabled={Boolean(purchase.pending)}
          inputProps={{ maxLength: 100 }} onChange={(event) => setReference(event.target.value)} />
      </div>
      {!purchase.pending && <form className="mv-retail-fields" onSubmit={addLine}>
        <TextField select required size="small" label="Produto" {...field("produtoId")}>
          {products.map((product) => <MenuItem key={product.id} value={product.id}>{product.nome}</MenuItem>)}
        </TextField>
        <TextField size="small" label={`Quantidade (${selected?.unidadeVenda || "un."})`} {...field("quantidade")} required />
        <TextField size="small" label={selected?.unidadeVenda === "kg" ? "Custo por kg" : "Custo unitário"} {...field("custo")} required />
        <TextField size="small" label="Lote" inputProps={{ maxLength: 80 }} {...field("lote")} />
        <TextField type="date" size="small" label="Validade" slotProps={{ inputLabel: { shrink: true } }} {...field("validade")} />
        <Button type="submit">Adicionar ao recebimento</Button>
      </form>}
      {(purchase.pending?.itens || lines).map((item) => {
        const product = products.find(({ id }) => id === item.produtoId);
        return product && <div className="mv-retail-cash-desk" key={lineKey(item)}>
          <span><strong>{product.nome}</strong><small>{item.lote || item.validade ? [item.lote, item.validade].filter(Boolean).join(" · ") : ""}</small></span>
          <span>{showQty(product, item.quantidadeBase)} · {money.format(item.custoCentavos / 100)} / {product.unidadeVenda}</span>
          {!purchase.pending && <Button onClick={() => setLines(lines.filter((row) => lineKey(row) !== lineKey(item)))}>Remover</Button>}
        </div>;
      })}
      <div className="mv-retail-form-actions"><Button variant="contained"
        disabled={purchase.busy || (!purchase.pending && (!supplierId || !reference.trim() || !lines.length))}
        onClick={() => purchase.run("recebimentos", { fornecedorId: supplierId, referencia: reference, itens: lines }, (result) => {
          result.itens.forEach(onStockUpdate);
          setLines([]);
          setReference("");
          purchase.setMessage({ text: result.repetida ? "Essa NF-e já deu entrada no estoque." :
            "Mercadoria recebida. Saldos e custos atualizados." });
        })}>{purchase.pending ? "Confirmar recebimento" : "Registrar recebimento"}</Button></div>
    </section>
    {receivingNfe && <VarejoReceberNfe products={products} onClose={() => setReceivingNfe(false)} onReceived={(result) => {
      result.itens.forEach(onStockUpdate);
      onCatalogImported?.();
      if (result.fornecedor) setSuppliers((previous) => [...previous.filter((row) => row._id !== result.fornecedor._id),
        result.fornecedor].sort((a, b) => a.nome.localeCompare(b.nome)));
    }} />}
  </>;
}

export function RetailInventory({ storeId, products, onStockUpdate }) {
  const [id, setId] = useState("");
  const [op, setOp] = useState("inventario");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [lot, setLot] = useState("");
  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState("");
  const [revision, setRevision] = useState(0);
  const work = useInventorySubmit(storeId, "conferencia");
  const product = products.find((item) => item.id === id);
  useEffect(() => {
    if (!id) return undefined;
    const abort = new AbortController();
    api.get(`${base}/estoque/${id}/movimentos`, { signal: abort.signal }).then(({ data }) => setHistory(data))
      .catch((error) => { if (!abort.signal.aborted) setHistoryError(errorMessage(error)); });
    return () => abort.abort();
  }, [id, revision]);
  return <>
    <header className="mv-retail-page-heading"><div><h1>Inventário e perdas</h1><p>Confira o estoque físico, os lotes e o histórico de custo.</p></div></header>
    <form className="mv-retail-card mv-retail-editor" onSubmit={(event) => {
      event.preventDefault();
      const count = unitsOf(product, amount);
      if (!work.pending && (!product || !Number.isFinite(count) || (op === "perda" && count <= 0))) {
        return work.setMessage({ error: true, text: "Confira o produto e a quantidade." });
      }
      work.run("estoque/conferir", { operacao: op, produtoId: id, quantidadeBase: count,
        saldoEsperadoBase: product?.quantidadeBase, ...(lot && op === "perda" && { loteId: lot }), motivo: note }, (data) => {
        onStockUpdate(data);
        setAmount("");
        setNote("");
        setRevision((previous) => previous + 1);
        work.setMessage({ text: "Conferência registrada." });
      });
    }}>
      <h2>Registrar contagem ou perda</h2>
      {work.message && <Alert severity={work.message.error ? "error" : "success"}>{work.message.text}</Alert>}
      {work.pending ? <Alert severity="warning">Há uma conferência aguardando confirmação no servidor.</Alert> :
        <div className="mv-retail-fields">
          <TextField select size="small" label="Produto" value={id} required onChange={(e) => {
            setId(e.target.value); setHistory(null); setHistoryError(""); setLot(""); setAmount("");
          }}>{products.map((row) => <MenuItem key={row.id} value={row.id}>{row.nome}</MenuItem>)}</TextField>
          <TextField select size="small" label="Operação" value={op} onChange={(e) => setOp(e.target.value)}>
            <MenuItem value="inventario">Contagem física</MenuItem><MenuItem value="perda">Perda ou quebra</MenuItem>
          </TextField>
          <TextField size="small" label={`Quantidade (${product?.unidadeVenda || "un."})`} value={amount} required
            onChange={(e) => setAmount(e.target.value)} />
          {op === "perda" && Boolean(history?.lotes.length) && <TextField select size="small" label="Lote" value={lot}
            onChange={(e) => setLot(e.target.value)}>
            <MenuItem value="">Baixa automática</MenuItem>
            {history.lotes.map((row) => <MenuItem key={row._id} value={row._id}>{row.code || "Lote"} · {row.validade || "Sem validade"}</MenuItem>)}
          </TextField>}
          <TextField label="Motivo" size="small" value={note} required inputProps={{ maxLength: 180 }}
            onChange={(e) => setNote(e.target.value)} />
        </div>}
      <div className="mv-retail-form-actions">
        {product && <span>Saldo atual: {showQty(product, product.quantidadeBase)}</span>}
        <Button type="submit" variant="contained" disabled={work.busy || (!work.pending && !product)}>
          {work.pending ? "Confirmar lançamento" : "Registrar lançamento"}
        </Button>
      </div>
    </form>
    {historyError && <Alert severity="error">{historyError}</Alert>}
    {history && product && <section className="mv-retail-card mv-retail-list">
      <h2>Lotes com saldo</h2>
      {!history.lotes.length && <p>Nenhum lote registrado para este produto.</p>}
      {history.lotes.map((row) => <div key={row._id}><span>{row.code || "Lote"}<small>{row.validade || "Sem validade"}</small></span>
        <strong>{showQty(product, row.saldo)}</strong></div>)}
      <h2>Movimentações recentes</h2>
      {history.movimentos.map((row) => <div key={row._id}>
        <span><strong>{row.tipo === "entrada" ? "Entrada" : "Saída"}</strong><small>{row.observacao || row.origem} · {new Date(row.data).toLocaleString("pt-BR")}</small></span>
        <span>{row.detalhes?.custoUnidadeVenda != null && <small>{money.format(row.detalhes.custoUnidadeVenda)} / {product.unidadeVenda}</small>}</span>
        <strong>{showQty(product, row.quantidadeBase)}</strong></div>)}
    </section>}
  </>;
}
