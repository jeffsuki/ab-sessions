import { isSpv } from "./lib/logic.js";
import { useEffect, useState } from "react";
import { supabase } from "./supabase.js";
import { useHash, go, Field, useAction } from "./lib/ui.jsx";
import logo from "./assets/logo.png";
import Clients from "./pages/Clients.jsx";
import ClientDetail from "./pages/ClientDetail.jsx";
import { draftKey, readDraft, writeDraft } from "./lib/localFirst.js";
import ReportEditor from "./pages/ReportEditor.jsx";
import SessionBoard from "./pages/SessionBoard.jsx";
import Repository from "./pages/Repository.jsx";
import Intake from "./pages/Intake.jsx";
import AssessmentRun from "./pages/AssessmentRun.jsx";
import Team from "./pages/Team.jsx";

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
        if (!data.session) setMsg("Akun dibuat. Cek email untuk konfirmasi, lalu masuk.");
      }
    });
  };
  return (
    <div className="gate">
      <form className="card" style={{ width: "100%", maxWidth: 380 }} onSubmit={submit}>
        <img src={logo} alt="Above & Beyond" style={{ height: 48 }} />
        <h1 style={{ margin: "16px 0 14px" }}>{mode === "in" ? "Masuk ke data sesi" : "Buat akun staf"}</h1>
        {error && <div className="err">{error}</div>}
        {msg && <div className="ok">{msg}</div>}
        {mode === "up" && <Field label="Nama lengkap"><input required value={f.full_name} onChange={set("full_name")} /></Field>}
        {known && mode === "in"
          ? <p className="small muted" style={{ marginTop: 0 }}>Masuk sebagai <b>{known}</b>. <a onClick={forget}>Pakai akun lain</a></p>
          : <Field label="Email"><input type="email" required value={f.email} onChange={set("email")} /></Field>}
        <Field label="Password"><input type="password" required minLength={8} value={f.password} onChange={set("password")} /></Field>
        <button className="btn primary" style={{ width: "100%" }} disabled={busy}>{busy ? "Memproses…" : mode === "in" ? "Masuk" : "Daftar"}</button>
        <p className="small muted" style={{ textAlign: "center", marginBottom: 0 }}>
          {mode === "in" ? <>Belum punya akun? <a onClick={() => setMode("up")}>Daftar</a></> : <>Sudah punya akun? <a onClick={() => setMode("in")}>Masuk</a></>}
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
          <h1 style={{ marginTop: 12 }}>{me.error ? "Database belum siap" : "Menunggu aktivasi"}</h1>
          <div className="bar" />
          <p>{me.error
            ? `Tidak bisa membaca data staf (${me.error}). Pastikan supabase/schema.sql sudah dijalankan.`
            : me.missing
              ? "Akun ini belum terdaftar sebagai staf. Pastikan supabase/schema.sql dijalankan sebelum akun dibuat."
              : "Akun Anda sudah dibuat, tetapi belum diaktifkan oleh admin. Minta admin membuka halaman Tim dan mengaktifkan akun Anda."}</p>
          <button className="btn" onClick={() => supabase.auth.signOut()}>Keluar</button>
        </div>
      </div>
    );
  }

  const parts = hash.split("/").filter(Boolean); // e.g. ["clients", id, tab, sub]
  const top = parts[0] || "clients";
  if (top === "session" && parts[1]) return <SessionBoard sessionId={parts[1]} me={me} />;
  if (top === "report" && parts[2]) return <ReportEditor clientId={parts[1]} reportId={parts[2]} me={me} />;

  // The page listing every child's assessments is for supervisors and admins only.
  const spv = isSpv(me);
  const nav = [...(spv ? [["intake", "/intake", "Asesmen", ICON.clip]] : []), ["clients", "/clients", "Klien", ICON.people], ["repo", "/repo/curricula", "Pustaka", ICON.book], ["team", "/team", "Tim", ICON.key]];
  const links = nav.map(([k, path, label, icon]) => <a key={k} className={top === k || (k === "intake" && top === "assess") ? "on" : ""} onClick={() => go(path)}>{icon}{label}</a>);
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-in">
          <a className="brand" onClick={() => go("/clients")}><img src={logo} alt="Above & Beyond" /></a>
          <nav className="topnav" aria-label="Menu utama">{links}</nav>
          <div className="topuser"><span><b>{me.full_name}</b>{me.role}</span><button className="btn sm" onClick={() => supabase.auth.signOut()}>Keluar</button></div>
        </div>
      </header>
      <main className="main">
        <div className="page">
          {top === "clients" && !parts[1] && <Clients me={me} />}
          {top === "clients" && parts[1] && <ClientDetail clientId={parts[1]} tab={parts[2] || "overview"} sub={parts[3]} me={me} />}
          {top === "intake" && (spv ? <Intake /> : <div className="card muted">Halaman Asesmen hanya untuk supervisor dan admin. Asesmen tiap anak ada di tab Asesmen pada data klien.</div>)}
          {top === "assess" && parts[2] && <AssessmentRun type={parts[1]} clientId={parts[2]} me={me} />}
          {top === "repo" && <Repository tab={parts[1] || "curricula"} sub={parts[2]} me={me} />}
          {top === "team" && <Team me={me} />}
        </div>
      </main>
      <nav className="bottomnav">{links}<a onClick={() => supabase.auth.signOut()}>{ICON.out}Keluar</a></nav>
    </div>
  );
}
