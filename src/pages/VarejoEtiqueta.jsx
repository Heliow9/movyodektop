import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from "@mui/material";
import { barcodeModules, weightBarcode } from "../utils/retailBarcode.mjs";
import { amountOf, errorMessage } from "./VarejoAdmin";
import { printDocument } from "./VarejoPos";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const text = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export default function VarejoEtiqueta({ product, onClose }) {
  const [weight, setWeight] = useState("");
  const [error, setError] = useState("");
  const weighted = product.unidadeVenda === "kg";
  const grams = amountOf(weight, 3);
  const code = weighted ? weightBarcode(product.codigoBalanca, grams) : product.codigoBarras;
  const modules = barcodeModules(code || "");
  const price = weighted ? Math.round(product.preco * 100 * grams / 1000) / 100 : product.preco;
  async function print(event) {
    event.preventDefault();
    const bars = [...modules].map((bit, index) => bit === "1"
      ? `<rect x="${index + 11}" y="0" width="1" height="36"/>` : "").join("");
    try {
      await printDocument(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Etiqueta</title>
        <style>@page{margin:2mm}body{font:12px Arial;max-width:55mm;text-align:center}svg{width:100%;height:auto}p{margin:2px 0}</style>
        <strong>${text(product.nome)}</strong>
        <p>${weighted ? `${(grams / 1000).toLocaleString("pt-BR")} kg · ${money.format(product.preco)}/kg` : ""}</p>
        <p><strong>${money.format(price)}</strong></p><svg viewBox="0 0 117 36" aria-hidden="true">${bars}</svg><p>${code}</p></html>`);
    } catch (err) { setError(errorMessage(err)); }
  }
  return <Dialog open onClose={onClose} fullWidth maxWidth="xs">
    <form onSubmit={print}>
      <DialogTitle>Etiqueta · {product.nome}</DialogTitle>
      <DialogContent dividers className="mv-retail-cash-dialog">
        {error && <Alert severity="error">{error}</Alert>}
        {weighted && <TextField size="small" label="Peso líquido (kg)" value={weight} required autoFocus
          inputProps={{ inputMode: "decimal" }} onChange={(event) => setWeight(event.target.value)} />}
        {weighted && !product.codigoBalanca && <Alert severity="warning">Cadastre o PLU no produto para gerar a etiqueta de peso.</Alert>}
        {!weighted && !modules && <Alert severity="warning">Cadastre um código EAN-13 ou UPC-A válido.</Alert>}
        {modules && <strong>{code} · {money.format(price)}</strong>}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Fechar</Button><Button type="submit" variant="contained" disabled={!modules}>Imprimir etiqueta</Button></DialogActions>
    </form>
  </Dialog>;
}
