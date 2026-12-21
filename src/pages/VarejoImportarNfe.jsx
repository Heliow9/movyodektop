import { useState } from "react";
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, TextField } from "@mui/material";
import { api } from "../services/api";
import { readNfeProducts } from "../utils/nfeProducts.mjs";
import { amountOf, errorMessage } from "./VarejoAdmin";

const endpoint = "/api/restaurantes/varejo/produtos/nfe";
const pageSize = 15;
const decimal = (value) => value == null ? "" : value.toFixed(2).replace(".", ",");
const payloadLine = ({ codigo, nome, ncm, codigoBarras, unidadeVenda, produtoId, fiscalEntrada }) =>
  ({ codigo, nome, ncm, codigoBarras, unidadeVenda, produtoId, fiscalEntrada });

export default function VarejoImportarNfe({ products, companyConfig, onImported, onClose }) {
  const [doc, setDoc] = useState(null);
  const [items, setItems] = useState([]);
  const [markup, setMarkup] = useState(companyConfig?.margemPadrao||"");
  const [current, setCurrent] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const selected = items.filter((row) => row.selecionado);
  const visible = items.slice(current * pageSize, (current + 1) * pageSize);

  async function read(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setDoc(null);
    setItems([]);
    setError("");
    setCurrent(0);
    try {
      const note = await readNfeProducts(file);
      const { data: review } = await api.post(`${endpoint}/prever`, {
        chave: note.chave, documento: note.documento, itens: note.itens.map(payloadLine),
      });
      const matching = new Map(review.map((item) => [item.codigo, item]));
      setItems(note.itens.map((item) => {
        const match = matching.get(item.codigo);
        return { ...item, ...match, nome: item.nome, produtoVinculado: match.nome || "", produtoId: match.produtoId || "",
          custo: decimal(item.custoSugerido), preco: !match.produtoId && item.custoSugerido>0 && companyConfig?.margemPadrao!=="" && companyConfig?.margemPadrao!=null ? decimal(Math.round(item.custoSugerido*(100+Number(companyConfig.margemPadrao)))/100) : "", selecionado: !item.conflito && !match.bloqueado };
      }));
      setDoc(note);
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  function change(code, fields) {
    setItems((previous) => previous.map((item) => item.codigo === code ? { ...item, ...fields } : item));
  }

  function calculatePrices() {
    const percent = amountOf(markup, 2);
    if (!Number.isFinite(percent)) return setError("Informe um acréscimo percentual válido.");
    setError("");
    setItems((rows) => rows.map((row) => {
      const cost = amountOf(row.custo, 2);
      return row.selecionado && !row.produtoId && cost > 0 && !row.preco ?
        { ...row, preco: decimal(Math.round(cost * (10000 + percent) / 10000) / 100) } : row;
    }));
  }

  async function confirm(event) {
    event.preventDefault();
    const lines = selected.map((item) => ({
      ...payloadLine(item),
      preco: item.produtoId ? null : amountOf(item.preco, 2) / 100,
      custo: !item.produtoId && item.custo ? amountOf(item.custo, 2) / 100 : null,
    }));
    const invalid = lines.find((line) => !line.produtoId && (!line.unidadeVenda || !(line.preco >= 0.01) ||
      line.preco > 999999.99 || (line.custo != null && !(line.custo >= 0 && line.custo <= 999999.99))));
    if (invalid) {
      setCurrent(Math.floor(items.findIndex((item) => item.codigo === invalid.codigo) / pageSize));
      return setError(`Informe a unidade e o preço de venda de ${invalid.nome}. Confira também o custo, se preenchido.`);
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post(`${endpoint}/importar`, { chave: doc.chave, documento: doc.documento, itens: lines });
      setResult(data);
      onImported();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  return <Dialog open fullWidth maxWidth="lg" onClose={busy ? undefined : onClose}>
    <form onSubmit={confirm}>
      <DialogTitle>Importar produtos da NF-e</DialogTitle>
      <DialogContent dividers className="mv-retail-cash-dialog">
        {error && <Alert severity="error">{error}</Alert>}
        {result ? <Alert severity="success">{result.criados} cadastrado(s) · {result.reaproveitados} já existente(s).</Alert> : <>
          <div className="mv-retail-cash-actions">
            <Button component="label" variant="outlined" disabled={busy}>
              {doc ? "Escolher outro XML" : "Escolher XML da NF-e"}
              <input hidden type="file" accept=".xml,text/xml,application/xml" onChange={read} />
            </Button>
            {doc && <strong>NF-e {doc.numero} · {doc.fornecedor}</strong>}
          </div>
          {doc && <>
            <Alert severity="info">Os dados fiscais da compra ficam vinculados ao fornecedor. Revise a tributação de saída no cadastro. Use Compras para registrar a entrada no estoque.</Alert>
            <div className="mv-retail-cash-actions">
              <TextField size="small" label="Acréscimo sobre o custo (%)" value={markup} onChange={(event) => setMarkup(event.target.value)} />
              <Button onClick={calculatePrices}>Preencher preços em branco</Button>
              <span>{selected.length} de {items.length} selecionados</span>
            </div>
            {visible.map((item) => <section className="mv-retail-card mv-retail-editor" key={item.codigo}>
              <FormControlLabel label={item.nome}
                control={<Checkbox checked={item.selecionado} disabled={Boolean(item.bloqueado || item.conflito)}
                  onChange={(event) => change(item.codigo, { selecionado: event.target.checked })} />} />
              <p>{item.codigo} · Unidade na nota: {item.unidadeXml}{item.ncm ? ` · NCM ${item.ncm}` : ""}{item.fiscalEntrada?.prod?.CEST ? ` · CEST ${item.fiscalEntrada.prod.CEST}` : ""}{item.fiscalEntrada?.imposto?.IBSCBS?.cClassTrib ? ` · IBS/CBS ${item.fiscalEntrada.imposto.IBSCBS.cClassTrib}` : ""}</p>
              {item.conflito || item.bloqueado ? <Alert severity="warning">Este código tem dados conflitantes ou está ligado a um produto indisponível.</Alert> :
                <div className="mv-retail-fields">
                  <TextField select size="small" label="Produto no catálogo" value={item.produtoId} disabled={Boolean(item.motivo)}
                    helperText={item.motivo || "Selecione um existente ou crie um novo."}
                    onChange={(event) => change(item.codigo, { produtoId: event.target.value })}>
                    <MenuItem value="">Criar produto</MenuItem>
                    {item.produtoVinculado && !products.some((row) => row.id === item.produtoId) &&
                      <MenuItem value={item.produtoId}>{item.produtoVinculado}</MenuItem>}
                    {products.map((row) => <MenuItem key={row.id} value={row.id}>{row.nome}</MenuItem>)}
                  </TextField>
                  {!item.produtoId && <>
                    <TextField select size="small" label="Unidade de venda" value={item.unidadeVenda}
                      onChange={(event) => change(item.codigo, { unidadeVenda: event.target.value, custo: "", codigoBarras: "" })}>
                      <MenuItem value="un">Unidade</MenuItem><MenuItem value="kg">Por kg</MenuItem>
                    </TextField>
                    <TextField size="small" label="Código de barras" value={item.codigoBarras}
                      onChange={(event) => change(item.codigo, { codigoBarras: event.target.value.replace(/\D/g, "").slice(0, 32) })} />
                    <TextField size="small" label="Custo por unidade de venda" value={item.custo}
                      onChange={(event) => change(item.codigo, { custo: event.target.value })} />
                    <TextField size="small" label="Preço de venda" value={item.preco}
                      onChange={(event) => change(item.codigo, { preco: event.target.value })} />
                  </>}
                </div>}
            </section>)}
            {items.length > pageSize && <div className="mv-retail-cash-actions">
              <Button onClick={() => setCurrent(current - 1)} disabled={current === 0}>Anterior</Button>
              <span>Página {current + 1} de {Math.ceil(items.length / pageSize)}</span>
              <Button onClick={() => setCurrent(current + 1)} disabled={(current + 1) * pageSize >= items.length}>Próxima</Button>
            </div>}
          </>}
        </>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Fechar</Button>
        {doc && !result && <Button type="submit" variant="contained" disabled={busy || !selected.length}>Importar selecionados</Button>}
      </DialogActions>
    </form>
  </Dialog>;
}
