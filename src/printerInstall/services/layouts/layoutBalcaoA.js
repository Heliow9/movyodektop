const iconv = require("iconv-lite");
const moment = require("moment");

const ESC = "\x1B";
const GS = "\x1D";
const LF = "\x0A";
const LEFT = ESC + "a" + "\x00";
const CENTER = ESC + "a" + "\x01";
const NORMAL = ESC + "!" + "\x00";
const DOUBLE = ESC + "!" + "\x30";
const BOLD = ESC + "E" + "\x01";
const BOLD_OFF = ESC + "E" + "\x00";

const value = (input, fallback = "") => String(input ?? "").trim() || fallback;
const first = (...values) => values.map((item) => value(item)).find(Boolean) || "";
const money = (input) => `R$ ${(Number(input) || 0).toFixed(2).replace(".", ",")}`;

function wrap(input, columns) {
  let remaining = value(input);
  const lines = [];
  while (remaining.length > columns) {
    let index = remaining.lastIndexOf(" ", columns);
    if (index <= 0) index = columns;
    lines.push(remaining.slice(0, index));
    remaining = remaining.slice(index).trimStart();
  }
  if (remaining) lines.push(remaining);
  return lines;
}

function cut(mode) {
  if (mode === "none") return "";
  return GS + "V" + (mode === "partial" ? "\x01" : "\x00");
}

module.exports = function gerarTextoBalcaoA(data = {}, settings = {}) {
  const columns = Number(settings.columns) || 48;
  const feedLines = Number.isFinite(Number(settings.feedLines)) ? Number(settings.feedLines) : 3;
  const encoding = String(settings.encoding || "win1252").toLowerCase();
  const order = first(data.numeroPedido, data.codigoPedido, data.numero, data._id?.slice?.(-6)) || "----";
  const store = first(settings.restaurantName, settings.nomeRestaurante, data.nomeRestaurante, data.restauranteNome) || "MV Sistemas";

  let output = CENTER;
  wrap(store, columns).forEach((line) => { output += BOLD + line + BOLD_OFF + LF; });
  output += DOUBLE + BOLD + `RETIRADA #${order}` + LF + NORMAL + BOLD_OFF;
  if (first(data.viaLabel)) output += BOLD + first(data.viaLabel) + BOLD_OFF + LF;
  output += moment().format("DD/MM/YYYY HH:mm") + LF;
  output += "=".repeat(columns) + LF + LEFT;
  output += `Cliente: ${first(data.cliente, data.nomeCliente) || "Balcão"}` + LF;
  output += "-".repeat(columns) + LF;

  (Array.isArray(data.itens) ? data.itens : []).forEach((item) => {
    const name = first(item.nome, item.descricao, item.produto);
    if (!name || name.toLowerCase() === "entrega") return;
    output += BOLD;
    wrap(`${first(item.quantidade, item.qtd, 1)}x ${name}`, columns).forEach((line) => { output += line + LF; });
    output += BOLD_OFF;
    const observation = first(item.observacao, item.obs, item.observacoes);
    if (observation) wrap(`  OBS: ${observation}`, columns).forEach((line) => { output += line + LF; });
    output += "-".repeat(columns) + LF;
  });

  output += `Pagamento: ${first(data.formaPagamentoLabel, data.formaPagamento) || "Não informado"}` + LF;
  output += CENTER + DOUBLE + BOLD + `TOTAL ${money(data.total ?? data.valorTotal)}` + LF;
  output += NORMAL + BOLD_OFF + "AGUARDE SEU NÚMERO" + LF;
  output += LF.repeat(Math.max(0, feedLines)) + cut(settings.cutMode || "full");

  try {
    return encoding === "utf8" || encoding === "utf-8"
      ? Buffer.from(output, "utf8")
      : iconv.encode(output, encoding);
  } catch {
    return iconv.encode(output, "win1252");
  }
};
