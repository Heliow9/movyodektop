import assert from "node:assert/strict";
import test from "node:test";
import * as offline from "../src/utils/offlineOrderCache.mjs";

test("pedidos e catálogo continuam disponíveis para a conta certa após reiniciar", () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (key) => store.get(key), setItem: (key, value) => store.set(key, value) };
  offline.saveOrderSnapshot("loja-a", "pedidos", [{ id: "123" }]);
  offline.saveOrderSnapshot("loja-a", "catalogo", [{ id: "produto" }]);
  assert.deepEqual(offline.readOrderSnapshot("loja-a", "pedidos").items, [{ id: "123" }]);
  assert.deepEqual(offline.readOrderSnapshot("loja-a", "catalogo").items, [{ id: "produto" }]);
  assert.equal(offline.readOrderSnapshot("loja-b", "pedidos"), null);
});
