import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField } from "@mui/material";
import { api } from "../services/api";
import { readNfeProducts } from "../utils/nfeProducts.mjs";
import { amountOf, errorMessage } from "./VarejoAdmin";

const endpoint = "/api/restaurantes/varejo/recebimentos/nfe";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const quantity = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const pageSize = 15;
const productLine = ({ codigo, nome, ncm, codigoBarras, unidadeVenda, produtoId, fiscalEntrada }) =>
  ({ codigo, nome, ncm, codigoBarras, unidadeVenda, produtoId, fiscalEntrada });

export default function VarejoReceberNfe({ products, onReceived, onClose }) {
  const [note, setNote] = useState(null);
  const [original, setOriginal] = useState(null);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState(null);
  const productById = new Map(products.map((product) => [product.id, product]));

  async function load(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setResult(null);
    setNote(null);
    setOriginal(null);
    setError("");
    setRows([]);
    setPage(0);
    try {
      const xml = await readNfeProducts(file);
      const { data } = await api.post(`${endpoint}/prever`, {
        chave: xml.chave, documento: xml.documento, itens: xml.itens.map(productLine),
      });
      const matches = new Map(data.itens.map((row) => [row.codigo, row]));
      setNote(xml);
      setOriginal(file);
      setRequestId(crypto.randomUUID());
      if (data.repetida) {
        setResult(data);
      } else {
        setRows(xml.itens.map((row) => {
          const match = matches.get(row.codigo);
          return { ...row, produtoId: match?.produtoId || "", novaUnidade:row.unidadeVenda, novoPreco:"", motivo: match?.motivo,
            bloqueado: row.conflito || match?.bloqueado, fatorTexto: "" };
        }));
      }
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  function change(index, fields) {
    setRows((previous) => previous.map((row, position) => position === index ? { ...row, ...fields } : row));
  }

  function entry(row) {
    const creating=row.produtoId==="__novo__";
    const product = creating ? {unidadeVenda:row.novaUnidade} : productById.get(row.produtoId);
    const converted = product && row.unidadeVenda !== product.unidadeVenda;
    const factor = converted ? amountOf(row.fatorTexto, 4) / 10000 : 1;
    const units = row.qtd * factor;
    const base = units * (product?.unidadeVenda === "kg" ? 1000 : 1);
    const preco=creating?amountOf(row.novoPreco,2)/100:null;
    const valid = product && ["kg","un"].includes(product.unidadeVenda) && !row.bloqueado && units > 0 && Math.abs(base - Math.round(base)) <= 0.000001 &&
      Number.isSafeInteger(row.liquidoCentavos) && row.liquidoCentavos >= 0 &&
      (!creating||(Number.isFinite(preco)&&preco>=0.01&&preco<=999999.99));
    return { product, converted, factor, units, valid, creating, preco };
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const index = rows.findIndex((row) => !entry(row).valid);
    if (index !== -1) {
      setPage(Math.floor(index / pageSize));
      return setError(`Confira o vínculo ou a conversão de ${rows[index].nome}.`);
    }
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.append("xml", original);
      body.append("recebimento", JSON.stringify({
        idOperacao: requestId, chave: note.chave, documento: note.documento, fornecedor: note.fornecedor,
        itens: rows.map((row) => ({
          ...productLine(row), ...(entry(row).creating?{produtoId:"",criarProduto:true,unidadeVenda:row.novaUnidade,
            preco:entry(row).preco,custo:Math.round(row.liquidoCentavos/entry(row).units)/100}:{}),
          quantidade: row.qtd, totalCentavos: row.liquidoCentavos, fator: entry(row).factor,
        })),
      }));
      const { data } = await api.post(endpoint, body);
      setResult(data);
      if (!data.repetida) onReceived(data);
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  return <Dialog open fullWidth maxWidth="lg" onClose={busy ? undefined : onClose}>
    <form onSubmit={save}>
      <DialogTitle>Receber estoque por NF-e</DialogTitle>
      <DialogContent dividers className="mv-retail-cash-dialog">
        {error && <Alert severity="error">{error}</Alert>}
        <div className="mv-retail-cash-actions">
          <Button component="label" variant="outlined" disabled={busy}>
            {note ? "Escolher outro XML" : "Escolher XML da NF-e"}
            <input type="file" hidden accept=".xml,application/xml,text/xml" onChange={load} />
          </Button>
          {note && <strong>NF-e {note.numero} · {note.fornecedor}</strong>}
        </div>
        {result && <Alert severity={result.repetida ? "info" : "success"}>
          {result.repetida ? "Essa NF-e já deu entrada no estoque." : `Entrada registrada em ${result.itens.length} produto(s).`}
        </Alert>}
        {note && !result && <>
          <Alert severity="info">Vincule o item a um produto existente ou cadastre um novo na mesma entrada. O custo é calculado pelo valor líquido da mercadoria.</Alert>
          {rows.slice(page * pageSize, (page + 1) * pageSize).map((row, offset) => {
            const { product, converted, units, valid } = entry(row);
            const index = page * pageSize + offset;
            return <section className="mv-retail-card mv-retail-editor" key={row.codigo}>
              <h2>{row.nome}</h2>
              <p>{row.codigo} · {quantity.format(row.qtd)} {row.unidadeXml} · {money.format(row.liquidoCentavos / 100)}</p>
              {row.bloqueado ? <Alert severity="warning">Confira os dados desse código no XML e no catálogo.</Alert> :
                <div className="mv-retail-fields">
                  <TextField select size="small" label="Produto no estoque" value={row.produtoId} disabled={busy || Boolean(row.motivo)}
                    helperText={row.motivo || "Selecione um existente ou cadastre antes de confirmar."}
                    onChange={(event) => change(index, { produtoId: event.target.value, fatorTexto: "" })}>
                    <MenuItem value="">Escolher produto</MenuItem>
                    <MenuItem value="__novo__">Cadastrar novo produto</MenuItem>
                    {products.map((product) => <MenuItem key={product.id} value={product.id}>{product.nome} · {product.unidadeVenda}</MenuItem>)}
                  </TextField>
                  {row.produtoId==="__novo__"&&<>
                    <TextField size="small" label="Unidade de venda" select value={row.novaUnidade} onChange={event=>change(index,{novaUnidade:event.target.value,fatorTexto:""})}><MenuItem value="un">Unidade</MenuItem><MenuItem value="kg">Quilo</MenuItem></TextField>
                    <TextField size="small" label="Preço de venda" value={row.novoPreco} onChange={event=>change(index,{novoPreco:event.target.value})}/>
                  </>}
                  {converted && <TextField size="small" label={`${product.unidadeVenda} por ${row.unidadeXml}`}
                    value={row.fatorTexto} disabled={busy} inputProps={{ inputMode: "decimal" }}
                    onChange={(event) => change(index, { fatorTexto: event.target.value })} />}
                  {valid && <span><strong>{quantity.format(units)} {product.unidadeVenda}</strong>
                    <small>{money.format(row.liquidoCentavos / units / 100)} por {product.unidadeVenda}</small></span>}
                </div>}
            </section>;
          })}
          {rows.length > pageSize && <div className="mv-retail-cash-actions">
            <Button disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</Button>
            <span>Página {page + 1} de {Math.ceil(rows.length / pageSize)}</span>
            <Button disabled={(page + 1) * pageSize >= rows.length} onClick={() => setPage(page + 1)}>Próxima</Button>
          </div>}
        </>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Fechar</Button>
        {note && !result && <Button type="submit" variant="contained" disabled={busy || !rows.length}>Confirmar entrada</Button>}
      </DialogActions>
    </form>
  </Dialog>;
}
