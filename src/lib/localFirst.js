// Local-first saving. Every change is written to the device first (synchronously),
// then sent to the server in the background. What the user typed is never replaced
// by a server response, and only one request is in flight at a time, so a slow or
// dropped connection cannot reorder or erase text. No React here — unit-tested in
// tests/logic.test.mjs.

const PREFIX = "ab:";
export const draftKey = (kind, id) => `${PREFIX}${kind}:${id}`;

const browserStore = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  remove(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  keys() { try { return Object.keys(localStorage); } catch { return []; } },
};

export function readDraft(key, store = browserStore) {
  try { const raw = store.get(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
export function writeDraft(key, record, store = browserStore) {
  return store.set(key, JSON.stringify(record));
}
export function removeDraft(key, store = browserStore) { store.remove(key); }
export function listDrafts(kind, store = browserStore) {
  const p = draftKey(kind, "");
  return store.keys().filter(k => k.startsWith(p)).map(k => readDraft(k, store)).filter(Boolean);
}

export function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// status: "synced" | "pending" (saved on device, send scheduled) | "sending" | "offline" (send failed, will retry)
export class LocalFirst {
  constructor({ key, value, dirty = false, extra = {}, push, onStatus = () => {}, store = browserStore, delay = 1200, maxRetry = 30000 }) {
    Object.assign(this, { key, value, extra, push, onStatus, store, delay, maxRetry });
    this.rev = dirty ? 1 : 0;      // bumped on every change
    this.syncedRev = 0;            // last rev the server confirmed
    this.inflight = null;
    this.timer = null;
    this.failures = 0;
    this.status = dirty ? "pending" : "synced";
    this.stored = true;            // false if the device refused the write (storage full / private mode)
    this.dead = false;
    if (dirty) { this.persist(true); this.schedule(this.delay); }
  }
  persist(dirty) {
    this.stored = this.store.set(this.key, JSON.stringify({ ...this.extra, value: this.value, dirty, saved_at: new Date().toISOString() }));
  }
  setStatus(s) { this.status = s; this.onStatus(s); }
  set(value) {
    this.value = value;
    this.rev++;
    this.persist(true);            // on the device before anything else happens
    if (this.status !== "sending") this.setStatus(this.status === "offline" ? "offline" : "pending");
    this.schedule(this.delay);
  }
  schedule(ms) {
    if (this.dead) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.pump(); }, ms);
  }
  // Send the newest value. Never runs twice at once; if more edits arrive while a
  // request is out, exactly one follow-up carries the latest text.
  pump() {
    if (this.inflight) return this.inflight;
    if (this.rev === this.syncedRev) return Promise.resolve(true);
    clearTimeout(this.timer);
    const rev = this.rev, value = this.value;
    this.setStatus("sending");
    this.inflight = Promise.resolve().then(() => this.push(value)).then(
      () => {
        this.inflight = null; this.failures = 0; this.syncedRev = rev;
        if (this.rev === rev) { this.persist(false); this.setStatus("synced"); return true; }
        return this.pump();
      },
      err => {
        this.inflight = null; this.failures++; this.lastError = err;
        this.setStatus("offline");
        this.schedule(Math.min(this.maxRetry, 2000 * 2 ** Math.min(this.failures - 1, 4)));
        return false;
      });
    return this.inflight;
  }
  // Try to send now; resolves true when the server has the latest value.
  flush() { return this.pump(); }
  destroy() { this.dead = true; clearTimeout(this.timer); }
}
