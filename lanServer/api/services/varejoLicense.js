const fs = require('node:fs');
const { createCipheriv, createDecipheriv, createHash, randomBytes } = require('node:crypto');
const { getBusinessSegment } = require('../utils/businessSegment');
const { getRestaurantAccessDecision } = require('../utils/restaurantAccessPolicy');
const { licenseDeadline, licenseExpiration } = require('../utils/localLicensePolicy');

const retryDelay = 5 * 60 * 1000;
const cloud = 'https://api.movyo.delivery/api/restaurantes';
const unavailable = 'LICENCA_VAREJO_PENDENTE';
const messages = {
  [unavailable]: 'O servidor da loja precisa validar a licença pela internet.',
  LICENCA_VENCIDA: 'A licença do varejo venceu.',
  RESTAURANTE_BLOQUEADO: 'O acesso do varejo está bloqueado.',
  LICENCA_FINANCEIRA_BLOQUEADA: 'A assinatura está bloqueada.',
};
const deny = (code = unavailable, status = 403) => Object.assign(new Error(messages[code] || messages[unavailable]), { code, status });

function persistedState(file, secret) {
  const key = createHash('sha256').update('mv-varejo-licenca\0').update(secret).digest();
  return {
    load() {
      try {
        const [iv, tag, payload] = fs.readFileSync(file, 'utf8').split('.').map((piece) => Buffer.from(piece, 'base64'));
        const cipher = createDecipheriv('aes-256-gcm', key, iv);
        cipher.setAuthTag(tag);
        return JSON.parse(Buffer.concat([cipher.update(payload), cipher.final()]).toString());
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('Não foi possível ler a licença do varejo.');
        return null;
      }
    },
    save(state) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const payload = Buffer.concat([cipher.update(JSON.stringify(state)), cipher.final()]);
      const pending = `${file}.${process.pid}.${iv.toString('hex')}.new`;
      try {
        fs.writeFileSync(pending, [iv, cipher.getAuthTag(), payload].map((part) => part.toString('base64')).join('.'), {
          flag: 'wx', mode: 0o600,
        });
        fs.renameSync(pending, file);
      } finally {
        fs.rmSync(pending, { force: true });
      }
    },
  };
}


function createRetailLicense({ stateStore, fetch, now = Date.now }) {
  let current = stateStore.load();
  let task;
  let nextCheck = 0;
  let nextActivation = 0;

  async function request(path, { body, token } = {}) {
    const response = await fetch(cloud + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    return { status: response.status, data };
  }

  function save(record) {
    stateStore.save(record);
    current = record;
  }

  function profileOf(data, expectedId) {
    const profile = data?.restaurante || data;
    const id = String(profile?._id || profile?.id || '');
    if (!/^[0-9a-f]{24}$/.test(id) || (expectedId && id !== expectedId) ||
        getBusinessSegment(profile?.segmento) === 'restaurante' || profile?.perfil !== 'administrador') {
      throw deny();
    }
    return { profile, id };
  }

  function recordFrom(profile, id, tokens) {
    const checkedAt = now();
    const expiresAt = licenseExpiration(profile);
    const decision = getRestaurantAccessDecision(profile, new Date(checkedAt));
    if (decision.blocked) throw deny(decision.code);
    if (expiresAt !== null && expiresAt <= checkedAt) throw deny('LICENCA_VENCIDA');
    return {
      restaurantId: id, tokens, checkedAt, expiresAt,
      deadline: licenseDeadline(checkedAt, expiresAt), reason: null,
    };
  }

  function blocking(result) {
    const code = result?.data?.code;
    return result.status === 403 && Object.hasOwn(messages, code) ? code : null;
  }

  function assertValid(id) {
    if (!current || current.restaurantId !== String(id)) throw deny();
    if (current.reason) throw deny(current.reason);
    const nowMs = now();
    if (current.expiresAt !== null && nowMs >= current.expiresAt) throw deny('LICENCA_VENCIDA');
    const deadline = licenseDeadline(current.checkedAt, current.expiresAt);
    if (nowMs < current.checkedAt || nowMs >= deadline) throw deny();
    return { checkedAt: current.checkedAt, deadline, expiresAt:current.expiresAt };
  }

  async function activate(email, senha, provision) {
    if (task) throw deny(unavailable, 409);
    // Activation remains a first-use or recovery operation.
    if (current) {
      try { return assertValid(current.restaurantId); }
      catch (error) { if (!error.status) throw error; }
    }
    if (now() < nextActivation) throw deny(unavailable, 429);
    nextActivation = now() + 5000;
    task = (async () => {
      const result = await request('/login', { body: { email, senha } });
      if (result.status !== 200) throw deny(blocking(result) || unavailable, result.status === 401 ? 401 : 403);
      const { profile, id } = profileOf(result.data, current?.restaurantId);
      const { token, refreshToken } = result.data;
      if (!token || !refreshToken) throw deny();
      const record = recordFrom(profile, id, { token, refreshToken });
      await provision(id, profile, senha);
      save(record);
      return assertValid(id);
    })();
    try { return await task; }
    finally { task = null; }
  }

  async function tick() {
    if (!current || task || now() < nextCheck ||
        (!current.reason && now() >= current.checkedAt && now() < licenseDeadline(current.checkedAt, current.expiresAt))) return;
    nextCheck = now() + retryDelay;
    task = (async () => {
      const { restaurantId, tokens } = current;
      let credentials = tokens;
      let result = await request('/me', { token: credentials.token });
      if (result.status === 401) {
        const renewal = await request('/refresh', { body: { refreshToken: credentials.refreshToken } });
        if (renewal.status !== 200) {
          if (blocking(renewal)) save({ ...current, reason: blocking(renewal), checkedAt: now() });
          return;
        }
        credentials = { token: renewal.data.token, refreshToken: renewal.data.refreshToken };
        if (!credentials.token || !credentials.refreshToken) return;
        save({ ...current, tokens: credentials });
        result = await request('/me', { token: credentials.token });
      }
      if (blocking(result)) {
        save({ ...current, reason: blocking(result), checkedAt: now() });
        return;
      }
      if (result.status !== 200) return;
      const { profile, id } = profileOf(result.data, restaurantId);
      try { save(recordFrom(profile, id, credentials)); }
      catch (error) {
        if (!error.status) throw error;
        save({ ...current, reason: error.code, checkedAt: now() });
      }
    })();
    try { await task; }
    catch (error) {
      if (!error.status && !(error instanceof TypeError) && error.name !== 'TimeoutError') {
        console.error('Falha na validação do varejo:', error.code || error.name);
      }
    } finally { task = null; }
  }

  return { assertValid, activate, tick };
}

const retailLicense = process.env.MOVYO_RETAIL_LICENSE_FILE && process.env.JWT_SECRET
  ? createRetailLicense({
      stateStore: persistedState(process.env.MOVYO_RETAIL_LICENSE_FILE, process.env.JWT_SECRET),
      fetch: (...args) => globalThis.fetch(...args),
    })
  : null;

module.exports = { createRetailLicense, persistedState, retailLicense };
