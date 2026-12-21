const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_DOWNLOADS = 4;
const pending = new Map();
const downloadSlots = Array.from({ length: MAX_DOWNLOADS }, () => Promise.resolve());
let nextSlot = 0;
let database;

function openCache() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("mv-catalog-images", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("images");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(() => null);
  return database;
}

function readImage(db, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction("images").objectStore("images").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function downloadImage(url) {
  if (navigator.onLine === false) return null;
  if (/^https:\/\/api\.movyo\.delivery\/uploads\//i.test(url) && window.electron?.baixarImagemCatalogo) {
    const result = await window.electron.baixarImagemCatalogo(url);
    return result ? new Blob([result.bytes], { type: result.type }) : null;
  }
  const response = await fetch(url, {
    credentials: "omit",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
  if (Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES) return null;
  const image = await response.blob();
  if (!image.size || image.size > MAX_IMAGE_BYTES) return null;
  return image;
}

async function loadImage(key, url) {
  const db = await openCache();
  if (!db) return null;
  const saved = await readImage(db, key).catch(() => null);
  if (saved instanceof Blob) return saved;

  const slot = nextSlot++ % MAX_DOWNLOADS;
  const download = downloadSlots[slot].then(() => downloadImage(url));
  downloadSlots[slot] = download.catch(() => null);
  const image = await download;
  if (!image) return null;

  await new Promise((resolve) => {
    const transaction = db.transaction("images", "readwrite");
    transaction.oncomplete = resolve;
    transaction.onabort = resolve;
    transaction.objectStore("images").put(image, key);
  }).catch(() => {});
  return image;
}

export function getCatalogImage(restauranteId, source) {
  if (!restauranteId || !/^https?:\/\//i.test(source || "")) return Promise.resolve(null);
  const key = JSON.stringify([restauranteId, source]);
  if (!pending.has(key)) {
    pending.set(key, loadImage(key, source).catch(() => null).finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

export function cacheCatalogImages(restauranteId, products) {
  const images = [...new Set(products.map((item) => item.imagem).filter(Boolean))];
  async function download() {
    for (let source = images.shift(); source; source = images.shift()) {
      await getCatalogImage(restauranteId, source);
    }
  }
  return Promise.all(Array.from({ length: Math.min(images.length, MAX_DOWNLOADS) }, download));
}
