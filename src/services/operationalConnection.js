import axios from "axios";
import { API_ORIGIN } from "../config";
import { createOperationalRouting, matchedStoreSession, storeOrigin, shouldReactivateStore } from "./operationalRouting.mjs";

const sessionKey = "movyoStoreSession";
const transport = axios.create({ timeout: 2800 });
let reconnectedOrigin;
export const getDesktopStoreOrigin = () => {
  const install = window.movyoInstall;
  return storeOrigin(reconnectedOrigin || install?.apiOrigin, install?.role === "server");
};
export const usesRetailStore = () => window.movyoInstall?.business === "varejo";
export function retailStoreOrigin() {
  const origin = getDesktopStoreOrigin();
  if (!origin) throw new Error("Conecte-se ao servidor do varejo na rede local.");
  return origin;
}
const getToken = () => localStorage.getItem("_token") || localStorage.getItem("tokenRestaurante");
const bearer = (token) => token.startsWith("Bearer ") ? token : `Bearer ${token}`;
let localRenewal;

function tokenClaims(token) {
  try { return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); }
  catch { return {}; }
}

async function localSession(restaurantId) {
  const raw = localStorage.getItem(sessionKey);
  let local;
  try { local = JSON.parse(raw); } catch { return null; }
  if (!local?.token || local.restaurantId !== restaurantId || local.origin !== getDesktopStoreOrigin()) return local;
  const claims = tokenClaims(local.token);
  if (!Number.isFinite(claims.exp) || claims.exp * 1000 > Date.now() + 60 * 60 * 1000) return local;
  if (localRenewal?.raw === raw) return localRenewal.task;
  const pending = { raw };
  pending.task = (async () => {
    try {
      const { data } = await transport.post(local.origin + "/api/restaurantes/refresh",
        local.refreshToken ? { refreshToken: local.refreshToken } : { token: local.token });
      const next = tokenClaims(data?.token);
      if (String(next.id || next.restauranteId || "") !== restaurantId || !data?.refreshToken ||
          localStorage.getItem("_id") !== restaurantId || localStorage.getItem(sessionKey) !== raw) return null;
      const renewed = { ...local, token: data.token, refreshToken: data.refreshToken };
      localStorage.setItem(sessionKey, JSON.stringify(renewed));
      return renewed;
    } catch { return local; }
    finally { if (localRenewal === pending) localRenewal = null; }
  })();
  localRenewal = pending;
  return pending.task;
}

async function probe(origin, token, path = "/api/operacao/estado") {
  try {
    const result = await transport.get(origin + path, {
      headers: { Authorization: bearer(token) }, validateStatus: () => true,
    });
    return { status: result.status, data: result.data };
  } catch (error) {
    if (error.code === "ERR_CANCELED") throw error;
    return { status: 0 };
  }
}

export async function getOperationalDiagnostic(restaurantId) {
  const token = getToken();
  if (!token || !restaurantId) return { mode: "unknown", cloudStatus: 0 };
  const started = Date.now();
  const cloud = await probe(API_ORIGIN, token);
  const cloudMs = Date.now() - started;
  const local = await localSession(restaurantId);
  const origin = getDesktopStoreOrigin();
  const paired = Boolean(local?.token && local.restaurantId === restaurantId && local.origin === origin);
  const valid = (response, side) => response.status === 200 &&
    response.data?.side === side && response.data.restaurantId === restaurantId &&
    typeof response.data.holder === "string" && Number.isSafeInteger(response.data.generation);
  const base = { cloudStatus: cloud.status, cloudMs };
  if (valid(cloud, "cloud")) {
    const { holder, generation } = cloud.data;
    if (holder === "cloud") return { ...base, mode: "cloud", generation, confirmedBy: "cloud" };
    const localState = paired ? await probe(origin, local.token) : { status: 0 };
    const accessible = valid(localState, "store") && localState.data.holder === holder &&
      localState.data.writer === holder && localState.data.generation === generation;
    return { ...base, mode: "local", generation, accessible, confirmedBy: "cloud" };
  }
  if (cloud.status === 404 && cloud.data?.code === "OPERATION_SYNC_NOT_CONFIGURED") {
    return { ...base, mode: "cloud", confirmedBy: "cloud" };
  }
  if (paired && (!cloud.status || cloud.status >= 500)) {
    const localState = await probe(origin, local.token);
    if (valid(localState, "store") && localState.data.holder === localState.data.writer) {
      return { ...base, mode: "local", generation: localState.data.generation, accessible: true, confirmedBy: "local" };
    }
  }
  return { ...base, mode: "unknown" };
}

export const operationalRouting = createOperationalRouting({
  cloudUrl: API_ORIGIN,
  lanOrigin: getDesktopStoreOrigin,
  async getSession() {
    const restaurantId = localStorage.getItem("_id");
    const local = await localSession(restaurantId);
    return { restaurantId, token: getToken(), local };
  },
  probe,
  async lookupReceipt(origin, token, id) {
    const result = await probe(origin, token, `/api/operacao/comprovante/${id}`);
    return result.status === 200 ? result.data : null;
  },
  describeRoute: (config) => axios.getUri({ ...config, params: undefined }),
});

