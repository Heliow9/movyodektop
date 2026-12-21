"use strict";

const fs = require("fs");
const path = require("path");
const { createServer } = require("http");
const { Server } = require("socket.io");

const gerarTextoEntregaA = require("./layouts/layoutEntregaA");
const gerarTextoEntregaB = require("./layouts/layoutEntregaB");
const gerarTextoCozinhaA = require("./layouts/layoutCozinhaA");
const gerarTextoBalcaoA = require("./layouts/layoutBalcaoA");
const gerarCupomVarejo = require("./layouts/layoutVarejoCupom");
const layoutRegistry = require("./layoutRegistry");

const SERVICE_VERSION = "3.2.0";
const PORT = Number(process.env.MOVYO_PORT || 9100);
const HOST = "127.0.0.1";
const CLIENT_TOKEN = String(process.env.MOVYO_PRINT_TOKEN || "movyo-desktop-local-v3");
const LOG_PATH = path.join(__dirname, "log.txt");
const completedJobs = new Map();
const inFlightJobs = new Map();
const JOB_TTL_MS = 15 * 60 * 1000;

function log(message, error) {
  const line = `[${new Date().toISOString()}] ${message}${error ? ` | ${error?.stack || error?.message || String(error)}` : ""}\n`;
  try {
    fs.appendFileSync(LOG_PATH, line, "utf8");
  } catch (_) {
    // O serviço nunca deve cair apenas porque o log não pôde ser escrito.
  }
}

let printer;
try {
  printer = require("@thiagoelg/node-printer");
  log(`BOOT: Movyo Printer Service v${SERVICE_VERSION}`);
} catch (error) {
  log("FATAL: não foi possível carregar o driver de impressão", error);
  process.exit(10);
}

process.on("uncaughtException", (error) => {
  log("FATAL: uncaughtException", error);
  process.exit(20);
});
process.on("unhandledRejection", (error) => {
  log("FATAL: unhandledRejection", error);
  process.exit(21);
});

function safeGetPrinters() {
  try {
    return printer.getPrinters?.() || [];
  } catch (error) {
    log("WARN: getPrinters falhou", error);
    return [];
  }
}

function safeDefaultPrinter() {
  try {
    return printer.getDefaultPrinterName?.() || null;
  } catch (error) {
    log("WARN: getDefaultPrinterName falhou", error);
    return null;
  }
}

function resolveLayout(layout) {
  if (layout === "entregaA") return gerarTextoEntregaA;
  if (layout === "entregaB") return gerarTextoEntregaB;
  if (layout === "balcaoA") return gerarTextoBalcaoA;
  if (layout === "varejoCupom") return gerarCupomVarejo;
  if (layout === "cozinhaA" || layout === "cozinha") return gerarTextoCozinhaA;
  return null;
}

function normalizePrintSettings(settings = {}) {
  const columns = Number(settings.columns);
  const feedLines = Number(settings.feedLines);
  return {
    ...settings,
    columns: Number.isFinite(columns) && columns > 0 ? columns : 48,
    feedLines: Number.isFinite(feedLines) && feedLines >= 0 ? feedLines : 3,
    cutMode: settings.cutMode || "full",
    encoding: settings.encoding || "win1252",
  };
}

