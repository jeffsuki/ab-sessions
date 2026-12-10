import { useCallback, useEffect, useRef, useState } from "react";
import { cachePeek, cacheRead, cacheWrite } from "./cache.js";
import { STATUSES, targetStatusLabel, promptStyle } from "./logic.js";

export const go = path => { window.location.hash = path; };

export function useHash() {
  const [hash, setHash] = useState(window.location.hash.slice(1) || "/clients");
  useEffect(() => {
    const on = () => setHash(window.location.hash.slice(1) || "/clients");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

// Load data with loading/error state. `fn` must return a promise.
// With a `key`, the last result is kept on the device: the screen is drawn from it at once and refreshed in the
// background, it stays readable when the connection drops, and it refreshes again when the tab regains focus or
// the connection returns, so changes made by other users show up without a manual reload.
export function useLoad(fn, deps, key) {
  const [state, setState] = useState(() => { const hit = key ? cachePeek(key) : undefined; return { data: hit ?? null, error: "", loading: true, stale: false }; });
  const seq = useRef(0), last = useRef(0), keyRef = useRef(key), fnRef = useRef(fn);
  fnRef.current = fn; keyRef.current = key;
  const reload = useCallback(() => {
    const mine = ++seq.current, k = keyRef.current;
    last.current = Date.now();
    setState(s => ({ ...s, loading: true, error: "" }));
    return fnRef.current().then(
      data => { if (k) cacheWrite(k, data); if (mine === seq.current) setState({ data, error: "", loading: false, stale: false }); },
      e => { if (mine === seq.current) setState(s => (k && s.data != null ? { ...s, loading: false, stale: true } : { data: null, error: e.message || String(e), loading: false, stale: false })); }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    let live = true;
    const k = keyRef.current, hit = k ? cachePeek(k) : undefined;
    setState(s => (hit !== undefined ? { ...s, data: hit } : s.data != null && k ? { ...s, data: null } : s));
    if (k && hit === undefined) cacheRead(k).then(d => { if (live && d !== undefined) setState(s => (s.data == null ? { ...s, data: d } : s)); });
    reload();
    if (!k) return () => { live = false; };
    const again = () => { if (document.visibilityState === "visible" && Date.now() - last.current > 20000) reload(); };
    const online = () => reload();
    window.addEventListener("focus", again); document.addEventListener("visibilitychange", again); window.addEventListener("online", online);
    return () => { live = false; window.removeEventListener("focus", again); document.removeEventListener("visibilitychange", again); window.removeEventListener("online", online); };
  }, [reload]);
  return { ...state, reload };
}

export function Loader({ state, children }) {
  if (state.error) return <div className="err">Could not load: {state.error} <a onClick={state.reload}>Try again</a></div>;
  if (state.data == null) return state.loading ? <div className="muted" style={{ padding: 30, textAlign: "center" }}>Loading…</div> : null;
  return <>{state.stale && <div className="stale" role="status">No connection. Showing the last saved copy from this device. <a onClick={state.reload}>Try again</a></div>}{children(state.data)}</>;
}

export function Field({ label, children }) {
  return <label className="f">{label}{children}</label>;
}

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-bg" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={wide ? { maxWidth: 820 } : null}>
        <div className="row spread" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="btn sm" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function StatusPill({ status, target }) {
  const s = STATUSES[status] || { label: status, color: "#718096", bg: "#EDF2F7" };
  return <span className="pill st" style={{ "--d": s.color }}>{target ? targetStatusLabel(target) : s.label}</span>;
}

// The symbol of a prompt code, in Blüm's colours and shapes.
export function Shape({ code, color, size = 14 }) {
  const p = promptStyle(code, color), a = p.light ? { fill: p.color, fillOpacity: 0.3, stroke: p.color, strokeWidth: 1.6 } : { fill: p.color };
  return (<svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" style={{ flex: "none" }}>
    {p.shape === "square" ? <rect x="2" y="2" width="12" height="12" rx="1.5" {...a} /> : p.shape === "triangle" ? <path d="M8 1.8L14.6 13.6H1.4Z" strokeLinejoin="round" {...a} />
      : p.shape === "diamond" ? <path d="M8 1L15 8L8 15L1 8Z" strokeLinejoin="round" {...a} /> : <circle cx="8" cy="8" r="6.2" {...a} />}</svg>);
}

export function Pill({ children, color = "#1E75BC", bg = "#EBF4FB" }) {
  return <span className="pill" style={{ color, background: bg }}>{children}</span>;
}

// Wrap an async action with busy + error state for buttons.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = async fn => {
    setBusy(true); setError("");
    try { return await fn(); }
    catch (e) { setError(e.message || String(e)); }
    finally { setBusy(false); }
  };
  return { busy, error, act, setError };
}

const AVATAR_COLORS = ["#1E75BC", "#2F855A", "#F7941D", "#805AD5", "#D64545", "#14293D", "#319795"];
export function Avatar({ name, large }) {
  const s = String(name || "?").trim();
  const initials = s.split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  const color = AVATAR_COLORS[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return <div className={"avatar" + (large ? " lg" : "")} style={{ "--a": color }} aria-hidden="true">{initials}</div>;
}

// Last few sessions as dots: green = goal met, orange = not yet.
export function Dots({ recent }) {
  if (!recent.length) return <span className="small muted">No sessions yet</span>;
  return <span className="dots" title="Recent sessions, newest on the right">{recent.map((ok, i) => <i key={i} className={ok ? "y" : "n"} />)}</span>;
}
