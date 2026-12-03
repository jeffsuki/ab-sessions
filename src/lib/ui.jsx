import { useCallback, useEffect, useState } from "react";
import { STATUSES } from "./logic.js";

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
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const reload = useCallback(() => {
    setState(s => ({ ...s, loading: true, error: "" }));
    return fn().then(
      data => setState({ data, error: "", loading: false }),
      e => setState({ data: null, error: e.message || String(e), loading: false })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

export function Loader({ state, children }) {
  if (state.error) return <div className="err">Gagal memuat: {state.error}</div>;
  if (state.loading && !state.data) return <div className="muted" style={{ padding: 30, textAlign: "center" }}>Memuat…</div>;
  return children(state.data);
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
          <button className="btn sm" onClick={onClose}>Tutup</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function StatusPill({ status }) {
  const s = STATUSES[status] || { label: status, color: "#718096", bg: "#EDF2F7" };
  return <span className="pill" style={{ color: s.color, background: s.bg }}>{s.label}</span>;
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
  if (!recent.length) return <span className="small muted">Belum ada sesi</span>;
  return <span className="dots" title="Sesi terakhir, paling baru di kanan">{recent.map((ok, i) => <i key={i} className={ok ? "y" : "n"} />)}</span>;
}
