import { PRINT_SERVICE_URL } from "./printProfiles";
import { printWithPluginHTTP } from "../utils/enviarImpressao";

export const defaultReceiptPrinter = { mode: "system", name: "", width: 80, cut: "none" };
const storageKey = (store, terminal) => `mv:varejo:impressora:${store}:${terminal}`;

export function readReceiptPrinter(store, terminal) {
  try {
    return { ...defaultReceiptPrinter, ...JSON.parse(localStorage.getItem(storageKey(store, terminal)) || "null") };
  } catch {
    return { ...defaultReceiptPrinter };
  }
}

export function saveReceiptPrinter(store, terminal, settings) {
  localStorage.setItem(storageKey(store, terminal), JSON.stringify(settings));
}

export async function receiptPluginInfo() {
  let response;
  try {
    response = await fetch(`${PRINT_SERVICE_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(3500) });
  } catch {
    throw new Error("Serviço de impressão local indisponível. Confira o MV Sistemas Printer Service.");
  }
  if (!response.ok) throw new Error("O serviço de impressão local não respondeu.");
  const status = await response.json();
  if (status.service !== "MovyoPrinterService" || !status.layouts?.includes("varejoCupom")) {
    throw new Error("Atualize o serviço de impressão do MV Sistemas para usar comprovantes do Varejo.");
  }
  return status.printers || [];
}

export async function printRawReceipt(data, settings) {
  if (!settings.name) throw new Error("Selecione a impressora térmica do caixa.");
  await receiptPluginInfo();
  return printWithPluginHTTP({
    layout: "varejoCupom", nomeImpressora: settings.name, dados: data,
    printSettings: { columns: settings.width === 58 ? 32 : 48, cutMode: settings.cut },
    jobKey: crypto.randomUUID(),
  });
}
