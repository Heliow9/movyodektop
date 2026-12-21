const iconv = require("iconv-lite");

const ESC = "\x1b";
const GS = "\x1d";
const money = (value) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const clean = (value) => String(value ?? "").replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();

function wrap(value, columns) {
  const output = [];
  let rest = clean(value);
  while (rest.length > columns) {
    const space = rest.lastIndexOf(" ", columns);
    const boundary = space > 0 ? space : columns;
    output.push(rest.slice(0, boundary));
    rest = rest.slice(boundary).trimStart();
  }
  if (rest) output.push(rest);
  return output;
}

module.exports = function retailReceipt(data = {}, settings = {}) {
  const columns = settings.columns === 32 ? 32 : 48;
  const cut = settings.cutMode === "none" ? "" : GS + "V" + (settings.cutMode === "partial" ? "\x01" : "\x00");
  const lines = [];
  const line = (value) => lines.push(...wrap(value, columns));
  const rule = "-".repeat(columns);
  line(data.nomeRestaurante || "MV Sistemas");
  line(data.teste ? "TESTE DE IMPRESSÃO DO PDV" : "COMPROVANTE NÃO FISCAL");
  if (data.caixa) line(data.caixa);
  if (data.numero) line("Venda " + data.numero);
  if (data.dataFormatada) line(data.dataFormatada);
  if (data.operador) line("Operador " + data.operador);
  if (data.trocaDe) line("Troca da venda " + data.trocaDe);
  lines.push(rule);
  for (const item of data.itens || []) {
    line([item.quantidade, item.unidadeVenda, item.nome].filter(Boolean).join(" "));
    line(money(item.subtotal));
  }
  lines.push(rule);
  line("Total " + money(data.total));
  if (data.desconto) line("Desconto " + money(data.desconto));
  if (data.devolvido) line("Devolvido " + money(data.devolvido));
  for (const payment of data.pagamentos || []) line(payment.label + " " + money(payment.valor));
  line("Troco " + money(data.troco));
  const text = ESC + "@" + ESC + "t\x10" + lines.join("\n") + "\n\n\n" + cut;
  return iconv.encode(text, "win1252");
};
