function readInstallationConfig(text) {
  const { role, apiOrigin, business, terminalId } = JSON.parse(text);
  if (role === "cloud") return { role, apiOrigin: "" };
  if (!["server", "terminal"].includes(role)) throw new Error("Modo de instalação inválido.");
  const url = new URL(apiOrigin);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Informe apenas o endereço da API, sem caminho ou credenciais.");
  }
  if (role === "server" &&
      (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new Error("A API do servidor deve estar neste computador.");
  }
  if (role === "terminal" && url.protocol !== "https:") {
    throw new Error("O endereço do servidor para um terminal deve usar HTTPS.");
  }
  return { role, apiOrigin: url.origin, ...(business === "varejo" && {
    business,
    ...(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(terminalId) && { terminalId }),
  }) };
}

module.exports = { readInstallationConfig };
