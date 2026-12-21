import { getLicenseExpiration, getRestauranteAccessBlockMessage } from "./licenseGuard.js";

const KEY = "movyoLicenseValidationV3";
const LEGACY_KEYS = ["movyoLicenseValidationV1", "movyoLicenseValidationV2"];
export const OFFLINE_GRACE_MS = 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function offlineDeadline(validatedAt, expiresAt) {
  if (expiresAt === null) return validatedAt + OFFLINE_GRACE_MS;
  const lastDay = new Date(expiresAt - 1 - 3 * 60 * 60 * 1000);
  const startOfExpiry = Date.UTC(lastDay.getUTCFullYear(), lastDay.getUTCMonth(), lastDay.getUTCDate(), 3);
  return validatedAt < startOfExpiry ? startOfExpiry : expiresAt;
}

export function saveValidLicense(restaurante, expectedId) {
  const restauranteId = String(restaurante?._id ?? restaurante?.id ?? restaurante?.restauranteId ?? "").trim();
  const now = Date.now();
  if (!restauranteId || (expectedId != null && restauranteId !== String(expectedId)) ||
      getRestauranteAccessBlockMessage(restaurante, new Date(now))) {
    clearLicenseCache();
    return null;
  }
  const expiration = getLicenseExpiration(restaurante);
  const grant = restaurante.validacaoLocal;
  let payload = { restauranteId, validatedAt: now, expiresAt: expiration ? expiration.getTime() + 1 : null };
  if (grant) {
    const skew = Math.max(0, grant.checkedAt - now);
    if (!Number.isSafeInteger(grant.checkedAt) || skew > MAX_CLOCK_SKEW_MS ||
        (grant.expiresAt !== null && !Number.isSafeInteger(grant.expiresAt)) ||
        grant.deadline !== offlineDeadline(grant.checkedAt, grant.expiresAt) || grant.deadline - skew <= now) {
      clearLicenseCache();
      return null;
    }
    payload = { restauranteId, validatedAt: now, expiresAt: grant.expiresAt, cloudCheckedAt: grant.checkedAt };
  }
  localStorage.setItem(KEY, JSON.stringify(payload));
  LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
  return payload;
}

export function getOfflineGrace(restauranteId = localStorage.getItem("_id")) {
  let cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) || "null"); } catch {}
  const elapsed = Date.now() - cache?.validatedAt;
  const valid = Boolean(restauranteId && cache?.restauranteId === String(restauranteId) &&
    Number.isSafeInteger(cache.validatedAt) && elapsed >= 0 &&
    (cache.expiresAt === null || Number.isSafeInteger(cache.expiresAt)));
  const clockSkew = Number.isSafeInteger(cache?.cloudCheckedAt) ? Math.max(0, cache.cloudCheckedAt - cache.validatedAt) : 0;
  const checkedAt = cache?.cloudCheckedAt ?? cache?.validatedAt;
  const deadline = valid && Number.isSafeInteger(checkedAt) && clockSkew <= MAX_CLOCK_SKEW_MS
    ? offlineDeadline(checkedAt, cache.expiresAt) - clockSkew : 0;
  const remainingMs = Math.max(0, deadline - Date.now());
  return { allowed: remainingMs > 0, remainingMs, deadline };
}

export function clearLicenseCache() {
  localStorage.removeItem(KEY);
  LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
}
