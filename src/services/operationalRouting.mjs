const identifier = "[a-f0-9]{24}";
const pilotWrites = [
  [new RegExp(`^/api/financeiro/${identifier}/clientes/?$`), "financeiro.cliente"],
  [new RegExp(`^/api/financeiro/${identifier}/clientes/${identifier}/?$`), "financeiro.cliente", "put"],
  [new RegExp(`^/api/financeiro/${identifier}/contas/?$`), "financeiro.conta"],
  [new RegExp(`^/api/financeiro/${identifier}/contas/${identifier}/receber/?$`), "financeiro.receber"],
  [new RegExp(`^/api/financeiro/${identifier}/contas/${identifier}/cancelar/?$`), "financeiro.cancelar"],
  [new RegExp(`^/api/pedidos/status/${identifier}/?$`), "pedido.status", "put"],
  [new RegExp(`^/api/pedidos/${identifier}/cancelar/?$`), "pedido.cancelar"],
  [new RegExp(`^/api/pedidos/${identifier}/itens/[^/]+/cozinha/pronto/?$`), "pedido.cozinha.pronto", "put"],
  [new RegExp(`^/api/pedidos/${identifier}/itens/[^/]+/cozinha/entregue-mesa/?$`), "pedido.cozinha.mesa", "put"],
  [new RegExp(`^/api/pedidos/${identifier}/itens/[^/]+/cozinha/entregue-cliente/?$`), "pedido.cozinha.cliente", "put"],
  [/^\/api\/pedidos\/balcao\/abrir\/?$/, "pedido.balcao"],
  [new RegExp(`^/api/pedidos/${identifier}/pagamento/?$`), "pedido.pagamento"],
  [new RegExp(`^/api/garcons/app/pedido/${identifier}/cancelar/?$`), "pedido.cancelar"],
  [new RegExp(`^/api/garcons/app/pedido/${identifier}/item/[^/]+/cancelar/?$`), "pedido.item.cancelar"],
  [new RegExp(`^/api/garcons/app/pedido/${identifier}/item/[^/]+/entregar/?$`), "pedido.item.entregar"],
  [new RegExp(`^/api/garcons/app/pedido/${identifier}/entregar/?$`), "pedido.entregar"],

  [new RegExp(`^/api/(?:garcons/app/)?balcao/?$`), "balcao.abrir"],
  [new RegExp(`^/api/(?:garcons/app/)?balcao/${identifier}/itens/?$`), "balcao.adicionar"],
  [new RegExp(`^/api/(?:garcons/app/)?balcao/${identifier}/pagamento/?$`), "balcao.pagamento"],
  [new RegExp(`^/api/balcao/${identifier}/fechar/?$`), "balcao.fechar"],
  [new RegExp(`^/api/(?:mesas|garcons/app/mesa)/${identifier}/itens/?$`), "comanda.adicionar"],
  [new RegExp(`^/api/(?:mesas|garcons/app/mesa)/${identifier}/abrir/?$`), "comanda.abrir"],
  [new RegExp(`^/api/mesas/${identifier}/pagamento/?$`), "comanda.pagamento"],
  [new RegExp(`^/api/(?:mesas|garcons/app/mesa)/${identifier}/fechar/?$`), "comanda.fechar"],
  [new RegExp(`^/api/caixa/${identifier}/abrir/?$`), "caixa.abrir"],
  [new RegExp(`^/api/caixa/${identifier}/movimento/?$`), "caixa.movimento"],
  [new RegExp(`^/api/caixa/${identifier}/fechar/?$`), "caixa.fechar"],
  [new RegExp(`^/api/estoque/insumos/${identifier}/movimentos/?$`), "estoque.movimento"],
  [/^\/api\/restaurantes\/varejo\/vendas\/?$/, "varejo.venda"],
  [/^\/api\/restaurantes\/varejo\/estoque\/?$/, "varejo.estoque"],
];
const safeReads = /^\/api\/(?:pedidos|mesas|balcao|caixa|financeiro|estoque|produtos|categorias|produto-extras|restaurantes\/varejo\/(?:produtos|caixa|vendas|estoque|financeiro)|garcons\/app(?:\/pedido|\/pedidos|\/mesas|\/mesa|\/resumo|\/balcao))(?:\/|$)/;
const providerPath = /\/(?:pix|status-pix|pix-status)(?:\/|$)/i;

export function shouldReactivateStore(role,restaurantId,state) {
  return role === "server" && state?.status === 200 && state.data?.side === "cloud" &&
    String(state.data.restaurantId) === String(restaurantId) && state.data.holder === "cloud" &&
    state.data.registered === true;
}

