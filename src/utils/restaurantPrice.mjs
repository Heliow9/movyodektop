const maxPriceCents = 999999999999;

export function priceCents(value) {
  const cents = Math.round(Number(String(value ?? 0).replace(",", ".")) * 100);
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= maxPriceCents ? cents : null;
}

export function priceIncreasePoints(value) {
  const text = value.trim();
  return /^\d{1,3}(?:[.,]\d{1,2})?$/.test(text) ? Math.round(Number(text.replace(",", ".")) * 100) : 0;
}

export function increasedPriceCents(cents, points) {
  if (cents == null || points <= 0) return null;
  const next = Number((BigInt(cents) * BigInt(10000 + points) + 5000n) / 10000n);
  return next <= maxPriceCents ? next : null;
}
