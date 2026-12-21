const { createHash, createPublicKey, randomBytes, verify } = require("node:crypto");

function validateProof(proof, nonce) {
  if (typeof proof?.key !== "string" || typeof proof.signature !== "string" ||
      proof.key.length !== 60 || proof.signature.length !== 88) throw new Error("Identidade inválida.");
  const key = Buffer.from(proof.key, "base64");
  const signature = Buffer.from(proof.signature, "base64");
  const publicKey = createPublicKey({ key, format: "der", type: "spki" });
  if (publicKey.asymmetricKeyType !== "ed25519" ||
      !verify(null, Buffer.from("movyo-lan-v1:" + nonce), publicKey, signature)) {
    throw new Error("Identidade inválida.");
  }
  return createHash("sha256").update(key).digest("hex");
}

async function requestServer(origin, fetchReady) {
  const url = new URL("/api/ready", origin);
  const nonce = randomBytes(16).toString("hex");
  url.searchParams.set("movyoChallenge", nonce);
  const response = await fetchReady(url.href, {
    redirect: "error", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(3000),
  });
  const state = response.ok && await response.json();
  if (state?.service !== "movyo-api" || state.database !== "ready") throw new Error("Servidor indisponível.");
  return state.lanProof ? validateProof(state.lanProof, nonce) : null;
}

async function discoverReplacement({ origin, fingerprint, probe, discover }) {
  const actual = await probe(origin).catch(() => undefined);
  if (actual !== undefined && (!fingerprint || fingerprint === actual)) {
    return { status: "online", fingerprint: actual };
  }
  if (!fingerprint) return { status: "offline" };
  const servers = await discover();
  const candidates = [...new Set(servers.map((server) => server.origin))].filter((candidate) => candidate !== origin).slice(0, 24);
  const checks = await Promise.all(candidates.map(async (candidate) =>
    (await probe(candidate).catch(() => null)) === fingerprint ? candidate : null));
  const found = checks.find(Boolean);
  return found ? { status: "found", origin: found } : { status: "offline" };
}

module.exports = { discoverReplacement, requestServer, validateProof };
