export const PRINT_SERVICE_URL = "http://localhost:9100";
export const PRINT_SERVICE_TOKEN = "movyo-desktop-local-v3";
export const PRINT_OPERATION_KEY = "movyoPrintOperationV3";
export const PRINT_SETTINGS_KEY = "printSettings";
export const KITCHEN_PRINT_SETTINGS_KEY = "kitchenPrintSettings";

export const PRINT_PROFILES = [
  { id: "misto", label: "Operação mista", description: "Combina pizzas, lanches, refeições e bebidas." },
  { id: "pizzaria", label: "Pizzaria", description: "Prioriza sabores, frações, bordas e observações." },
  { id: "hamburgueria", label: "Hamburgueria", description: "Destaca ponto, adicionais e remoções." },
  { id: "restaurante", label: "Restaurante", description: "Organiza mesa, garçom e produção." },
  { id: "marmitaria", label: "Marmitaria", description: "Destaca tamanho, proteína e acompanhamentos." },
  { id: "bar", label: "Bar", description: "Separa bebidas da cozinha." },
  { id: "balcao", label: "Balcão / retirada", description: "Número de retirada grande e fluxo rápido." },
  { id: "delivery", label: "Delivery", description: "Endereço, pagamento, troco e conferência." },
];

export const PRINT_MODULES = [
  { id: "pizza", label: "Pizzas", sector: "pizzaria" },
  { id: "hamburguer", label: "Hambúrgueres", sector: "chapa" },
  { id: "refeicao", label: "Refeições", sector: "cozinha" },
  { id: "marmita", label: "Marmitas", sector: "cozinha" },
  { id: "bebida", label: "Bebidas", sector: "bar" },
  { id: "sobremesa", label: "Sobremesas", sector: "sobremesa" },
];

const PROFILE_MODULES = {
  misto: ["pizza", "hamburguer", "refeicao", "bebida"],
  pizzaria: ["pizza", "bebida"],
  hamburgueria: ["hamburguer", "bebida"],
  restaurante: ["refeicao", "bebida", "sobremesa"],
  marmitaria: ["marmita", "bebida"],
  bar: ["bebida", "refeicao"],
  balcao: ["hamburguer", "refeicao", "bebida"],
  delivery: ["pizza", "hamburguer", "refeicao", "bebida"],
};

export const DEFAULT_PRINT_OPERATION = {
  version: 3,
  profile: "misto",
  modules: PROFILE_MODULES.misto,
  paperWidth: "80",
  autoPrintEnabled: true,
  routes: {
    cliente: {
      id: "cliente",
      label: "Via do cliente",
      enabled: true,
      automatic: true,
      type: "balcao",
      layout: "entregaA",
      printerName: "",
      copies: 1,
      sectors: [],
    },
    financeiro: {
      id: "financeiro",
      label: "Financeiro / restaurante",
      enabled: true,
      automatic: true,
      type: "balcao",
      layout: "entregaA",
      printerName: "",
      copies: 1,
      sectors: [],
    },
    cozinha: {
      id: "cozinha",
      label: "Produção / cozinha",
      enabled: true,
      automatic: true,
      type: "cozinha",
      layout: "cozinhaA",
      printerName: "",
      copies: 1,
      sectors: ["pizzaria", "chapa", "cozinha", "bar", "sobremesa"],
    },
  },
};

function safeJson(value, fallback = null) {
  if (!value) return fallback;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallback;
}

function normalizeRoute(id, route = {}) {
  const fallback = DEFAULT_PRINT_OPERATION.routes[id];
  const sectors = Array.isArray(route.sectors)
    ? [...new Set(route.sectors.map(String))]
    : fallback.sectors;
  return {
    ...fallback,
    ...route,
    id,
    enabled: route.enabled ?? fallback.enabled,
    automatic: route.automatic ?? fallback.automatic,
    printerName: String(route.printerName || ""),
    copies: clamp(route.copies, 1, 10, fallback.copies),
    sectors: id === "cozinha" ? [...new Set([...sectors, "bar"])] : sectors,
  };
}

export function normalizePrintOperation(value = {}) {
  const parsed = safeJson(value, {}) || {};
  const profile = PRINT_PROFILES.some((item) => item.id === parsed.profile) ? parsed.profile : "misto";
  const modules = Array.isArray(parsed.modules) && parsed.modules.length
    ? [...new Set(parsed.modules.map(String))]
    : PROFILE_MODULES[profile] || PROFILE_MODULES.misto;

  return {
    ...DEFAULT_PRINT_OPERATION,
    ...parsed,
    version: 3,
    profile,
    modules,
    paperWidth: String(parsed.paperWidth || "80") === "58" ? "58" : "80",
    autoPrintEnabled: parsed.autoPrintEnabled !== false,
    routes: {
      cliente: normalizeRoute("cliente", parsed.routes?.cliente),
      financeiro: normalizeRoute("financeiro", parsed.routes?.financeiro),
      cozinha: normalizeRoute("cozinha", parsed.routes?.cozinha),
    },
  };
}

