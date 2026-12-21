const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const execute = promisify(execFile);

const modes = new Set(["grams5", "grams4", "grams6", "decimal-enq", "decimal-cr", "ascii"]);
const limits = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];
const parities = { N81: ["None", "8"], E71: ["Even", "7"], O71: ["Odd", "7"] };
const portPattern = /^COM[1-9]\d{0,2}$/;

function parseScale(bytes, profile) {
  const message = bytes.toString("ascii");
  const framed = profile !== "ascii";
  const frames = framed ? [...message.matchAll(
    profile === "decimal-cr" ? /\x02([^\x02\r\n\x03]{1,32})\r/g : /\x02([^\x02\x03\r\n]{1,32})\x03/g)]
    .map((match) => match[1].trim()) : message.split(/\r?\n|\r/).slice(0, -1).map((value) => value.trim()).filter(Boolean);
  if (!frames.length) throw new Error("A balança não respondeu com um quadro completo no protocolo selecionado.");
  const last = frames.at(-1);
  if (/^I+$|^US\b/i.test(last)) throw new Error("Peso instável. Aguarde a balança estabilizar.");
  if (/^N+$|^\s*-/.test(last)) throw new Error("A balança indicou peso negativo.");
  if (/^S+$|^OL\b/i.test(last)) throw new Error("A balança indicou sobrecarga.");
  let grams;
  if (profile.startsWith("grams")) {
    const length = Number(profile[5]);
    if (!new RegExp(`^\\d{1,${length}}$`).test(last) ||
        [...message.matchAll(/\x02([^\x02\x03]{1,32})\x03/g)].at(-1)?.[1].length !== length) {
      throw new Error("O tamanho do peso não corresponde ao protocolo selecionado.");
    }
    grams = Number(last);
  } else {
    const match = (framed ? /^\+?\s*(\d{1,3}[.,]\d{1,3})$/ :
      /^(?:ST[, ]+(?:GS|NT)[, ]+)?\+?\s*(\d{1,3}[.,]\d{1,3})\s*kg$/i).exec(last);
    if (!match) throw new Error("Formato de peso não reconhecido. Confira o protocolo da balança.");
    if (profile === "ascii" && !/^ST[, ]/i.test(last) && frames.at(-2) !== last) {
      throw new Error("A saída contínua ainda não apresentou duas leituras iguais.");
    }
    grams = Math.round(Number(match[1].replace(",", ".")) * 1000);
  }
  if (grams <= 0 || grams > 999999) throw new Error("Coloque um peso válido na balança.");
  return grams;
}

async function run(folder, args) {
  const shell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const { stdout } = await execute(shell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
    "-File", path.join(folder, "lanSetup", "retail-scale.ps1"), ...args],
  { windowsHide: true, timeout: 6500, maxBuffer: 8192 });
  return stdout.trim();
}

async function listPorts(folder) {
  return (await run(folder, ["-List"])).split(/\r?\n/).filter((port) => portPattern.test(port)).sort();
}

async function readWeight(folder, options) {
  const { port, baud, format, parity } = options || {};
  if (!portPattern.test(port) || !limits.includes(baud) || !modes.has(format) || !Object.hasOwn(parities, parity)) {
    throw new Error("Confira a porta, velocidade e protocolo da balança.");
  }
  const [parityValue, bits] = parities[parity];
  const request = format !== "ascii" && format !== "decimal-cr";
  let raw;
  try {
    raw = await run(folder, ["-Port", port, "-Baud", String(baud), "-Parity", parityValue, "-DataBits", bits,
      ...(request ? ["-Demand"] : [])]);
  } catch {
    throw new Error("Não foi possível acessar a porta da balança. Confira a conexão e se outro aplicativo está usando a porta.");
  }
  return parseScale(Buffer.from(raw, "base64"), format);
}

module.exports = { listPorts, readWeight, parseScale };
