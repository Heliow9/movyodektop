import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

// Supply Vite's environment when exercising the renderer module in Node.
const guard = await readFile(new URL("../src/utils/licenseGuard.js", import.meta.url), "utf8");
const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const source = await readFile(new URL("../src/utils/offlineLicense.js", import.meta.url), "utf8");
const { saveValidLicense, getOfflineGrace, clearLicenseCache } = await import(moduleUrl(
  source.replaceAll("import.meta.env", "({ VITE_OFFLINE_GRACE_HOURS: 24 })")
    .replace(/(['"])\.\/licenseGuard(?:\.js)?\1/g, JSON.stringify(moduleUrl(guard)))
));

test("sessão salva abre offline só para o mesmo restaurante até o penúltimo dia", (t) => {
  const data = new Map([["_id", "loja-a"]]);
  t.mock.method(Date, "now", () => now);
  const start = new Date(2026, 11, 6, 8).getTime();
  let now = start;
  globalThis.localStorage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
  saveValidLicense({ _id: "loja-a", dataFimPlano: "2026-12-08" });
  assert.equal(getOfflineGrace("loja-a").allowed, true);
  assert.equal(getOfflineGrace("loja-b").allowed, false);
  now = start - 1;
  assert.equal(getOfflineGrace("loja-a").allowed, false);
  now = Date.parse("2026-12-08T02:59:59.999Z");
  assert.equal(getOfflineGrace("loja-a").allowed, true);
  now++;
  assert.equal(getOfflineGrace("loja-a").allowed, false);
  now = start;
  clearLicenseCache();
  assert.equal(getOfflineGrace("loja-a").allowed, false);
});

test("vencimento do plano à meia-noite encurta a janela offline", (t) => {
  const data = new Map();
  let now = new Date(2026, 11, 6, 23).getTime();
  t.mock.method(Date, "now", () => now);
  globalThis.localStorage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
  saveValidLicense({ _id: "loja-a", dataVencimentoPlano: "2026-12-06" });
  now = new Date(2026, 11, 6, 23, 59, 59, 999).getTime();
  assert.equal(getOfflineGrace("loja-a").remainingMs, 1);
  now++;
  assert.equal(getOfflineGrace("loja-a").allowed, false);
});

test("aceita o prazo confirmado pela API externa e exige nova validação na data do vencimento", (t) => {
  let now = Date.parse("2026-12-17T12:00:00Z");
  t.mock.method(Date, "now", () => now);
  const data = new Map();
  globalThis.localStorage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
  const deadline = Date.parse("2026-12-22T03:00:00Z");
  assert.ok(saveValidLicense({ _id:"loja-a", validacaoLocal:{ checkedAt:now, expiresAt:deadline+86400000, deadline } }));
  now = deadline - 1;
  assert.equal(getOfflineGrace("loja-a").allowed,true);
  now++;
  assert.equal(getOfflineGrace("loja-a").allowed,false);
});

test("aceita pequena diferença do relógio sem estender a validade do servidor", (t) => {
  let now = Date.parse("2026-12-17T12:00:00Z");
  t.mock.method(Date, "now", () => now);
  const data = new Map();
  globalThis.localStorage = { getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key) };
  const deadline=Date.parse("2026-12-22T03:00:00Z");
  assert.ok(saveValidLicense({_id:"loja-a",validacaoLocal:{checkedAt:now+3000,expiresAt:deadline+86400000,deadline}}));
  assert.equal(getOfflineGrace("loja-a").deadline,deadline-3000);
  now=deadline-3000;
  assert.equal(getOfflineGrace("loja-a").allowed,false);
});
