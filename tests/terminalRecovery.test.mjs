import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { discoverReplacement, requestServer, validateProof } from "../terminalRecovery.cjs";
import { openServerIdentity } from "../lanSetup/server-identity.cjs";

const makeIdentity = () => generateKeyPairSync("ed25519");
const prove = (keys, nonce) => ({
  key: keys.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  signature: sign(null, Buffer.from("movyo-lan-v1:" + nonce), keys.privateKey).toString("base64"),
});

test("aceita uma prova nova do mesmo servidor e rejeita sua reutilização", () => {
  const keys = makeIdentity();
  const proof = prove(keys, "primeiro");
  assert.match(validateProof(proof, "primeiro"), /^[a-f0-9]{64}$/);
  assert.throws(() => validateProof(proof, "segundo"));
});

test("a identidade persistida permanece a mesma após reiniciar o HTTPS", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "movyo-identidade-"));
  try {
    const filename = path.join(directory, "key.pem");
    const first = openServerIdentity(filename);
    assert.equal(first("inválido"), undefined);
    const a = "1".repeat(32);
    const b = "2".repeat(32);
    assert.equal(validateProof(first(a), a), validateProof(openServerIdentity(filename)(b), b));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("procura ao perder o IP anterior e ignora um servidor diferente", async () => {
  const own = makeIdentity();
  const other = makeIdentity();
  const previous = "https://192.168.1.6:17633";
  const replacement = "https://192.168.1.9:17633";
  const impostor = "https://192.168.1.10:17633";
  const fingerprint = validateProof(prove(own, "pair"), "pair");
  const probe = (origin) => requestServer(origin, async (address, options) => {
    assert.equal(options.redirect, "error");
    const url = new URL(address);
    if (origin === previous) throw new Error("DHCP changed");
    return Response.json({
      service: "movyo-api", database: "ready",
      lanProof: prove(origin === replacement ? own : other, url.searchParams.get("movyoChallenge")),
    });
  });
  let searches = 0;
  const discover = async () => {
    searches++;
    return [{ origin: impostor }, { origin: replacement }];
  };
  assert.deepEqual(await discoverReplacement({ origin: previous, fingerprint, probe, discover }), { status: "found", origin: replacement });
  assert.equal(searches, 1);
  assert.deepEqual(await discoverReplacement({ origin: replacement, fingerprint, probe, discover }), { status: "online", fingerprint });
  assert.equal(searches, 1);
  assert.deepEqual(await discoverReplacement({
    origin: previous, fingerprint, probe, discover: async () => [{ origin: impostor }],
  }), { status: "offline" });
});
