import { enviarParaImpressao } from "../utils/enviarImpressao";
import { api } from "./api";
import { printMensalistaReceipt } from "./mensalistaReceipt";
import { printJobKey } from "./printProfiles";

const KEY = "movyoPrintQueueV3";
const LEGACY_KEY = "movyoPrintQueueV2";
const METRICS_KEY = "movyoPrintQueueMetricsV1";
const MAX_ATTEMPTS = 8;
const MAX_HISTORY = 300;
const FINISHED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
let processing = false;
let timer = null;

function readMetrics() {
  try {
    const value = JSON.parse(localStorage.getItem(METRICS_KEY) || "{}");
    return {
      duplicidadesEvitadas: Number(value.duplicidadesEvitadas || 0),
      ultimaDuplicidadeEm: value.ultimaDuplicidadeEm || null,
      ultimoProcessamentoEm: value.ultimoProcessamentoEm || null,
    };
  } catch {
    return { duplicidadesEvitadas: 0, ultimaDuplicidadeEm: null, ultimoProcessamentoEm: null };
  }
}

function writeMetrics(patch = {}) {
  const next = { ...readMetrics(), ...patch };
  localStorage.setItem(METRICS_KEY, JSON.stringify(next));
  return next;
}

function safeArray(raw) {
  try {
    const value = JSON.parse(raw || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function normalizeJob(job = {}) {
  const destinationId = String(job.destinationId || job.options?.destinationId || job.options?.tipoImpressao || "balcao");
  const pedidoId = String(job.pedidoId || job.pedido?.id || job.pedido?._id || "");
  const jobKey = String(job.jobKey || printJobKey(pedidoId, { ...job.options, destinationId }));
  return {
    ...job,
    pedidoId,
    destinationId,
    jobKey,
    status: job.status === "processando" ? "pendente" : (job.status || "pendente"),
    tentativas: Number(job.tentativas || 0),
    proximaTentativaEm: Number(job.proximaTentativaEm || 0),
  };
}

function read() {
  const current = safeArray(localStorage.getItem(KEY));
  if (current.length) return current.map(normalizeJob);
  const legacy = safeArray(localStorage.getItem(LEGACY_KEY)).map(normalizeJob);
  if (legacy.length) {
    localStorage.setItem(KEY, JSON.stringify(legacy));
    localStorage.removeItem(LEGACY_KEY);
  }
  return legacy;
}

function prune(items) {
  const cutoff = Date.now() - FINISHED_RETENTION_MS;
  return items
    .filter((job) => job.status !== "impresso" || new Date(job.impressoEm || 0).getTime() >= cutoff)
    .slice(-MAX_HISTORY);
}

function write(items) {
  const normalized = prune(items.map(normalizeJob));
  localStorage.setItem(KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent("movyo:print-queue-changed", { detail: getPrintQueueStatus(normalized) }));
}

function idOf(pedido) {
  return String(pedido?.id || pedido?._id || pedido?.pedidoId || "");
}

export function getPrintQueue() {
  return read();
}

export function getPrintQueueStatus(provided) {
  const items = provided || read();
  const metrics = readMetrics();
  const pendentes = items.filter((item) => ["pendente", "processando"].includes(item.status));
  const impressos = items.filter((item) => item.status === "impresso");
  const dates = (list, field) => list
    .map((item) => new Date(item?.[field] || 0).getTime())
    .filter(Number.isFinite)
    .filter((value) => value > 0);
  const byDestination = items.reduce((acc, item) => {
    const id = item.destinationId || "balcao";
    acc[id] = acc[id] || { total: 0, pendentes: 0, falhas: 0, impressos: 0, cancelados: 0 };
    acc[id].total += 1;
    if (["pendente", "processando"].includes(item.status)) acc[id].pendentes += 1;
    if (item.status === "falha") acc[id].falhas += 1;
    if (item.status === "impresso") acc[id].impressos += 1;
    if (item.status === "cancelado") acc[id].cancelados += 1;
    return acc;
  }, {});
  return {
    total: items.length,
    pendentes: pendentes.length,
    processando: items.filter((item) => item.status === "processando").length,
    falhas: items.filter((item) => item.status === "falha").length,
    cancelados: items.filter((item) => item.status === "cancelado").length,
    impressos: impressos.length,
    maisAntigoPendenteEm: dates(pendentes, "criadoEm").sort((a, b) => a - b)[0] || null,
    ultimaImpressaoEm: dates(impressos, "impressoEm").sort((a, b) => b - a)[0] || null,
    metrics,
    byDestination,
    items,
  };
}

export function retryPrintJob(jobId) {
  write(read().map((job) =>
    job.jobId === jobId
      ? { ...job, status: "pendente", tentativas: 0, proximaTentativaEm: 0, erro: "" }
      : job
  ));
  processPrintQueue();
}

export function retryAllFailedPrintJobs() {
  write(read().map((job) =>
    job.status === "falha"
      ? { ...job, status: "pendente", tentativas: 0, proximaTentativaEm: 0, erro: "" }
      : job
  ));
  processPrintQueue();
}

export function cancelPrintJob(jobId) {
  write(read().map((job) =>
    job.jobId === jobId && ["pendente", "processando", "falha"].includes(job.status)
      ? { ...job, status: "cancelado", canceladoEm: new Date().toISOString(), proximaTentativaEm: 0 }
      : job
  ));
}

export function removePrintJob(jobId) {
  write(read().filter((job) => job.jobId !== jobId));
}

export function clearFinishedPrintJobs() {
  write(read().filter((job) => !["impresso", "cancelado"].includes(job.status)));
}

export async function enqueuePrint(pedido, options = {}, source = "manual") {
  const pedidoId = idOf(pedido);
  if (!pedidoId) throw new Error("Pedido sem identificador para impressão.");
  const destinationId = String(options.destinationId || options.tipoImpressao || "balcao");
  const key = printJobKey(pedidoId, { ...options, destinationId });
  const items = read();
  const existing = items.find((job) =>
    job.jobKey === key && !["falha", "cancelado"].includes(job.status)
  );
  if (existing && !options.forceReprint) {
    const metrics = readMetrics();
    writeMetrics({
      duplicidadesEvitadas: Number(metrics.duplicidadesEvitadas || 0) + 1,
      ultimaDuplicidadeEm: new Date().toISOString(),
    });
    return { ...existing, duplicidadeEvitada: true };
  }

  const suffix = options.forceReprint ? `-${Date.now()}` : "";
  const job = normalizeJob({
    jobId: `${key}${suffix}`,
    jobKey: `${key}${suffix}`,
    pedidoId,
    destinationId,
    pedido,
    options: { ...options, destinationId, jobKey: `${key}${suffix}` },
    source,
    status: "pendente",
    tentativas: 0,
    criadoEm: new Date().toISOString(),
    proximaTentativaEm: 0,
    erro: "",
  });
  items.push(job);
  write(items);
  processPrintQueue();
  return job;
}

export async function processPrintQueue() {
  if (processing) return;
  processing = true;
  writeMetrics({ ultimoProcessamentoEm: new Date().toISOString() });
  try {
    let items = read();
    for (let index = 0; index < items.length; index += 1) {
      const job = items[index];
      if (!["pendente", "processando"].includes(job.status)) continue;
      if (job.proximaTentativaEm > Date.now()) continue;

      items[index] = { ...job, status: "processando", iniciadoEm: new Date().toISOString() };
      write(items);
      try {
        let result;
        if (job.destinationId === "extrato_mensalista") {
          const extrato = job.options?.extrato || (await api.get("/api/balcao/"+job.pedidoId+"/extrato-mensalista")).data;
          await printMensalistaReceipt(extrato,job.options?.nomeRestaurante,{printerName:job.options?.printerName,paperWidth:job.options?.paperWidth});
          result = {ok:true};
        } else {
          result = await enviarParaImpressao(job.pedido, {
            ...(job.options || {}),
            destinationId: job.destinationId,
            jobKey: job.jobKey,
          });
        }
        items = read();
        const currentIndex = items.findIndex((item) => item.jobId === job.jobId);
        if (currentIndex >= 0) {
          items[currentIndex] = {
            ...items[currentIndex],
            status: "impresso",
            impressoEm: new Date().toISOString(),
            erro: "",
            resultado: result,
          };
        }
        write(items);
        window.dispatchEvent(new CustomEvent("movyo:autoprint:ok", {
          detail: {
            pedidoId: job.pedidoId,
            destinationId: job.destinationId,
            source: job.source,
            queue: true,
          },
        }));
      } catch (error) {
        items = read();
        const currentIndex = items.findIndex((item) => item.jobId === job.jobId);
        if (currentIndex >= 0) {
          const attempts = Number(items[currentIndex].tentativas || 0) + 1;
          const errorMessage = error?.message || String(error);
          const invalidPayload = errorMessage.startsWith("Impressão bloqueada:");
          const final = invalidPayload || attempts >= MAX_ATTEMPTS;
          items[currentIndex] = {
            ...items[currentIndex],
            tentativas: attempts,
            status: invalidPayload ? "cancelado" : final ? "falha" : "pendente",
            erro: errorMessage,
            proximaTentativaEm: final
              ? 0
              : Date.now() + Math.min(60000, 2000 * (2 ** Math.min(attempts, 5))),
          };
        }
        write(items);
        window.dispatchEvent(new CustomEvent("movyo:autoprint:error", {
          detail: {
            pedidoId: job.pedidoId,
            destinationId: job.destinationId,
            error: error?.message || String(error),
            source: job.source,
            queue: true,
          },
        }));
      }
    }
  } finally {
    processing = false;
    clearTimeout(timer);
    timer = setTimeout(processPrintQueue, 5000);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", processPrintQueue);
  window.addEventListener("movyo:print-settings-changed", processPrintQueue);
  setTimeout(processPrintQueue, 1000);
}
