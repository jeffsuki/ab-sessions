// Last-seen data, kept on the device so a screen can be drawn at once and refreshed in the background.
// Two layers: memory (instant, lost on reload) and IndexedDB (survives reloads and works with no connection).
// Entries belong to one signed-in user and one build of the app; signing out wipes them.
const BUILD = typeof __BUILD__ !== "undefined" ? __BUILD__ : "dev";
const mem = new Map();
let user = "";
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no indexedDB"));
    const req = indexedDB.open("ab-cache", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => {});
  return dbp;
}
const tx = (mode, fn) => db().then(d => new Promise((resolve, reject) => {
  const t = d.transaction("kv", mode), r = fn(t.objectStore("kv"));
  t.oncomplete = () => resolve(r?.result); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
}));
const full = key => `${user}|${key}`;

export function setCacheUser(id) { if (id !== user) { mem.clear(); user = id || ""; } }
export const cachePeek = key => (user && mem.has(full(key)) ? mem.get(full(key)) : undefined);
export async function cacheRead(key) {
  if (!user) return undefined;
  const k = full(key);
  if (mem.has(k)) return mem.get(k);
  try { const hit = await tx("readonly", s => s.get(k)); if (hit && hit.build === BUILD && !mem.has(k)) { mem.set(k, hit.data); return hit.data; } } catch { /* cache is optional */ }
  return mem.get(k);
}
export function cacheWrite(key, data) {
  if (!user) return;
  const k = full(key);
  mem.set(k, data);
  tx("readwrite", s => s.put({ build: BUILD, at: Date.now(), data }, k)).catch(() => {});
}
export async function cacheClear() {
  mem.clear();
  try { await tx("readwrite", s => s.clear()); } catch { /* ignore */ }
}