export function clearDesktopStoreSession() {
  localStorage.removeItem(sessionKey);
  sessionStorage.removeItem("movyoOperationalLinkError");
  operationalRouting.clear();
}

export async function changeDesktopStore(origin, automatic = false) {
  const release = operationalRouting.beginServerChange();
  if (!release) {
    throw new Error("Aguarde a confirmação das movimentações antes de trocar o servidor.");
  }
  try {
    const savedOrigin = await window.electron.trocarServidorMovyo(origin, automatic);
    if (usesRetailStore()) {
      reconnectedOrigin = savedOrigin;
      return;
    }
    let previous;
    try { previous = JSON.parse(localStorage.getItem(sessionKey)); } catch {}
    const restaurantId = localStorage.getItem("_id");
    if (previous?.token && previous.restaurantId === restaurantId) {
      const result = await probe(savedOrigin, previous.token).catch(() => null);
      const state = result?.data;
      if (result?.status === 200 && state?.side === "store" && state.restaurantId === restaurantId &&
          (!previous.writer || previous.writer === state.writer) && previous.restaurantId === localStorage.getItem("_id")) {
        reconnectedOrigin = savedOrigin;
        localStorage.setItem(sessionKey, JSON.stringify({ ...previous, origin: savedOrigin, writer: state.writer }));
        operationalRouting.clear();
        return;
      }
    }
    reconnectedOrigin = savedOrigin;
    clearDesktopStoreSession();
  } finally {
    release();
  }
}


let pairing;
export async function pairDesktopStoreSession({ restaurantId, token, email, senha, reactivate = false }) {
  restaurantId = String(restaurantId);
  const local = getDesktopStoreOrigin();
  const role = window.movyoInstall?.role;
  if (!local || local === API_ORIGIN || navigator.onLine === false || usesRetailStore()) return;
  const reactivationKey = `movyoReactivation:${restaurantId}`;
  if (reactivate && role === "server") localStorage.setItem(reactivationKey,"1");
  let requested = role === "server" && localStorage.getItem(reactivationKey)==="1";
  let previous;
  try { previous = JSON.parse(localStorage.getItem(sessionKey)); } catch {}
  if (role !== "server" && !requested && previous?.restaurantId === restaurantId && previous.origin === local && previous.token) return;
  if (pairing) return pairing;
  pairing = (async () => {
    const headers = { Authorization: bearer(token) };
    let state = await probe(API_ORIGIN, token);
    if (role === 'server' && state.status === 404) {
      const availability = await probe(API_ORIGIN, token, '/api/operacao/vinculo/disponibilidade?ingressProtocol=2');
      if (availability.status !== 200 || availability.data?.automatic !== true) return;
    }
    if (shouldReactivateStore(role,restaurantId,state)) {
      requested = true;
    }
    if (state.status === 200 && state.data?.holder === 'cloud' && !requested) return;
    if (!requested && state.status === 200 && state.data?.side === "cloud" && state.data.restaurantId === restaurantId && state.data?.holder === previous?.writer &&
        previous?.restaurantId === restaurantId && previous.origin === local && previous.token) return;
    if (role === 'server' && [200, 404].includes(state.status)) {
      const enrollment = await transport.post(local + '/api/operacao/vinculo-local/vincular', { restaurantId, reactivate: requested && state.data?.holder === 'cloud' }, { headers, timeout: 300000 }).catch(error => {
        if (!requested && state.status === 200 && error.response?.status === 404) return { data: {} };
        throw error;
      });
      if (enrollment.data.restart) await new Promise(resolve => setTimeout(resolve, 2500));
      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const ready = await probe(local, token, '/api/ready');
        if (ready.status === 200) break;
      }
      state = await probe(API_ORIGIN, token);
    }
    if (state.status !== 200 || state.data?.side !== 'cloud' || state.data?.restaurantId !== restaurantId) return;
    if (state.data.storeOrigin && state.data.storeOrigin !== local && role !== 'server' &&
        !window.movyoInstall?.localOverride && !reconnectedOrigin) return;
    let payload;
    try {
      const result = await transport.post(local + '/api/operacao/vinculo-local/sessao', { restaurantId }, { headers });
      payload = result.data.session;
    } catch (error) {
      if (error.response?.status !== 404 || !email || !senha) throw error;
      payload = (await transport.post(local + '/api/restaurantes/login', { email, senha })).data;
    }
    const matched = matchedStoreSession(local, { restaurantId }, payload);
    if (!matched) return;
    const server = await probe(local, matched.token);
    if (server.status === 200 && server.data?.side === 'store' && server.data?.restaurantId === restaurantId &&
        server.data?.writer === state.data.writer && server.data?.holder === state.data.holder &&
        server.data?.generation === state.data.generation && localStorage.getItem('_id') === restaurantId) {
      localStorage.setItem(sessionKey, JSON.stringify({ ...matched, writer: server.data.writer }));
      operationalRouting.clear();
      sessionStorage.removeItem('movyoOperationalLinkError');
      if (server.data.holder === server.data.writer) localStorage.removeItem(reactivationKey);
    }
  })().catch(error => {
    sessionStorage.setItem('movyoOperationalLinkError', error.response?.data?.mensagem || 'Vínculo local pendente. Confira a conexão com o servidor.');
    throw error;
  }).finally(() => { pairing = null; });
  return pairing;
}
