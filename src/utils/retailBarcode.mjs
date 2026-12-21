const left = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const even = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const parity = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function checkDigit(body) {
  const sum = [...body].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return (10 - sum % 10) % 10;
}

export function weightBarcode(plu, grams) {
  if (!/^\d{5}$/.test(plu) || !Number.isSafeInteger(grams) || grams < 1 || grams > 99999) return "";
  const body = `20${plu}${String(grams).padStart(5, "0")}`;
  return body + checkDigit(body);
}

export function readWeightBarcode(code) {
  if (!/^20\d{11}$/.test(code) || Number(code[12]) !== checkDigit(code.slice(0, 12))) return null;
  const grams = Number(code.slice(7, 12));
  return grams ? { plu: code.slice(2, 7), grams } : null;
}

export function barcodeModules(code) {
  const ean = /^\d{12}$/.test(code) ? `0${code}` : code;
  if (!/^\d{13}$/.test(ean) || Number(ean[12]) !== checkDigit(ean.slice(0, 12))) return "";
  const pattern = parity[Number(ean[0])];
  const first = [...ean.slice(1, 7)].map((digit, index) => (pattern[index] === "L" ? left : even)[Number(digit)]).join("");
  const last = [...ean.slice(7)].map((digit) => left[Number(digit)].replace(/[01]/g, (value) => value === "1" ? "0" : "1")).join("");
  return `101${first}01010${last}101`;
}