function numericValue(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const normalized = String(value ?? "")
    .trim()
    .replace(/[^\d,.-]/g, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function validPrintItems(data = {}) {
  return (Array.isArray(data.itens) ? data.itens : []).filter((item) =>
    String(item?.nome || item?.titulo || item?.descricao || item?.produto || "").trim()
  );
}

function financialTotal(data = {}) {
  const direct = numericValue(data.valorTotal ?? data.total ?? data.valor);
  if (direct > 0) return direct;
  return validPrintItems(data).reduce((total, item) => {
    const itemTotal = numericValue(item.precoTotal ?? item.total ?? item.valorTotal);
    if (itemTotal > 0) return total + itemTotal;
    return total + numericValue(item.precoUnitario ?? item.preco ?? item.valorUnitario)
      * Math.max(1, numericValue(item.quantidade ?? item.qtd ?? 1));
  }, 0);
}

function ensurePrinterName(name) {
  const target = name || safeDefaultPrinter();
  if (!target) throw new Error("Nenhuma impressora foi selecionada e o Windows não possui impressora padrão.");
  const printers = safeGetPrinters();
  const selected = printers.find((item) => item?.name === target);
  if (!selected) throw new Error(`A impressora '${target}' não está disponível no Windows.`);
  return { target, selected };
}

function cleanupJobCache() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [key, value] of completedJobs.entries()) {
    if (Number(value.completedAt || 0) < cutoff) completedJobs.delete(key);
  }
}

function printDirect({ buffer, target }) {
  return new Promise((resolve, reject) => {
    printer.printDirect({
      data: buffer,
      printer: target,
      type: "RAW",
      success: (jobID) => resolve(jobID),
      error: (error) => reject(error),
    });
  });
}

async function executePrintJob(payload = {}) {
  const layout = String(payload.layout || "");
  const data = payload.dados || payload.pedido || payload.data;
  const printerName = payload.nomeImpressora || payload.printerName || payload.impressora;
  const settings = normalizePrintSettings(payload.printSettings || payload.settings || {});
  const jobKey = String(payload.jobKey || "");

  if (!layout) throw new Error("Layout não informado.");
  if (!data) throw new Error("Dados do pedido não informados.");
  const layoutFn = resolveLayout(layout);
  if (!layoutFn) throw new Error(`Layout não reconhecido: ${layout}`);
  if (!validPrintItems(data).length) {
    throw new Error("Impressão bloqueada: pedido sem itens válidos.");
  }
  const productionLayout = layout === "cozinhaA" || layout === "cozinha";
  if (!productionLayout && financialTotal(data) <= 0) {
    throw new Error("Impressão bloqueada: pedido sem valores válidos.");
  }

  cleanupJobCache();
  if (jobKey && completedJobs.has(jobKey)) {
    return { ...completedJobs.get(jobKey), duplicate: true };
  }
  if (jobKey && inFlightJobs.has(jobKey)) return inFlightJobs.get(jobKey);

  const promise = (async () => {
    const { target } = ensurePrinterName(printerName);
    let buffer = layoutFn(data, settings);
    if (typeof buffer === "string") buffer = Buffer.from(buffer, "utf8");
    if (!Buffer.isBuffer(buffer)) throw new Error("O layout não retornou dados imprimíveis.");

    log(`PRINT: key=${jobKey || "-"} layout=${layout} printer=${target} bytes=${buffer.length}`);
    const jobID = await printDirect({ buffer, target });
    const result = {
      ok: true,
      serviceVersion: SERVICE_VERSION,
      jobKey,
      jobID,
      printer: target,
      layout,
      completedAt: Date.now(),
    };
    if (jobKey) completedJobs.set(jobKey, result);
    log(`OK: jobID=${jobID} key=${jobKey || "-"} printer=${target}`);
    return result;
  })();

  if (jobKey) inFlightJobs.set(jobKey, promise);
  try {
    return await promise;
  } finally {
    if (jobKey) inFlightJobs.delete(jobKey);
  }
}

function isAllowedOrigin(origin) {
  if (!origin || origin === "null" || origin.startsWith("file://")) return true;
  try {
    const url = new URL(origin);
    return ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (isAllowedOrigin(origin)) res.setHeader("Access-Control-Allow-Origin", origin || "null");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Movyo-Print-Token");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2 * 1024 * 1024) reject(new Error("Payload de impressão excedeu 2 MB."));
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("JSON inválido."));
      }
    });
    req.on("error", reject);
  });
}

