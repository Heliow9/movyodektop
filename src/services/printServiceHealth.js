import { io } from "socket.io-client";
import { PRINT_SERVICE_TOKEN, PRINT_SERVICE_URL } from "./printProfiles";

const DEFAULT_TIMEOUT_MS = 2500;

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function stripTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

export function getPrintServiceBases() {
  const configured = stripTrailingSlash(PRINT_SERVICE_URL || "http://localhost:9100");
  return unique([
    configured,
    configured.replace("localhost", "127.0.0.1"),
    "http://127.0.0.1:9100",
    "http://localhost:9100",
  ]);
}

function normalizePrinters(value) {
  const list = Array.isArray(value)
    ? value
    : Array.isArray(value?.printers)
      ? value.printers
      : Array.isArray(value?.impressoras)
        ? value.impressoras
        : [];

  return list
    .map((printer) => {
      if (!printer) return null;
      if (typeof printer === "string") return { name: printer, displayName: printer };
      const name = printer.name || printer.nome || printer.printerName || printer.displayName;
      return name ? { ...printer, name, displayName: printer.displayName || printer.nome || name } : null;
    })
    .filter(Boolean);
}

async function fetchJsonWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.response = response;
      error.data = data;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function socketProbe(baseUrl, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = io(baseUrl, {
      transports: ["websocket"],
      auth: { client: "movyo-desktop", token: PRINT_SERVICE_TOKEN },
      autoConnect: false,
      reconnection: false,
      timeout: timeoutMs,
    });

    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.removeAllListeners();
        socket.disconnect();
      } catch {
        // ignore cleanup issues
      }
      fn(value);
    };

    const timer = setTimeout(() => finish(reject, new Error("Timeout no socket de impressão")), timeoutMs);

    socket.on("connect", () => {
      socket.emit("listar-impressoras", (ack = {}) => {
        finish(resolve, {
          ok: true,
          service: "MovyoPrinterService",
          source: "socket",
          printers: normalizePrinters(ack?.printers || ack?.impressoras || []),
        });
      });
    });
    socket.on("connect_error", (error) => finish(reject, error || new Error("Socket offline")));
    socket.on("disconnect", (reason) => {
      if (!settled) finish(reject, new Error(reason || "Socket desconectado"));
    });
    socket.connect();
  });
}

export async function checkPrintServiceHealth(options = {}) {
  const timeoutMs = Number(options.timeoutMs || DEFAULT_TIMEOUT_MS);
  const errors = [];

  for (const base of getPrintServiceBases()) {
    const healthUrl = `${stripTrailingSlash(base)}/health`;
    try {
      const health = await fetchJsonWithTimeout(healthUrl, timeoutMs);
      return {
        online: true,
        status: "online",
        source: "http",
        url: healthUrl,
        message: `Serviço conectado (${stripTrailingSlash(base).replace(/^https?:\/\//, "")}).`,
        ...health,
        printers: normalizePrinters(health?.printers),
      };
    } catch (error) {
      errors.push(`${healthUrl}: ${error?.message || String(error)}`);
    }
  }

  if (options.socketFallback !== false) {
    for (const base of getPrintServiceBases()) {
      try {
        const health = await socketProbe(base, timeoutMs);
        return {
          online: true,
          status: "online",
          url: base,
          message: `Serviço conectado por socket (${stripTrailingSlash(base).replace(/^https?:\/\//, "")}).`,
          ...health,
          printers: normalizePrinters(health?.printers),
        };
      } catch (error) {
        errors.push(`${base} socket: ${error?.message || String(error)}`);
      }
    }
  }

  return {
    online: false,
    status: "offline",
    message: "Não consegui confirmar o MV Sistemas Printer Service em /health nem pelo socket local.",
    errors,
    printers: [],
  };
}