export function storeOrigin(value, allowLoopback = false) {
  if (!value) return "";
  try {
    const url = new URL(value);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) return "";
    return url.protocol === "https:" || (allowLoopback && loopback && url.protocol === "http:") ? url.origin : "";
  } catch { return ""; }
}

function tokenHeader(value) {
  return value.startsWith("Bearer ") ? value : `Bearer ${value}`;
}

export function matchedStoreSession(origin, session, payload) {
  const restaurantId = payload?.restaurante?._id || payload?.restaurante?.id || payload?.restauranteId;
  const garcomId = payload?.garcom?._id || payload?.garcom?.id || null;
  if (!origin || typeof payload?.token !== "string" || !payload.token || !session?.restaurantId ||
      String(restaurantId) !== String(session.restaurantId) ||
      String(garcomId || "") !== String(session.garcomId || "")) return null;
  return { origin, restaurantId: String(restaurantId), garcomId, token: payload.token,
    ...(typeof payload.refreshToken === "string" && payload.refreshToken && { refreshToken: payload.refreshToken }) };
}

function routingError(code, message) {
  return Object.assign(new Error(message), { code });
}

// A route is chosen before a write. After an uncertain result the same attempt can
// only be retried on the original server, with its original operation ID.
export function createOperationalRouting({ cloudUrl, lanOrigin, getSession, probe, lookupReceipt, describeRoute, operationalProfile = false }) {
  const cloud = new URL(cloudUrl).origin;
  const pending = new Map();
  let changingServer = false;
  let selected;
  let observedSession;
  let cloudState;
  const listeners = new Set();
  const update = (value) => {
    if (selected?.origin === value?.origin && selected?.token === value?.token &&
        selected?.restaurantId === value?.restaurantId) return;
    selected = value;
    for (const listener of listeners) listener(selected);
  };
  const stateMatches = (state, side, restaurantId) => state?.side === side &&
    state.restaurantId === restaurantId && typeof state.writer === "string" &&
    Number.isSafeInteger(state.generation) && state.generation > 0;

  async function route(config) {
    const requestUrl = new URL(describeRoute(config), cloud);
    const pathname = requestUrl.pathname;
    const method = String(config.method || "get").toLowerCase();
    const read = method === "get" || method === "head";
    const profile = operationalProfile && read && ["/api/restaurantes/me", "/api/garcons/app/me"].includes(pathname);
    if (requestUrl.origin !== cloud || providerPath.test(pathname) || (!safeReads.test(pathname) && !profile)) return config;
    const command = pilotWrites.find(([pattern, , verb = "post"]) => verb === method && pattern.test(pathname))?.[1] || null;

    const session = await getSession();
    if (!session?.restaurantId || !session.token) return config;
    const local = lanOrigin(session);
    const hasLocal = Boolean(local && local !== cloud);
    if (!hasLocal && !command) return config;
    const restaurantId = String(session.restaurantId);
    const identity = `${restaurantId}:${session.garcomId || ""}:${session.local?.origin || ""}`;
    if (identity !== observedSession) {
      pending.clear();
      update(null);
      cloudState = null;
      observedSession = identity;
    }
    const paired = session.local?.origin === local && session.local.restaurantId === restaurantId &&
      String(session.local.garcomId || "") === String(session.garcomId || "");

    // Do not generate a new ID for a repeated in-memory attempt that may have committed.
    const key = command ? JSON.stringify([pathname, config.data, config.params]) : null;
    const original = key ? pending.get(key) : null;
    if (original?.inFlight) throw routingError("OPERATION_IN_PROGRESS", "Esta operação ainda está em andamento.");

    // Cloud-only deployments may have receipts enabled without a sync-state endpoint.
    // Keep the same ID after an uncertain response, even without an Edge server.
    const cloudOnlyAttempt = () => {
      if (!command) return config;
      if (observedSession !== identity) throw routingError("STORE_SESSION_CHANGED", "A sessão mudou durante a operação.");
      const previous = pending.get(key);
      if (previous?.inFlight) throw routingError("OPERATION_IN_PROGRESS", "Esta operação ainda está em andamento.");
      if (previous && (previous.origin !== cloud || previous.generation !== null)) {
        throw routingError("OPERATION_RESULT_UNKNOWN", "A confirmação anterior ainda não está disponível.");
      }
      const id = previous?.id || (typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
            const n = Math.floor(Math.random() * 16);
            return (c === "x" ? n : (n & 3) | 8).toString(16);
          }));
      pending.set(key, { id, origin: cloud, generation: null, inFlight: true });
      config.headers = { ...config.headers, "X-Movyo-Operation-Id": id };
      config.__movyoAttempt = { key, id, origin: cloud, generation: null };
      return config;
    };
    if (!hasLocal) return cloudOnlyAttempt();
    const online = await probe(cloud, session.token);
    if ([401, 403, 404].includes(online.status)) {
      if (original && (original.generation !== null || online.status !== 404)) throw routingError("OPERATION_RESULT_UNKNOWN", "A confirmação anterior ainda não está disponível.");
      if (online.status !== 404) update({ origin: cloud, token: session.token, restaurantId });
      return cloudOnlyAttempt();
    }
    const external = stateMatches(online.data, "cloud", restaurantId) ? online.data : null;
    if (external) cloudState = external;
    if (online.status && online.status < 500 && !external) return cloudOnlyAttempt();
    const fallback = !external || external.holder !== "cloud";

    let chosen = { origin: cloud, token: session.token, restaurantId, state: external };
    if (fallback) {
      if (!paired) throw routingError("STORE_SESSION_REQUIRED", "A sessão deste restaurante ainda não foi vinculada ao servidor da loja.");
      if (!read && !command) throw routingError("OPERATION_REQUIRES_CLOUD", "Esta operação aguarda a conexão com a API externa.");
      const response = await probe(local, session.local.token);
      const state = response.data;
      if (!stateMatches(state, "store", restaurantId) || state.holder !== state.writer ||
          (cloudState && (state.writer !== cloudState.writer || state.generation < cloudState.generation)) ||
          (external && (state.holder !== external.holder || state.generation !== external.generation))) {
        throw routingError("STORE_WRITER_UNAVAILABLE", "O servidor da loja ainda não pode assumir esta operação.");
      }
      chosen = { origin: local, token: session.local.token, restaurantId, state };
    }

    if (observedSession !== identity) throw routingError("STORE_SESSION_CHANGED", "A sessão mudou durante a operação.");
    if (original && (original.origin !== chosen.origin || original.generation !== chosen.state?.generation)) {
      const receipt = await lookupReceipt?.(chosen.origin, chosen.token, original.id);
      if (Number.isInteger(receipt?.status) && receipt.status >= 200 && receipt.status < 300) {
        pending.delete(key);
        config.adapter = async (finished) => ({
          status: receipt.status, statusText: "OK", data: receipt.body, headers: {}, config: finished,
        });
        return config;
      }
      throw routingError("OPERATION_RESULT_UNKNOWN", "A confirmação anterior está pendente. Consulte o registro antes de repetir a operação.");
    }
    if (command && !chosen.state?.commands?.includes(command)) {
      throw routingError("OPERATION_REQUIRES_CLOUD", "Este servidor ainda não suporta a sincronização desta operação.");
    }
    if (changingServer) throw routingError("STORE_SESSION_CHANGED", "Reconectando ao servidor da loja. Tente novamente.");
    let attempt;
    if (key) {
      if (pending.get(key)?.inFlight) throw routingError("OPERATION_IN_PROGRESS", "Esta operação ainda está em andamento.");
      const id = original?.id || chosen.state.operationId;
      if (typeof id !== "string" || !/^[\da-f-]{36}$/i.test(id)) {
        throw routingError("OPERATION_ID_REQUIRED", "O servidor não confirmou a identificação da operação.");
      }
      attempt = { id, origin: chosen.origin, generation: chosen.state.generation, inFlight: true };
      pending.set(key, attempt);
    }
    config.baseURL = chosen.origin;
    config.url = requestUrl.pathname + requestUrl.search;
    config.headers = { ...config.headers, Authorization: tokenHeader(chosen.token) };
    if (attempt) {
      config.headers["X-Movyo-Operation-Id"] = attempt.id;
      config.__movyoAttempt = { key, id: attempt.id, origin: chosen.origin, generation: chosen.state.generation };
    }
    config.__movyoLocal = chosen.origin === local;
    update({ origin: chosen.origin, token: chosen.token, restaurantId });
    return config;
  }

  return {
    route,
    settle(config, definite) {
      const previous = config?.__movyoAttempt;
      if (!previous || pending.get(previous.key)?.id !== previous.id) return;
      if (definite) pending.delete(previous.key);
      else pending.get(previous.key).inFlight = false;
    },
    current: () => selected,
    beginServerChange() {
      if (changingServer || pending.size) return null;
      changingServer = true;
      return () => { changingServer = false; };
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    clear() { pending.clear(); observedSession = null; cloudState = null; update(null); },
  };
}
