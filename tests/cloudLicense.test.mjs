import test from "node:test";
import assert from "node:assert/strict";
import { createCloudLicense } from "../cloudLicense.cjs";

test("só renova via HTTPS oficial com a conta do restaurante", async () => {
  const calls = [];
  const storage = new Map();
  const cloud = createCloudLicense({
    fetch: async (url, options) => {
      calls.push([url, options.method]);
      return new Response(JSON.stringify(url.endsWith("/login") ? {
        token: "access", refreshToken: "refresh", restaurante: { _id: "loja-a" },
      } : { _id: "loja-a", dataFimPlano: "2026-12-30" }), { status: 200 });
    },
    get: (key) => storage.get(key), set: (key, value) => storage.set(key, value),
  });
  assert.equal((await cloud.enroll("loja-a", "loja@example.invalid", "fixture")).restaurante._id, "loja-a");
  assert.equal((await cloud.validate("loja-a")).restaurante._id, "loja-a");
  assert.equal((await cloud.validate("loja-b")).status, "unavailable");
  assert.deepEqual(calls, [
    ["https://api.movyo.delivery/api/restaurantes/login", "POST"],
    ["https://api.movyo.delivery/api/restaurantes/licenca/local", "GET"],
    ["https://api.movyo.delivery/api/restaurantes/licenca/local", "GET"],
  ]);
});

test("queda da internet não produz uma validação nova, mesmo com sessão local", async () => {
  const cloud = createCloudLicense({
    fetch: async () => { throw new TypeError("Offline"); },
    get: () => ({ token: "access", refreshToken: "refresh" }), set: () => assert.fail("Sessão não deve ser regravada"),
  });
  assert.deepEqual(await cloud.validate("loja-a"), { status: "unavailable" });
});
