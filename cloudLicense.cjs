const CLOUD = "https://api.movyo.delivery/api/restaurantes";
const unavailable = { status: "unavailable" };

function createCloudLicense({ fetch, get, set }) {
  const active = new Map();
  let logoutGeneration = 0;
  async function request(path, method, body, token) {
    const response = await fetch(CLOUD + path, {
      method, redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/json", ...(body && { "Content-Type": "application/json" }),
        ...(token && { Authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    return { http: response.status, data };
  }
  function blocked(result) {
    const { code, codigo } = result.data || {};
    const reason = code || codigo;
    if (["LICENCA_VENCIDA", "RESTAURANTE_BLOQUEADO", "LICENCA_FINANCEIRA_BLOQUEADA"].includes(reason)) return { status: "blocked", reason };
    return null;
  }
  function restaurant(result, id) {
    const record = result.data?.restaurante || result.data;
    const actual = record?._id ?? record?.id ?? record?.restauranteId;
    return result.http === 200 && String(actual) === id ? { status: "valid", restaurante: record } : unavailable;
  }
  async function fetchLicense(token) {
    const result = await request("/licenca/local", "GET", null, token);
    return result.http === 404 ? request("/me", "GET", null, token) : result;
  }
  async function enroll(id, email, senha) {
    if (typeof id !== "string" || !id || typeof email !== "string" || typeof senha !== "string") return unavailable;
    const generation = logoutGeneration;
    try {
      const login = await request("/login", "POST", { email, senha });
      const { token, refreshToken } = login.data || {};
      if (login.http !== 200 || !token || !refreshToken) return blocked(login) || unavailable;
      const profile = await fetchLicense(token);
      const entitlement = blocked(profile) || restaurant(profile, id);
      if (generation !== logoutGeneration) return unavailable;
      if (entitlement.status === "valid") set(id, { token, refreshToken });
      return entitlement;
    } catch { return unavailable; }
  }
  async function verify(id, generation) {
    try {
      let auth = get(id);
      if (!auth?.token) return unavailable;
      let profile = await fetchLicense(auth.token);
      if (profile.http === 401 && !blocked(profile) && auth.refreshToken) {
        const renewed = await request("/refresh", "POST", { refreshToken: auth.refreshToken });
        if (renewed.http !== 200) return blocked(renewed) || unavailable;
        const { token, refreshToken } = renewed.data || {};
        if (!token || !refreshToken || generation !== logoutGeneration) return unavailable;
        auth = { token, refreshToken };
        set(id, auth);
        profile = await fetchLicense(auth.token);
      }
      return generation === logoutGeneration ? blocked(profile) || restaurant(profile, id) : unavailable;
    } catch { return unavailable; }
  }
  function validate(id) {
    if (!active.has(id)) {
      const pending = verify(id, logoutGeneration).finally(() => {
        if (active.get(id) === pending) active.delete(id);
      });
      active.set(id, pending);
    }
    return active.get(id);
  }
  function invalidate() {
    logoutGeneration++;
    active.clear();
  }
  return { enroll, validate, invalidate };
}

module.exports = { createCloudLicense };
