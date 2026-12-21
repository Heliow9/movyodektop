const namespace = "http://www.portalfiscal.inf.br/nfe";
const children = (element, name) => Array.from(element?.childNodes || []).filter((child) =>
  child.nodeType === 1 && child.localName === name && child.namespaceURI === namespace);
const child = (element, name) => children(element, name)[0];
const field = (element, name) => child(element, name)?.textContent.trim() || "";
const gtin = (value) => /^(?:\d{8}|\d{12,14})$/.test(value) && /^\d*[1-9]\d*$/.test(value) ? value : "";

export async function readNfeProducts(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error("Selecione um arquivo XML de até 5 MB.");
  const data = await file.arrayBuffer();
  const charset = /encoding\s*=\s*["'](?:iso-8859-1|windows-1252)["']/i.test(
    new TextDecoder().decode(data.slice(0, 256))) ? "windows-1252" : "utf-8";
  return parseNfeProducts(new TextDecoder(charset).decode(data));
}

function readFiscalGroup(element, depth=0) {
  if (!element || depth>7) return {};
  const result={};
  for(const node of Array.from(element.childNodes || [])){
    if(node.nodeType!==1 || node.namespaceURI!==namespace) continue;
    if(!/^[A-Za-z][A-Za-z0-9_]{0,50}$/.test(node.localName))continue;
    result[node.localName]=Array.from(node.childNodes).some(c=>c.nodeType===1)?
      readFiscalGroup(node,depth+1):node.textContent.trim();
  }
  return result;
}

function saleUnit(value) {
  const unit = value.trim().toUpperCase().replaceAll(".", "");
  if (["KG", "KGS", "QUILO", "QUILOS"].includes(unit)) return "kg";
  if (["UN", "UND", "UNID", "UNIDADE", "PC", "PECA", "PEÇA"].includes(unit)) return "un";
  return "";
}

export function parseNfeProducts(xml) {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error("O XML contém uma declaração externa incompatível.");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagNameNS("*", "parsererror").length) throw new Error("O XML está inválido ou incompleto.");
  const root = doc.documentElement;
  const note = root.localName === "NFe" ? root : child(root, "NFe");
  const info = child(note, "infNFe");
  const ide = child(info, "ide");
  const emitter = child(info, "emit");
  const chave = info?.getAttribute("Id")?.match(/^NFe(\d{44})$/)?.[1];
  const documento = field(emitter, "CNPJ") || field(emitter, "CPF");
  if (!chave || !/^(?:\d{11}|\d{14})$/.test(documento) || field(ide, "mod") !== "55") {
    throw new Error("Selecione o XML de uma NF-e de mercadorias, modelo 55.");
  }
  const details = children(info, "det");
  if (!details.length || details.length > 990) throw new Error("A NF-e deve conter de 1 a 990 itens.");
  const rows = new Map();
  for (const det of details) {
    if (child(child(det, "imposto"), "ISSQN")) continue;
    const prod = child(det, "prod");
    const codigo = field(prod, "cProd");
    const nome = field(prod, "xProd");
    const ncm = field(prod, "NCM");
    if (!codigo || !nome || ncm === "00") continue;
    const unidadeXml = field(prod, "uCom");
    const unidadeVenda = saleUnit(unidadeXml);
    const qtd = Number(field(prod, "qCom"));
    const bruto = Number(field(prod, "vProd") || NaN);
    const valorMercadoria = Math.round(bruto * 100) - Math.round(Number(field(prod, "vDesc") || 0) * 100);
    const codigoBarras = unidadeVenda ? gtin(field(prod, "cEAN")) ||
      (saleUnit(field(prod, "uTrib")) === unidadeVenda && Number(field(prod, "qTrib")) === qtd ? gtin(field(prod, "cEANTrib")) : "") : "";
    const imposto=child(det,"imposto");
    const fiscalEntrada={
      prod:Object.fromEntries(["cProd","NCM","CEST","CFOP","cEAN","cEANTrib","uCom","uTrib","qCom","qTrib","vUnCom","vUnTrib","vProd","indEscala","indTot","cAtivSN","cBenef"].map(key=>[key,field(prod,key)])),
      imposto:readFiscalGroup(imposto),
      emitente:{CRT:field(emitter,"CRT"),tpRegimeIBSCBS:field(emitter,"tpRegimeIBSCBS")},
    };
    const icms=Object.values(fiscalEntrada.imposto.ICMS || {}).find(item=>item && typeof item==="object");
    if(icms)fiscalEntrada.imposto.ICMS.orig=icms.orig||"";
    const existing = rows.get(codigo);
    if (existing) {
      existing.conflito ||= existing.unidadeXml !== unidadeXml || existing.codigoBarras !== codigoBarras || existing.ncm !== ncm || existing.fiscalEntrada.prod.CEST !== fiscalEntrada.prod.CEST;
      existing.qtd += qtd;
      existing.bruto += bruto;
      existing.liquidoCentavos += valorMercadoria;
    } else {
      rows.set(codigo, { codigo, nome, ncm, unidadeXml, unidadeVenda, codigoBarras, qtd, bruto,
        liquidoCentavos: valorMercadoria, fiscalEntrada, conflito: false });
    }
  }
  if (!rows.size) throw new Error("A NF-e não contém produtos de mercadoria para cadastrar.");
  return { chave, documento, fornecedor: field(emitter, "xNome"), numero: field(ide, "nNF"),
    itens: [...rows.values()].map((entry) => ({ ...entry, custoSugerido:
      entry.unidadeVenda && !entry.conflito && entry.qtd > 0 && entry.bruto >= 0 ?
        Math.round(entry.bruto / entry.qtd * 100) / 100 : null })) };
}