export function applyPrintProfile(current, profile) {
  return normalizePrintOperation({
    ...current,
    profile,
    modules: PROFILE_MODULES[profile] || PROFILE_MODULES.misto,
  });
}

export function readPrintOperationSettings(cloudValue) {
  if (typeof window === "undefined") return normalizePrintOperation(cloudValue);
  const local = safeJson(window.localStorage.getItem(PRINT_OPERATION_KEY), null);
  return normalizePrintOperation(local || cloudValue || {});
}

export function writePrintOperationSettings(value) {
  const normalized = normalizePrintOperation(value);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(PRINT_OPERATION_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new CustomEvent("movyo:print-settings-changed", { detail: normalized }));
  }
  return normalized;
}

export function toCloudPrintOperation(value) {
  const normalized = normalizePrintOperation(value);
  return {
    version: normalized.version,
    profile: normalized.profile,
    modules: normalized.modules,
    paperWidth: normalized.paperWidth,
    autoPrintEnabled: normalized.autoPrintEnabled,
    routes: Object.fromEntries(
      Object.entries(normalized.routes).map(([id, route]) => [
        id,
        {
          id,
          label: route.label,
          enabled: route.enabled,
          automatic: route.automatic,
          type: route.type,
          layout: route.layout,
          copies: route.copies,
          sectors: route.sectors,
        },
      ])
    ),
  };
}

export function readLegacyPrintSettings(type = "balcao") {
  if (typeof window === "undefined") return {};
  const key = type === "cozinha" ? KITCHEN_PRINT_SETTINGS_KEY : PRINT_SETTINGS_KEY;
  const fallbackKey = type === "cozinha" ? PRINT_SETTINGS_KEY : null;
  return safeJson(window.localStorage.getItem(key), null)
    || (fallbackKey ? safeJson(window.localStorage.getItem(fallbackKey), {}) : {});
}

