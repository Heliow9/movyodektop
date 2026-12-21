function key(restauranteId, resource) {
  return `movyo:offline-orders:v1:${encodeURIComponent(restauranteId)}:${resource}`;
}

export function saveOrderSnapshot(restauranteId, resource, items) {
  if (!restauranteId || !Array.isArray(items)) return;
  try {
    localStorage.setItem(key(restauranteId, resource), JSON.stringify({ items, savedAt: Date.now() }));
  } catch (error) {
    console.warn("Não foi possível guardar a consulta para uso offline:", error?.message);
  }
}

export function readOrderSnapshot(restauranteId, resource) {
  if (!restauranteId) return null;
  try {
    const snapshot = JSON.parse(localStorage.getItem(key(restauranteId, resource)) || "null");
    return Array.isArray(snapshot?.items) ? snapshot : null;
  } catch {
    return null;
  }
}
