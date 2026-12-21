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

const text = (value, fallback = "") => String(value ?? "").trim() || fallback;
const first = (...values) => values.map((value) => text(value)).find(Boolean) || "";
const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const money = (value) => `R$ ${number(value).toFixed(2).replace(".", ",")}`;

function wrap(value, columns) {
  const output = [];
  let remaining = text(value);
  while (remaining.length > columns) {
    let position = remaining.lastIndexOf(" ", columns);
    if (position <= 0) position = columns;
    output.push(remaining.slice(0, position));
    remaining = remaining.slice(position).trimStart();
  }
  if (remaining) output.push(remaining);
  return output;
}

function cut(mode) {
  if (mode === "none") return "";
  return GS + "V" + (mode === "partial" ? "\x01" : "\x00");
}

function optionNames(value) {
  const list = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? Object.values(value).flat()
      : [];
  return list.map((item) => typeof item === "string" ? item : first(item?.nome, item?.label, item?.descricao)).filter(Boolean);
}

function itemDetails(item) {
  const details = [];
  const flavors = optionNames(item.saboresSelecionados || item.sabores);
  if (flavors.length) details.push(`Sabores: ${flavors.join(" / ")}`);
  [
    item.bordaSelecionada,
    item.adicionaisSelecionados || item.adicionais,
    item.complementosSelecionados || item.complementos,
    item.extras,
  ].forEach((value) => optionNames(value).forEach((name) => details.push(`+ ${name}`)));
  const observation = first(item.observacao, item.obs, item.observacoes);
  if (observation) details.push(`OBS: ${observation}`);
  return details;
}

module.exports = function gerarTextoEntregaB(data = {}, settings = {}) {
  const columns = Number(settings.columns) || 48;
  const feedLines = Number.isFinite(Number(settings.feedLines)) ? Number(settings.feedLines) : 3;
  const encoding = String(settings.encoding || "win1252").toLowerCase();
  const orderNumber = first(data.numeroPedido, data.codigoPedido, data.numero, data._id?.slice?.(-6)) || "----";
  const storeName = first(settings.restaurantName, settings.nomeRestaurante, data.nomeRestaurante, data.restauranteNome) || "MV Sistemas";
  const address = [
    first(data.enderecoRua, data.enderecoCliente, data.endereco),
    first(data.enderecoNumero, data.residenciaNumero),
    first(data.bairro, data.residenciaBairro),
  ].filter(Boolean).join(", ");

  let output = CENTER + DOUBLE + BOLD + "EXPEDIÇÃO" + LF;
  output += NORMAL + BOLD_OFF;
  wrap(storeName, columns).forEach((line) => { output += line + LF; });
  output += DOUBLE + BOLD + `PEDIDO #${orderNumber}` + LF + NORMAL + BOLD_OFF;
  const origem = first(data.origem, data.marketplace, data.canalVenda).toLowerCase();
  if (origem === "ifood") {
    const provider = first(data.deliveryProvider, data.externalPayload?.order?.delivery?.deliveredBy).toUpperCase();
    output += CENTER + DOUBLE + BOLD + "*** IFOOD ***" + LF + NORMAL + BOLD_OFF;
    output += CENTER + BOLD + (provider === "IFOOD" ? "ENTREGA IFOOD" : provider === "MERCHANT" ? "ENTREGA DA LOJA" : "PEDIDO IFOOD") + BOLD_OFF + LF;
    if (String(data.externalOrderTiming || "").toUpperCase() === "SCHEDULED" && data.scheduledTo) output += CENTER + BOLD + `AGENDADO: ${moment(data.scheduledTo).format("DD/MM HH:mm")}` + BOLD_OFF + LF;
  }
  if (first(data.viaLabel)) output += BOLD + first(data.viaLabel) + BOLD_OFF + LF;
  output += moment().format("DD/MM/YYYY HH:mm") + LF;
  output += "=".repeat(columns) + LF + LEFT;

  output += BOLD + `CLIENTE: ${first(data.cliente, data.nomeCliente) || "---"}` + BOLD_OFF + LF;
  if (first(data.telefone, data.telefoneCliente)) output += `Telefone: ${first(data.telefone, data.telefoneCliente)}` + LF;
  if (origem === "ifood" && data.pickupCode) output += BOLD + `Codigo coleta: ${data.pickupCode}` + BOLD_OFF + LF;
  if (origem === "ifood" && data.deliveryLocalizer) output += BOLD + `Localizador: ${data.deliveryLocalizer}` + BOLD_OFF + LF;
  if (address) wrap(`ENTREGA: ${address}`, columns).forEach((line) => { output += BOLD + line + BOLD_OFF + LF; });
  if (first(data.referencia, data.residenciaReferencia)) {
    wrap(`Referência: ${first(data.referencia, data.residenciaReferencia)}`, columns).forEach((line) => { output += line + LF; });
  }
  if (origem === "ifood" && data.deliveryObservations) {
    output += BOLD + "OBS. ENTREGA IFOOD:" + BOLD_OFF + LF;
    wrap(data.deliveryObservations, columns).forEach((line) => { output += line + LF; });
  }
  output += "=".repeat(columns) + LF;

  (Array.isArray(data.itens) ? data.itens : []).forEach((item) => {
    const name = first(item.nome, item.descricao, item.produto);
    if (!name || name.toLowerCase() === "entrega") return;
    output += BOLD + `[ ] ${first(item.quantidade, item.qtd, 1)}x ${name}` + BOLD_OFF + LF;
    itemDetails(item).forEach((detail) => wrap(`    ${detail}`, columns).forEach((line) => { output += line + LF; }));
    output += "-".repeat(columns) + LF;
  });

  const observation = first(data.observacao, data.obs, data.observacoes);
  if (observation) {
    output += BOLD + "OBSERVAÇÃO GERAL:" + BOLD_OFF + LF;
    wrap(observation, columns).forEach((line) => { output += line + LF; });
    output += "-".repeat(columns) + LF;
  }

  output += BOLD + `Pagamento: ${first(data.formaPagamentoLabel, data.formaPagamento) || "Não informado"}` + BOLD_OFF + LF;
  if (data?.pagamento?.brand) output += `Bandeira: ${data.pagamento.brand}` + LF;
  if (Number(data?.pagamento?.changeFor || 0) > 0) output += `Troco para: ${money(data.pagamento.changeFor)}` + LF;
  output += DOUBLE + BOLD + `TOTAL ${money(data.total ?? data.valorTotal)}` + LF + NORMAL + BOLD_OFF;
  output += CENTER + "CONFERIDO: __________________" + LF;
  output += LF.repeat(Math.max(0, feedLines)) + cut(settings.cutMode || "full");

  try {
    return encoding === "utf8" || encoding === "utf-8"
      ? Buffer.from(output, "utf8")
      : iconv.encode(output, encoding);
  } catch {
    return iconv.encode(output, "win1252");
  }
};
