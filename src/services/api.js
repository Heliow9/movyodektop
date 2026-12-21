import axios from "axios";
import { getAuthBlockMessageFromError } from "../utils/licenseGuard";
import { clearDesktopStoreSession, operationalRouting, retailStoreOrigin, usesRetailStore } from "./operationalConnection";

export const API_URL = import.meta.env.VITE_API_URL || "https://api.movyo.delivery";
export const ACCESS_BLOCK_EVENT = "movyo:access-blocked";
export const AUTH_EXPIRED_EVENT = "movyo:auth-expired";

const REFRESH_TOKEN_KEY = "_refreshToken";
const refreshApi = axios.create({ timeout: 20000 });
let refreshPromise = null;


function getStoredToken() {
  if (typeof window === 'undefined') return '';
  return String(window.localStorage?.getItem('_token') || window.localStorage?.getItem('tokenRestaurante') || '').trim();
}

function getStoredRefreshToken() {
  if (typeof window === "undefined") return "";
  return String(window.localStorage?.getItem(REFRESH_TOKEN_KEY) || "").trim();
}

function isAuthenticationRequest(config) {
  const url = String(config?.url || "");
  return url.includes("/api/restaurantes/login") ||
    url.includes("/api/restaurantes/refresh") ||
    url.includes("/api/garcons/login");
}

async function persistRenewedSession(token, refreshToken) {
  localStorage.setItem("_token", token);
  localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);

  try {
    const current = await window.electron?.obterSessao?.();
    const restauranteId = current?.restauranteId || localStorage.getItem("_id") || "";
    if (restauranteId) {
      await window.electron?.salvarSessao?.({
        ...(current || {}),
        token,
        refreshToken,
        restauranteId,
      });
    }
  } catch (error) {
    console.warn("Nao foi possivel persistir a sessao renovada no Electron:", error?.message || error);
  }

  window.dispatchEvent(new Event("movyo:auth-changed"));
}

async function requestRenewedSession(payload) {
  const origin = usesRetailStore() ? retailStoreOrigin() : API_URL;
  const response = await refreshApi.post(`${origin}/api/restaurantes/refresh`, payload, {
    headers: { Accept: "application/json", "Content-Type": "application/json" },
  });
  const nextToken = String(response?.data?.token || "").trim();
  const nextRefreshToken = String(response?.data?.refreshToken || "").trim();
  if (!nextToken || !nextRefreshToken) {
    const error = new Error("A API nao retornou a sessao renovada completa.");
    error.code = "MOVYO_REFRESH_UNAVAILABLE";
    throw error;
  }

  await persistRenewedSession(nextToken, nextRefreshToken);
  return nextToken;
}

async function expireStoredSession() {
  clearDesktopStoreSession();
  ["_token", REFRESH_TOKEN_KEY, "_id", "tokenRestaurante", "token", "restauranteToken"].forEach(
    (key) => localStorage.removeItem(key)
  );
  sessionStorage.setItem("movyoLoginMessage", "Sua sessao expirou. Entre novamente para continuar.");
  try { await window.electron?.limparSessao?.(); } catch {}
  window.dispatchEvent(new Event("movyo:auth-changed"));
  window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
}