const httpServer = createServer(async (req, res) => {
  setCorsHeaders(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  if (req.method === "GET" && req.url === "/health") {
    const printers = safeGetPrinters();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify({
      ok: true,
      service: "MovyoPrinterService",
      version: SERVICE_VERSION,
      layouts: ["entregaA", "entregaB", "balcaoA", "cozinhaA", "varejoCupom"],
      ts: new Date().toISOString(),
      pid: process.pid,
      node: process.version,
      host: HOST,
      port: PORT,
      printersCount: printers.length,
      printers: printers.map((item) => ({
        name: item?.name,
        isDefault: item?.name === safeDefaultPrinter(),
        status: item?.status,
      })),
      defaultPrinter: safeDefaultPrinter(),
      queue: { inFlight: inFlightJobs.size, completedCache: completedJobs.size },
    }));
  }

  if (req.method === "POST" && req.url === "/api/print") {
    if (String(req.headers["x-movyo-print-token"] || "") !== CLIENT_TOKEN) {
      res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ ok: false, error: "Cliente de impressão não autorizado." }));
    }
    try {
      const payload = await readJsonBody(req);
      const result = await executePrintJob(payload);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify(result));
    } catch (error) {
      log("HTTP PRINT ERROR", error);
      res.writeHead(422, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ ok: false, error: error?.message || String(error) }));
    }
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  return res.end(JSON.stringify({ ok: false, error: "Not found" }));
});

const io = new Server(httpServer, {
  cors: {
    origin(origin, callback) {
      if (isAllowedOrigin(origin)) return callback(null, true);
      return callback(new Error("Origem não autorizada."));
    },
    methods: ["GET", "POST"],
  },
});

io.use((socket, next) => {
  const token = String(socket.handshake.auth?.token || "");
  const client = String(socket.handshake.auth?.client || "");
  if (token === CLIENT_TOKEN && client === "movyo-desktop") return next();
  return next(new Error("Cliente de impressão não autorizado."));
});

io.on("connection", (socket) => {
  log(`SOCKET: conectado id=${socket.id}`);

  socket.on("listar-impressoras", (ack) => {
    const printers = safeGetPrinters();
    socket.emit("lista-impressoras", printers);
    if (typeof ack === "function") ack({ ok: true, printers });
  });

  socket.on("listar-layouts", ({ modeloImpressora } = {}, ack) => {
    const aliases = {
      g250: "Gertec",
      gertec: "Gertec",
      elgin: "Elgin",
      bematech: "Bematech",
      daruma: "Daruma",
      epson: "Epson",
      pos58: "POS-58",
      "pos-58": "POS-58",
    };
    const normalized = aliases[String(modeloImpressora || "").toLowerCase()] || modeloImpressora;
    const layouts = layoutRegistry[normalized] || layoutRegistry["Generica ESC/POS"] || [];
    socket.emit("lista-layouts", layouts);
    if (typeof ack === "function") ack({ ok: true, layouts, serviceVersion: SERVICE_VERSION });
  });

  const handlePrint = async (payload = {}, ack) => {
    try {
      const result = await executePrintJob(payload);
      socket.emit("impressao-sucesso", result);
      if (typeof ack === "function") ack(result);
    } catch (error) {
      const response = { ok: false, error: error?.message || String(error), message: error?.message || String(error) };
      log("SOCKET PRINT ERROR", error);
      socket.emit("impressao-erro", response);
      if (typeof ack === "function") ack(response);
    }
  };

  socket.on("imprimir-pedido", handlePrint);
  // Compatibilidade com clientes antigos; jobKey impede impressão duplicada.
  socket.on("print-pedido", handlePrint);
  socket.on("imprimir", handlePrint);
});

httpServer.listen(PORT, HOST, () => {
  log(`READY: v${SERVICE_VERSION} http://${HOST}:${PORT}`);
});
httpServer.on("error", (error) => {
  log("FATAL: erro no servidor HTTP", error);
  process.exit(30);
});
