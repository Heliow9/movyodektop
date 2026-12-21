async function readInstallationDiagnostics({ role, apiOrigin }, fetchReady) {
  const local = role === "server" || role === "terminal";
  const result = {
    role, apiOrigin,
    localApi: local ? "offline" : "not-configured",
    database: "unknown",
    databaseInfo: null,
  };
  if (!local || !apiOrigin) return result;

  try {
    const response = await fetchReady(apiOrigin + "/api/ready", {
      redirect: "error", credentials: "omit", signal: AbortSignal.timeout(2500),
    });
    if (!response.ok && response.status !== 503) return result;
    const health = await response.json();
    if (health?.service !== "movyo-api") return result;
    result.localApi = "online";
    if (health.database === "ready" || health.database === "unavailable") {
      result.database = health.database;
    }
    const { engine, version } = health.databaseInfo || {};
    if (result.database === "ready" && ["MySQL", "MariaDB"].includes(engine) &&
        typeof version === "string" && /^[a-z0-9._+\-]{1,80}$/i.test(version)) {
      result.databaseInfo = { engine, version };
    }
  } catch {
    // A API local pode estar desligada, ainda iniciando ou com HTTPS inválido.
  }
  return result;
}

module.exports = { readInstallationDiagnostics };
