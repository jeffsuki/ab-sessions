import { isSpv } from "./lib/logic.js";
import { lazy, Suspense, useEffect, useState } from "react";
import { supabase } from "./supabase.js";
import { useHash, go, Field, useAction } from "./lib/ui.jsx";
import logo from "./assets/logo.png";
import Clients from "./pages/Clients.jsx";
import ClientDetail from "./pages/ClientDetail.jsx";
import { draftKey, readDraft, writeDraft } from "./lib/localFirst.js";
import { setCacheUser, cacheClear } from "./lib/cache.js";
// Screens that are not needed to show the client list are fetched when first opened, so the app starts sooner.
const ReportEditor = lazy(() => import("./pages/ReportEditor.jsx"));
const SessionBoard = lazy(() => import("./pages/SessionBoard.jsx"));
const Repository = lazy(() => import("./pages/Repository.jsx"));
const Intake = lazy(() => import("./pages/Intake.jsx"));
const AssessmentRun = lazy(() => import("./pages/AssessmentRun.jsx"));
const Team = lazy(() => import("./pages/Team.jsx"));
const wait = <div className="muted" style={{ padding: 30, textAlign: "center" }}>Loading…</div>;
const signOut = async () => { await cacheClear(); signOut(); };

// A thin bar while the device has no connection.
function Offline() {
  const [off, setOff] = useState(typeof navigator !== "undefined" && navigator.onLine === false);
  useEffect(() => { const on = () => setOff(false), no = () => setOff(true); window.addEventListener("online", on); window.addEventListener("offline", no);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", no); }; }, []);
  return off ? <div className="offbar" role="status">No connection. You can keep working: session data and reports are saved on this device and sent when the connection returns.</div> : null;
}

const svg = d => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ICON = {
  clip: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4h6v3H9zM9 12h6M9 16h4" /></svg>,
  people: svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.2.8 3.5 2.800 3.500 5.500" /></>),
  book: svg(<><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 21V5M9 8h6" /></>),
  key: svg(<><circle cx="8" cy="14" r="4" /><path d="M11 11l9-9M16 6l3 3" /></>),
  out: svg(<><path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" /></>),
};

function Login() {
  const [mode, setMode] = useState("in");
  // A shared tablet remembers the account's email, so staff only type the password.
  const [known, setKnown] = useState(() => { try { return localStorage.getItem("ab:login-email") || ""; } catch { return ""; } });
  const [f, setF] = useState({ email: known, password: "", full_name: "" });
  const forget = () => { try { localStorage.removeItem("ab:login-email"); } catch { /* ignore */ } setKnown(""); setF({ ...f, email: "" }); };
  const [msg, setMsg] = useState("");
  const { busy, error, act } = useAction();
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = e => {
    e.preventDefault();
    setMsg("");
    act(async () => {
      if (mode === "in") {
        const { error } = await supabase.auth.signInWithPassword({ email: f.email, password: f.password });
        if (error) throw error;
        try { localStorage.setItem("ab:login-email", f.email); } catch { /* ignore */ }
      } else {
        const { data, error } = await supabase.auth.signUp({ email: f.email, password: f.password, options: { data: { full_name: f.full_name } } });
        if (error) throw error;
        if (!data.session) setMsg("Account created. Check your email to confirm, then sign in.");
      }
    });
  };
  return (
    <div className="gate">
      <form className="card" style={{ width: "100%", maxWidth: 380 }} onSubmit={submit}>
        <img src={logo} alt="Above & Beyond" style={{ height: 48 }} />
        <h1 style={{ margin: "16px 0 14px" }}>{mode === "in" ? "Sign in to session data" : "Create staff account"}</h1>
        {error && <div className="err">{error}</div>}
        {msg && <div className="ok">{msg}</div>}
        {mode === "up" && <Field label="Full name"><input required value={f.full_name} onChange={set("full_name")} /></Field>}
        {known && mode === "in"
          ? <p className="small muted" style={{ marginTop: 0 }}>Signed in as <b>{known}</b>. <a onClick={forget}>Use another account</a></p>
          : <Field label="Email"><input type="email" required value={f.email} onChange={set("email")} /></Field>}
        <Field label="Password"><input type="password" required minLength={8} value={f.password} onChange={set("password")} /></Field>
        <button className="btn primary" style={{ width: "100%" }} disabled={busy}>{busy ? "Processing…" : mode === "in" ? "Sign in" : "Sign up"}</button>
        <p className="small muted" style={{ textAlign: "center", marginBottom: 0 }}>
          {mode === "in" ? <>No account yet? <a onClick={() => setMode("up")}>Sign up</a></> : <>Already have an account? <a onClick={() => setMode("in")}>Sign in</a></>}
        </p>
      </form>
    </div>
  );
}

export default function App() {
  const hash = useHash();
  const [session, setSession] = useState(undefined);
  const [me, setMe] = useState(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user?.id;
  setCacheUser(userId);
  useEffect(() => {
    if (!userId) { setMe(undefined); return; }
    supabase.from("staff").select("*").eq("id", userId).maybeSingle()
      .then(({ data, error }) => {
        // With no signal, fall back to the staff record last seen on this device so
        // unsent work stays reachable. The server still enforces access on every save.
        const k = draftKey("me", userId);
        if (error) { const cached = readDraft(k); setMe(cached || { error: error.message }); return; }
        if (data) writeDraft(k, data);
        setMe(data || { missing: true });
      });
  }, [userId]);

  if (session === undefined) return null;
  if (!session) return <Login />;
  if (me === undefined) return null;

  if (me.error || me.missing || !me.active) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <div className="card" style={{ maxWidth: 440 }}>
          <img src={logo} alt="" style={{ height: 44 }} />
          <h1 style={{ marginTop: 12 }}>{me.error ? "Database not ready" : "Waiting for activation"}</h1>
          <div className="bar" />
          <p>{me.error
            ? `Could not read staff data (${me.error}). Make sure supabase/schema.sql has been run.`
            : me.missing
              ? "This account is not registered as staff. Make sure supabase/schema.sql was run before the account was created."
              : "Your account has been created but an admin has not activated it yet. Ask an admin to open the Team page and activate your account."}</p>
          <button className="btn" onClick={() => signOut()}>Sign out</button>
        </div>
      </div>
    );
  }

  const parts = hash.split("/").filter(Boolean); // e.g. ["clients", id, tab, sub]
  const top = parts[0] || "clients";
  if (top === "session" && parts[1]) return <Suspense fallback={wait}><Offline /><SessionBoard sessionId={parts[1]} me={me} /></Suspense>;
  if (top === "report" && parts[2]) return <Suspense fallback={wait}><Offline /><ReportEditor key={parts[3] || "edit"} clientId={parts[1]} reportId={parts[2]} me={me} startPreview={parts[3] === "preview"} /></Suspense>;

  // The page listing every child's assessments is for supervisors and admins only.
  const spv = isSpv(me);
  const nav = [...(spv ? [["intake", "/intake", "Assessment", ICON.clip]] : []), ["clients", "/clients", "Clients", ICON.people], ["repo", "/repo/curricula", "Library", ICON.book], ["team", "/team", "Team", ICON.key]];
  const links = nav.map(([k, path, label, icon]) => <a key={k} className={top === k || (k === "intake" && top === "assess") ? "on" : ""} onClick={() => go(path)}>{icon}{label}</a>);
  return (
    <div className="shell">
      <Offline />
      <header className="topbar">
        <div className="topbar-in">
          <a className="brand" onClick={() => go("/clients")}><img src={logo} alt="Above & Beyond" /></a>
          <nav className="topnav" aria-label="Main menu">{links}</nav>
          <div className="topuser"><span><b>{me.full_name}</b>{me.role}</span><button className="btn sm" onClick={() => signOut()}>Sign out</button></div>
        </div>
      </header>
      <main className="main">
        <div className="page"><Suspense fallback={wait}>
          {top === "clients" && !parts[1] && <Clients me={me} />}
          {top === "clients" && parts[1] && <ClientDetail clientId={parts[1]} tab={parts[2] || "overview"} sub={parts[3]} me={me} />}
          {top === "intake" && (spv ? <Intake /> : <div className="card muted">The Assessment page is for supervisors and admins only. Each child's assessments are on the Assessment tab of the client record.</div>)}
          {top === "assess" && parts[2] && <AssessmentRun type={parts[1]} clientId={parts[2]} me={me} />}
          {top === "repo" && <Repository tab={parts[1] || "curricula"} sub={parts[2]} me={me} />}
          {top === "team" && <Team me={me} />}
        </Suspense></div>
      </main>
      <nav className="bottomnav">{links}<a onClick={() => signOut()}>{ICON.out}Sign out</a></nav>
    </div>
  );
}
