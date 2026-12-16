// Small IndexedDB wrapper. Everything stays on this phone until the user exports.
// Stores: visits, sheets, obs (observations), blobs (photos, plan images, templates).

const DB_NAME = 'site-capture';
const DB_VERSION = 1;
const STORES = ['visits', 'sheets', 'obs', 'blobs', 'settings'];

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: name === 'blobs' || name === 'settings' ? 'key' : 'id' });
          if (name === 'sheets' || name === 'obs') store.createIndex('visitId', 'visitId');
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let result;
    Promise.resolve(fn(t.objectStore(store))).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction aborted'));
  });
}

export async function put(store, value) {
  return tx(store, 'readwrite', (s) => wrap(s.put(value)));
}

export async function get(store, key) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).get(key));
}

export async function del(store, key) {
  return tx(store, 'readwrite', (s) => wrap(s.delete(key)));
}

export async function all(store) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).getAll());
}

export async function byVisit(store, visitId) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).index('visitId').getAll(visitId));
}

export async function putBlob(key, blob, meta = {}) {
  return put('blobs', { key, blob, ...meta });
}

export async function getBlob(key) {
  const rec = await get('blobs', key);
  return rec ? rec.blob : null;
}

export async function getSetting(key, fallback) {
  const rec = await get('settings', key);
  return rec ? rec.value : fallback;
}

export async function setSetting(key, value) {
  return put('settings', { key, value });
}

// Remove a visit with its sheets, observations and blobs.
export async function deleteVisit(visitId) {
  const visit = await get('visits', visitId);
  const sheets = await byVisit('sheets', visitId);
  const obs = await byVisit('obs', visitId);
  for (const sh of sheets) { await del('blobs', sh.imageKey); await del('sheets', sh.id); }
  for (const o of obs) { if (o.photoKey) await del('blobs', o.photoKey); if (o.thumbKey) await del('blobs', o.thumbKey); await del('obs', o.id); }
  if (visit && visit.templateKey) await del('blobs', visit.templateKey);
  await del('visits', visitId);
}

export async function wipeAll() {
  const db = await open();
  db.close();
  dbPromise = null;
  await wrap(indexedDB.deleteDatabase(DB_NAME));
}

// Ask the browser not to evict our data (best effort).
export async function askPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (e) { /* ignore */ }
  return false;
}