async function renewAccessToken() {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = getStoredRefreshToken();
    if (!refreshToken) {
      const error = new Error("Refresh token ausente.");
      error.code = "MOVYO_REFRESH_UNAVAILABLE";
      throw error;
    }

    return requestRenewedSession({ refreshToken });
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

// Migra uma sessao criada por versoes antigas, que ainda nao possuia refresh token.
// O access token precisa continuar valido para que a API autorize esta primeira emissao.
export async function ensureRefreshSession() {
  if (getStoredRefreshToken()) return true;
  const token = getStoredToken();
  if (!token) return false;

  if (!refreshPromise) refreshPromise = requestRenewedSession({ token });
  try {
    await refreshPromise;
    return true;
  } catch (error) {
    console.warn("Nao foi possivel migrar a sessao antiga para renovacao automatica:", error?.message || error);
    return false;
  } finally {
    refreshPromise = null;
  }
}

function attachAuthInterceptor(instance) {
  if (!instance?.interceptors?.request || instance.__movyoAuthAttached) return instance;
  Object.defineProperty(instance, '__movyoAuthAttached', { value:true, enumerable:false });
  instance.interceptors.request.use((config) => {
    const token = getStoredToken();
    const requestUrl = String(config?.url || "");
    const isPublicLogin =
      requestUrl.includes("/api/restaurantes/login") ||
      requestUrl.includes("/api/garcons/login");

    if (token && !config.headers?.Authorization) {
      config.headers = {
        ...(config.headers || {}),
        Authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}`,
      };
    }

    // Login precisa permanecer uma requisição pública simples. Headers próprios
    // geram preflight CORS e podem bloquear o acesso antes mesmo de chegar à API.
    if (!isPublicLogin) {
      config.headers = {
        ...(config.headers || {}),
        "X-Movyo-Client": "desktop",
        "X-Movyo-Version": window.electron?.appVersion || "web",
      };
    }

    return config;
  });
  return instance;
}

let lastBlockEvent = { message: "", at: 0 };

function emitAccessBlock(message) {
  if (!message || typeof window === "undefined") return;

  // Só encerra uma sessão existente. No login, o próprio formulário mostra o erro.
  const hasSession = Boolean(String(window.localStorage?.getItem("_token") || "").trim());
  if (!hasSession) return;

  const now = Date.now();
  if (lastBlockEvent.message === message && now - lastBlockEvent.at < 1500) return;
  lastBlockEvent = { message, at: now };

  window.dispatchEvent(
    new CustomEvent(ACCESS_BLOCK_EVENT, {
      detail: { message },
    })
  );
}

export function attachAccessGuardInterceptor(instance) {
  if (!instance?.interceptors?.response) return instance;
  if (instance.__movyoAccessGuardAttached) return instance;

  Object.defineProperty(instance, "__movyoAccessGuardAttached", {
    value: true,
    enumerable: false,
    configurable: false,
  });

  instance.interceptors.request.use((config) => {
    if (!usesRetailStore()) return operationalRouting.route(config);
    const origin = retailStoreOrigin();
    const url = new URL(config.url, origin);
    if (!/^\/api\/(?:restaurantes\/(?:me$|varejo(?:\/|$))|caixa(?:\/|$))/.test(url.pathname)) {
      return Promise.reject(new Error("Esta função não está disponível no varejo local."));
    }
    return { ...config, baseURL: origin, url: url.pathname + url.search };
  });
  instance.interceptors.response.use(
    (response) => {
      operationalRouting.settle(response.config, true);
      return response;
    },
    async (error) => {
      const status = error?.response?.status;
      const originalRequest = error?.config;
      operationalRouting.settle(originalRequest, Boolean(status && status < 500 && status !== 408));
      if (originalRequest?.__movyoLocal) return Promise.reject(error);
      const hasSession = Boolean(getStoredToken());

      if (
        status === 401 &&
        hasSession &&
        originalRequest &&
        !originalRequest.__movyoRefreshRetry &&
        !isAuthenticationRequest(originalRequest)
      ) {
        originalRequest.__movyoRefreshRetry = true;
        try {
          const nextToken = await renewAccessToken();
          originalRequest.headers = {
            ...(originalRequest.headers || {}),
            Authorization: `Bearer ${nextToken}`,
          };
          return instance.request(originalRequest);
        } catch (refreshError) {
          const blockMessage = getAuthBlockMessageFromError(refreshError);
          if (blockMessage) {
            emitAccessBlock(blockMessage);
            return Promise.reject(refreshError);
          }

          const refreshStatus = refreshError?.response?.status;
          const mustLoginAgain =
            refreshError?.code === "MOVYO_REFRESH_UNAVAILABLE" ||
            [400, 401, 403].includes(refreshStatus);
          if (mustLoginAgain) await expireStoredSession();
          return Promise.reject(refreshError);
        }
      }

      const message = usesRetailStore() ? null : getAuthBlockMessageFromError(error);
      if (message) emitAccessBlock(message);
      return Promise.reject(error);
    }
  );

  return instance;
}

// Grande parte do projeto usa o axios padrão diretamente.
attachAuthInterceptor(axios);
attachAccessGuardInterceptor(axios);

export const api = attachAccessGuardInterceptor(attachAuthInterceptor(
  axios.create({ baseURL: API_URL, timeout: 45000 })
));

// Pedidos
export const fetchPedidos = (restauranteId, params = {}) => api.get(`/api/pedidos/${restauranteId}`, { params });
export const atualizarStatusPedido = (id, novoStatus) =>
  api.put(`/api/pedidos/status/${id}`, { novoStatus });

// Restaurante
export const fetchMe = (token) =>
  api.get(`/api/restaurantes/me`, { headers: { Authorization: token } });

// Bot
export const getBotStatus = (restauranteId) => api.get(`/api/bot/status/${restauranteId}`);
export const startBot = (restauranteId) => api.post(`/api/bot/start`, { restauranteId });
export const stopBot = (restauranteId) => api.delete(`/api/bot/stop/${restauranteId}`);
export const getBotQr = (restauranteId) => api.get(`/api/bot/qr/${restauranteId}`);

// Entregadores / Motoristas
export const fetchEntregadores = (restauranteId) =>
  api.get(`/api/entregadores/byRestaurante/${restauranteId}`);
export const criarEntregador = (payload) => api.post(`/api/entregadores/register`, payload);
export const atualizarEntregador = (id, payload) =>
  api.put(`/api/entregadores/editar/${id}`, payload);
export const excluirEntregador = (id) =>
  api.delete(`/api/entregadores/entregadordelete/${id}`);

// Caixa
export const fetchCaixaAtual = (restauranteId) =>
  // recalc=1 evita reutilizar por alguns segundos o resumo de um caixa anterior
  // após fechamento/abertura ou pagamento recém-confirmado.
  api.get(`/api/caixa/${restauranteId}/atual`, { params: { recalc: 1 } });
export const fetchOperadoresCaixa = (restauranteId) =>
  api.get(`/api/caixa/${restauranteId}/operadores`);
export const salvarOperadorCaixa = (restauranteId, payload, operadorId) =>
  operadorId
    ? api.put(`/api/caixa/${restauranteId}/operadores/${operadorId}`, payload)
    : api.post(`/api/caixa/${restauranteId}/operadores`, payload);
export const alternarOperadorCaixa = (restauranteId, operadorId, ativo) =>
  api.patch(`/api/caixa/${restauranteId}/operadores/${operadorId}/status`, { ativo });
export const abrirCaixa = (restauranteId, payload) =>
  api.post(`/api/caixa/${restauranteId}/abrir`, payload);
export const fecharCaixa = (restauranteId, payload) =>
  api.post(`/api/caixa/${restauranteId}/fechar`, payload);
export const movimentarCaixa = (restauranteId, payload) =>
  api.post(`/api/caixa/${restauranteId}/movimento`, payload);
export const fetchRelatorioCaixa = (restauranteId, params) =>
  api.get(`/api/caixa/${restauranteId}/relatorios`, { params });
export const fetchResumoOperacao = (restauranteId, params) =>
  api.get(`/api/resumo/${restauranteId}`, { params });

// Financeiro / clientes mensalistas e contas a receber
export const fetchResumoFinanceiro = (restauranteId, params = {}) =>
  api.get(`/api/financeiro/${restauranteId}/resumo`, { params });
export const fetchClientesMensalistas = (restauranteId, params = {}) =>
  api.get(`/api/financeiro/${restauranteId}/clientes`, { params });
export const salvarClienteMensalista = (restauranteId, payload, clienteId) =>
  clienteId
    ? api.put(`/api/financeiro/${restauranteId}/clientes/${clienteId}`, payload)
    : api.post(`/api/financeiro/${restauranteId}/clientes`, payload);
export const fetchExtratoMensalista = (restauranteId, clienteId) =>
  api.get(`/api/financeiro/${restauranteId}/clientes/${clienteId}/extrato`);
export const fetchContasReceber = (restauranteId, params = {}) =>
  api.get(`/api/financeiro/${restauranteId}/contas`, { params });
export const criarContasReceber = (restauranteId, payload) =>
  api.post(`/api/financeiro/${restauranteId}/contas`, payload);
export const receberConta = (restauranteId, contaId, payload, idempotencyKey) =>
  api.post(`/api/financeiro/${restauranteId}/contas/${contaId}/receber`, payload, {
    headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
  });
export const cancelarContaReceber = (restauranteId, contaId, motivo = "") =>
  api.post(`/api/financeiro/${restauranteId}/contas/${contaId}/cancelar`, { motivo });
