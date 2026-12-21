import test from "node:test";
import assert from "node:assert/strict";
import { readInstallationConfig } from "../installationConfig.cjs";

test("configuração de terminal seleciona o servidor HTTPS da loja", () => {
  assert.equal(readInstallationConfig('{"role":"terminal","apiOrigin":"https://movyo.loja.test:17630/"}').apiOrigin,
    "https://movyo.loja.test:17630");
});

test("servidor acessa a API somente pelo loopback e configuração inválida não passa", () => {
  assert.equal(readInstallationConfig('{"role":"server","apiOrigin":"http://127.0.0.1:17630"}').role, "server");
  assert.throws(() => readInstallationConfig('{"role":"server","apiOrigin":"http://192.168.1.10:17630"}'));
  assert.throws(() => readInstallationConfig('{"role":"terminal","apiOrigin":"https://user:pass@loja.test/"}'));
  assert.throws(() => readInstallationConfig('{"role":"terminal","apiOrigin":"http://192.168.1.10:17630"}'));
});