function norm(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const SECTOR_KEYWORDS = {
  pizzaria: ["pizza", "calzone", "esfiha"],
  chapa: ["hamburg", "burger", "x-", "hot dog", "cachorro", "sanduiche", "lanche"],
  bar: ["bebida", "refrigerante", "coca", "guarana", "suco", "agua", "cerveja", "vinho", "drink", "cafe"],
  sobremesa: ["sobremesa", "sorvete", "acai", "pudim", "doce"],
};

export function detectItemPrintSector(item = {}) {
  const productSector = norm(
    item.setorImpressao
      || item.printSector
      || item.setor
      || item.produto?.setorImpressao
  );
  const categorySector = norm(item.categoria?.setorImpressao);
  const explicit = ["", "auto", "automatico", "herdar"].includes(productSector)
    ? categorySector
    : productSector;
  if (["auto", "automatico", "herdar"].includes(explicit)) {
    // Continua para a classificação por categoria/nome.
  } else {
  if (["nao_imprimir", "nao-imprimir", "nenhum"].includes(explicit)) return "nenhum";
  if (["pizza", "pizzaria"].includes(explicit)) return "pizzaria";
  if (["hamburguer", "chapa", "lanche"].includes(explicit)) return "chapa";
  if (["bebida", "bar"].includes(explicit)) return "bar";
  if (["sobremesa", "confeitaria"].includes(explicit)) return "sobremesa";
  if (explicit) return explicit;
  }
  if (item.imprimeNaCozinha === false || item.imprimir === false) return "nenhum";

  const haystack = norm([
    item.nome,
    item.categoriaNome,
    item.categoriaType,
    item.categoria?.nome,
    item.produto?.nome,
  ].filter(Boolean).join(" "));
  for (const [sector, words] of Object.entries(SECTOR_KEYWORDS)) {
    if (words.some((word) => haystack.includes(word))) return sector;
  }
  return "cozinha";
}

export function filterOrderForPrintRoute(order = {}, sectors = []) {
  const allowed = new Set((sectors || []).map(String));
  if (!allowed.size) return order;
  const items = (Array.isArray(order.itens) ? order.itens : []).filter((item) =>
    allowed.has(detectItemPrintSector(item))
  );
  return { ...order, itens: items };
}

export function orderItems(order = {}) {
  return Array.isArray(order.itens) ? order.itens.filter((item) =>
    String(item?.nome || item?.titulo || item?.descricao || "").trim()
  ) : [];
}

export function orderFinancialTotal(order = {}) {
  const direct = Number(order.valorTotal ?? order.total ?? order.valor);
  if (Number.isFinite(direct) && direct > 0) return direct;
  return orderItems(order).reduce((total, item) => {
    const quantity = Math.max(1, Number(item.quantidade ?? item.qtd ?? 1) || 1);
    const itemTotal = Number(item.precoTotal ?? item.total ?? item.valorTotal);
    if (Number.isFinite(itemTotal) && itemTotal > 0) return total + itemTotal;
    const unit = Number(item.precoUnitario ?? item.preco ?? item.valorUnitario ?? 0);
    return total + (Number.isFinite(unit) ? unit * quantity : 0);
  }, 0);
}

export function isCompleteOrderForRoute(order = {}, route = {}) {
  if (!orderItems(order).length) return false;
  if (route.type !== "cozinha" && orderFinancialTotal(order) <= 0) return false;
  return true;
}

function physicalSettingsForRoute(route) {
  const legacy = readLegacyPrintSettings(route.type === "cozinha" ? "cozinha" : "balcao");
  return {
    printerName: route.printerName || legacy.printerName || "",
    brand: legacy.brand || "Generica ESC/POS",
    layout: route.layout || legacy.layout || (route.type === "cozinha" ? "cozinhaA" : "entregaA"),
    copies: clamp(route.copies ?? legacy.copies, 1, 10, 1),
  };
}

function stableItemPrintSignature(item = {}) {
  const names = (value) => (Array.isArray(value)
    ? value.map((entry) => typeof entry === "string" ? entry : entry?.nome || entry?.label || "").join("|")
    : "");
  const extras = item.tiposExtrasSelecionados && typeof item.tiposExtrasSelecionados === "object"
    ? Object.keys(item.tiposExtrasSelecionados).sort().map((key) =>
        `${key}:${names(item.tiposExtrasSelecionados[key])}`
      ).join("|")
    : "";
  return [
    item.produtoId || item.produto?._id || item.nome,
    item.quantidade || 1,
    item.observacao || "",
    names(item.saboresSelecionados),
    item.bordaSelecionada?.nome || item.bordaSelecionada || "",
    item.adicionalSelecionado?.nome || item.adicionalSelecionado || "",
    names(item.complementosSelecionados),
    extras,
  ].join("~");
}

export function orderPrintRevision(order = {}, { includeFinancialTotal = true } = {}) {
  const explicit = order.printRevision || order.versaoImpressao || order.revisaoImpressao;
  if (explicit !== undefined && explicit !== null && String(explicit).trim()) return String(explicit);
  const source = [
    ...(Array.isArray(order.itens) ? order.itens.map(stableItemPrintSignature) : []),
    includeFinancialTotal ? String(order.valorTotal ?? order.total ?? "") : "",
  ].join("||");
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `itens-${(hash >>> 0).toString(36)}`;
}

export function getAutomaticPrintJobs(order, context = {}) {
  const settings = readPrintOperationSettings(context.cloudPrintSettings);
  if (!settings.autoPrintEnabled && !context.forcePrint) return [];

  const jobs = [];
  Object.values(settings.routes).forEach((route) => {
    if (!route.enabled || (!route.automatic && !context.forcePrint)) return;
    const filteredOrder = route.type === "cozinha"
      ? filterOrderForPrintRoute(order, route.sectors)
      : order;
    if (!isCompleteOrderForRoute(filteredOrder, route)) return;
    const physical = physicalSettingsForRoute(route);
    jobs.push({
      destinationId: route.id,
      pedido: filteredOrder,
      options: {
        ...context,
        ...physical,
        destinationId: route.id,
        tipoImpressao: route.type,
        routeLabel: route.label,
        filterSetores: route.sectors,
        printRevision: orderPrintRevision(filteredOrder, {
          includeFinancialTotal: route.type !== "cozinha",
        }),
      },
    });
  });
  if (order.pagamento?.contaReceberId) {
    jobs.push({destinationId:"extrato_mensalista",pedido:order,options:{
      ...context,destinationId:"extrato_mensalista",nomeRestaurante:context.nomeRestaurante,
      printerName:physicalSettingsForRoute(settings.routes.cliente).printerName,
      paperWidth:settings.paperWidth,printRevision:"mensalista-"+order.pagamento.contaReceberId,
    }});
  }
  return jobs;
}

export function printJobKey(pedidoId, options = {}) {
  const destination = String(options.destinationId || options.tipoImpressao || "balcao");
  const revision = String(options.printRevision || "v1");
  return `${String(pedidoId)}::${destination}::${revision}`;
}
