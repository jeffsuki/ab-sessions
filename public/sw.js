// Offline shell. The app opens with no connection and repeat visits load from the device.
//  - index.html: network first (so a new version is picked up), falling back to the saved copy after 4 seconds or when offline
//  - /assets/*: file names carry a content hash, so a saved copy is always correct: device first
//  - Google Fonts: saved copy first, refreshed in the background
// Requests to the database are never touched.
const CACHE = "ab-shell-v1";
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.add("./")).catch(() => {})); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const save = (req, res) => { if (res && (res.ok || res.type === "opaque")) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); } return res; };
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url), own = url.origin === self.location.origin;
  const font = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!own && !font) return;
  if (own && req.mode === "navigate") {
    e.respondWith(new Promise(resolve => {
      let done = false; const finish = r => { if (!done && r) { done = true; resolve(r); } };
      const cached = caches.match("./");
      const timer = setTimeout(() => cached.then(finish), 4000);
      fetch(req).then(res => { clearTimeout(timer); save("./", res); finish(res); }, () => { clearTimeout(timer); cached.then(r => finish(r || Response.error())); });
    }));
    return;
  }
  if (own && url.pathname.includes("/assets/")) { e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => save(req, res)))); return; }
  if (font) { e.respondWith(caches.match(req).then(hit => { const net = fetch(req).then(res => save(req, res)).catch(() => hit); return hit || net; })); }
});
