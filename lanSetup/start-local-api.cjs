const path = require("node:path");
const fs = require("node:fs");
const configPath = path.resolve(process.argv[2]);
const root = path.resolve(process.argv[3]);
const state = path.dirname(configPath);
const config = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
const hubDirectory = path.join(root, "..", "hub-web");
if (config.tls) process.env.MOVYO_LAN_HUB_DIRECTORY = hubDirectory;
Object.assign(process.env, {
  NODE_ENV: "production", PORT: "17630", MOVYO_BIND_HOST: "127.0.0.1", MYSQL_HOST: "127.0.0.1",
  MYSQL_PORT: "33407", MYSQL_USER: "movyo_local", MYSQL_PASSWORD: config.dbPassword,
  MYSQL_DATABASE: "movyo_local", JWT_SECRET: config.jwtSecret, TRUST_PROXY_HOPS: "0",
  MOVYO_LAN_DIAGNOSTICS: "1",
  MOVYO_RETAIL_LICENSE_FILE: path.join(state, "varejo-license.enc"),
  IFOOD_ENABLE_POLLING: "false", CORS_ORIGINS: ["null", config.terminalOrigin].filter(Boolean).join(","),
});
const syncConfigPath = path.join(state, "operation-sync.json");
process.env.MOVYO_LAN_SYNC_CONFIG = syncConfigPath;
const operationSync = fs.existsSync(syncConfigPath) ? JSON.parse(fs.readFileSync(syncConfigPath, "utf8")) : config.operationSync;
if (operationSync) {
  process.env.MOVYO_OPERATION_SYNC_STORE = JSON.stringify(operationSync);
  process.env.DISABLE_AUTO_CANCEL_VITRINE = "true";
}
if (config.tls) {
  Object.assign(process.env, {
    MOVYO_TLS_PFX: path.join(state, "lan-server.pfx"),
    MOVYO_TLS_PASSPHRASE: config.tls.passphrase,
    MOVYO_TLS_HOST: config.tls.address,
    MOVYO_TLS_PORT: "17633",
  });
}
process.chdir(state);
const api = require(path.join(root, "index.js"));
if (config.tls?.address && api.lanTls) {
  try {
    api.setLanProof(require("./server-identity.cjs").openServerIdentity(path.join(state, "lan-identity.pem")));
  } catch (error) {
    console.error("Identidade Movyo indisponível:", error.code || error.name);
  }
  api.lanTls.once("listening", () => {
    const discovery = require("./discovery.cjs").startDiscoveryResponder();
    discovery.on("error", (error) => {
      console.error("Descoberta Movyo indisponível:", error.message);
      try { discovery.close(); } catch {}
    });
    discovery.unref();
    api.lanTls.once("close", () => { try { discovery.close(); } catch {} });
  });
}
