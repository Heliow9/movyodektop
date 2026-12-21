import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import test from "node:test";
import { discoverServers, startDiscoveryResponder } from "../lanSetup/discovery.cjs";

test("o servidor responde apenas a consultas Movyo válidas e devolve o identificador da busca", async () => {
  const server = startDiscoveryResponder({ address: "127.0.0.1", port: 0, name: "CAIXA-LOJA" });
  const client = createSocket("udp4");
  try {
    await once(server, "listening");
    const port = server.address().port;
    const nonce = "f".repeat(32);
    const messages = [];
    client.on("message", (data) => messages.push(data.toString()));
    client.send("outro-servico " + nonce, port, "127.0.0.1");
    client.send("MOVYO_DISCOVER_V1 " + nonce, port, "127.0.0.1");
    await once(client, "message", { signal: AbortSignal.timeout(1500) });
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.deepEqual(messages, ["MOVYO_SERVER_V1 " + nonce + " CAIXA-LOJA"]);
  } finally {
    client.close();
    server.close();
  }
});

test("o terminal lista um endereço HTTPS por servidor descoberto", async () => {
  const server = startDiscoveryResponder({ address: "127.0.0.1", port: 0, name: "MOVYO-LOJA" });
  try {
    await once(server, "listening");
    const servers = await discoverServers({
      destinations: ["127.0.0.1", "127.0.0.1"], targetPort: server.address().port, timeout: 350,
    });
    assert.deepEqual(servers, [{ name: "MOVYO-LOJA", origin: "https://127.0.0.1:17633" }]);
  } finally {
    server.close();
  }
});
