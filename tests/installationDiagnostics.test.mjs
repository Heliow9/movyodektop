import assert from "node:assert/strict";
import test from "node:test";
import { readInstallationDiagnostics } from "../installationDiagnostics.cjs";

test("Servidor e Terminal consultam a API local e exibem apenas os dados do banco", async () => {
  for (const [role, apiOrigin] of [
    ["server", "http://127.0.0.1:17630"],
    ["terminal", "https://192.168.1.6:17633"],
  ]) {
    const result = await readInstallationDiagnostics({ role, apiOrigin }, async (url, options) => {
      assert.equal(url, apiOrigin + "/api/ready");
      assert.equal(options.redirect, "error");
      return Response.json({
        service: "movyo-api", database: "ready",
        databaseInfo: { engine: "MySQL", version: "8.4.13", password: "não expor" },
      });
    });
    assert.deepEqual(result, { role, apiOrigin, localApi: "online", database: "ready", databaseInfo: { engine: "MySQL", version: "8.4.13" } });
  }
});

test("separa banco indisponível, API antiga, terminal desconectado e modo Nuvem", async () => {
  const terminal = { role: "terminal", apiOrigin: "https://192.168.1.6:17633" };
  const old = await readInstallationDiagnostics(terminal, async () => Response.json({ service: "movyo-api", database: "ready" }));
  assert.equal(old.database, "ready");
  assert.equal(old.databaseInfo, null);
  const dbDown = await readInstallationDiagnostics(terminal, async () =>
    Response.json({ service: "movyo-api", database: "unavailable" }, { status: 503 }));
  assert.equal(dbDown.localApi, "online");
  assert.equal(dbDown.database, "unavailable");
  const offline = await readInstallationDiagnostics(terminal, async () => { throw new Error("offline"); });
  assert.equal(offline.localApi, "offline");
  assert.equal(offline.database, "unknown");
  const cloud = await readInstallationDiagnostics({ role: "cloud", apiOrigin: "" }, () => assert.fail("sem consulta local"));
  assert.equal(cloud.localApi, "not-configured");
});
