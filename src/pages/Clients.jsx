import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, Avatar, go, useAction, Pill } from "../lib/ui.jsx";
import { CLIENT_STATUSES, CLIENT_SECTIONS, CLIENT_STATUS_COLORS, clientStatusLabel, ageText, fmtDate, todayStr } from "../lib/logic.js";

export function ClientForm({ initial, onSaved, onClose, intake }) {
  const [f, setF] = useState(initial || { full_name: "", nickname: "", date_of_birth: "", gender: "", status: "active", date_admitted: todayStr(), client_no: "", airtable_client_id: "", note: "" });
  const { busy, error, act } = useAction();
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const save = e => {
    e.preventDefault();
    act(async () => {
      const row = { ...f };
      ["date_of_birth", "date_admitted", "date_discharged"].forEach(k => { if (row[k] === "") row[k] = null; });
      delete row.id; delete row.created_at;
      const q = initial?.id ? supabase.from("clients").update(row).eq("id", initial.id) : supabase.from("clients").insert(row);
      const saved = await run(q.select().single());
      onSaved(saved);
    });
  };
  return (
    <Modal title={initial?.id ? "Ubah data klien" : intake ? "Daftarkan anak untuk asesmen" : "Klien baru"} onClose={onClose}>
      <form onSubmit={save}>
        {error && <div className="err">{error}</div>}
        <Field label="Nama lengkap"><input required value={f.full_name} onChange={set("full_name")} /></Field>
        <div className="grid2">
          <Field label="Nama panggilan"><input value={f.nickname || ""} onChange={set("nickname")} /></Field>
          <Field label="Tanggal lahir"><input type="date" value={f.date_of_birth || ""} onChange={set("date_of_birth")} /></Field>
          <Field label="Jenis kelamin"><select value={f.gender || ""} onChange={set("gender")}><option value="">Pilih…</option><option>Laki-laki</option><option>Perempuan</option></select></Field>
          <Field label="Status"><select value={f.status} onChange={set("status")}>{Object.entries(CLIENT_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}{!CLIENT_STATUSES[f.status] && <option value={f.status}>{clientStatusLabel(f.status)}</option>}</select></Field>
          <Field label="Tanggal masuk"><input type="date" value={f.date_admitted || ""} onChange={set("date_admitted")} /></Field>
          <Field label="Tanggal selesai"><input type="date" value={f.date_discharged || ""} onChange={set("date_discharged")} /></Field>
          <Field label="No. klien"><input value={f.client_no || ""} onChange={set("client_no")} /></Field>
          <Field label="Airtable record ID (opsional)"><input value={f.airtable_client_id || ""} onChange={set("airtable_client_id")} placeholder="rec…" /></Field>
        </div>
        <Field label="Catatan"><textarea value={f.note || ""} onChange={set("note")} /></Field>
        <button className="btn primary" disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button>
      </form>
    </Modal>
  );
}

export const StatusTag = ({ status }) => { const [c, bg] = CLIENT_STATUS_COLORS[status] || CLIENT_STATUS_COLORS.pending; return <Pill color={c} bg={bg}>{clientStatusLabel(status)}</Pill>; };

// Type a name to find a child. Used wherever a child has to be chosen from the whole list.
export function ClientPicker({ clients, value, onChange, placeholder = "Ketik nama anak" }) {
  const [q, setQ] = useState("");
  const chosen = clients.find(c => c.id === value);
  if (chosen) return (
    <div className="picked"><Avatar name={chosen.nickname || chosen.full_name} /><div className="grow"><b>{chosen.full_name}</b><div className="small muted">{[chosen.nickname, chosen.date_of_birth && ageText(chosen.date_of_birth), clientStatusLabel(chosen.status)].filter(Boolean).join(", ")}</div></div>
      <button type="button" className="btn sm" onClick={() => { onChange(""); setQ(""); }}>Ganti</button></div>);
  const hits = clients.filter(c => `${c.full_name} ${c.nickname || ""} ${c.client_no || ""}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  return (
    <div className="picker">
      <input className="input" style={{ margin: 0 }} autoFocus placeholder={placeholder} aria-label="Cari anak" value={q} onChange={e => setQ(e.target.value)} />
      <div className="picker-list">{hits.length ? hits.map(c => (
        <button type="button" key={c.id} onClick={() => onChange(c.id)}><b>{c.full_name}</b><span className="small muted">{[c.nickname, c.date_of_birth && ageText(c.date_of_birth), clientStatusLabel(c.status)].filter(Boolean).join(", ")}</span></button>))
        : <div className="small muted" style={{ padding: 10 }}>Tidak ada nama yang cocok.</div>}</div>
    </div>);
}

const dmy = d => d.slice(0, 10).split("-").reverse().join("/");     // 19/07/2024, as on the Blüm cards
const SORTS = { recent: "Terbaru dibuat", name: "Nama A-Z", youngest: "Usia termuda" };
const pref = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };

export default function Clients() {
  const state = useLoad(async () => {
    const [clients, targets, recs, links, staff] = await Promise.all([
      run(supabase.from("clients").select("*").order("full_name")),
      run(supabase.from("targets").select("client_id,status").eq("status", "in_acquisition")),
      run(supabase.from("recommendations").select("client_id,status").eq("status", "new")),
      run(supabase.from("client_staff").select("client_id,staff_id")),
      run(supabase.from("staff").select("id,full_name").order("full_name")),
    ]);
    const count = rows => rows.reduce((m, r) => ({ ...m, [r.client_id]: (m[r.client_id] || 0) + 1 }), {});
    return { clients, active: count(targets), waiting: count(recs), links, staff };
  }, []);
  const [q, setQ] = useState("");
  const [status, setStatusRaw] = useState(() => pref("ab:clients-status", "active"));
  const setStatus = v => { setStatusRaw(v); setQ(""); try { localStorage.setItem("ab:clients-status", v); } catch { /* private mode */ } };
  const [therapist, setTherapist] = useState("");
  const [sort, setSort] = useState("recent");
  const [view, setViewRaw] = useState(() => pref("ab:clients-view", "card"));
  const setView = v => { setViewRaw(v); try { localStorage.setItem("ab:clients-view", v); } catch { /* private mode */ } };
  const [adding, setAdding] = useState(false);
  const open = c => go(`/clients/${c.id}/overview`);
  return (
    <>
      <div className="row spread" style={{ marginBottom: 16 }}>
        <div className="row"><h1 style={{ margin: 0 }}>Klien</h1>
          <div className="seg">{[["card", "Card"], ["table", "Table"]].map(([k, v]) => <button key={k} className={view === k ? "on" : ""} onClick={() => setView(k)}>{v}</button>)}</div></div>
        <button className="btn primary" onClick={() => setAdding(true)}>Tambah klien</button>
      </div>
      <Loader state={state}>{({ clients, active, waiting, links, staff }) => {
        const names = Object.fromEntries(staff.map(s => [s.id, s.full_name]));
        const team = id => links.filter(l => l.client_id === id).map(l => names[l.staff_id]).filter(Boolean);
        const text = q.trim();
        const sections = { ...CLIENT_SECTIONS, ...(clients.some(c => c.status === "on_hold") ? { on_hold: "Ditunda" } : {}) };
        const rows = clients.filter(c =>
          (text ? true : c.status === status) &&      // a search looks through every section
          (!therapist || links.some(l => l.client_id === c.id && l.staff_id === therapist)) &&
          `${c.full_name} ${c.nickname || ""}`.toLowerCase().includes(q.toLowerCase()))
          .sort((a, b) => sort === "name" ? a.full_name.localeCompare(b.full_name) : sort === "youngest" ? (b.date_of_birth || "").localeCompare(a.date_of_birth || "") : (b.created_at || "").localeCompare(a.created_at || ""));
        return (<div className="lib">
          <nav className="lib-nav" aria-label="Status klien">
            <div className="lib-tabs">{Object.entries(sections).map(([k, v]) => (
              <a key={k} role="button" className={!text && status === k ? "on" : ""} onClick={() => setStatus(k)}><span className="grow">{v}</span><span className="small muted">{clients.filter(c => c.status === k).length}</span></a>))}</div>
          </nav>
          <div className="lib-main">
          <div className="row" style={{ marginBottom: 14 }}>
            <input className="input grow" style={{ margin: 0, maxWidth: 320 }} placeholder="Cari nama di semua status" value={q} onChange={e => setQ(e.target.value)} />
            <select className="input" style={{ margin: 0, width: "auto" }} aria-label="Terapis" value={therapist} onChange={e => setTherapist(e.target.value)}>
              <option value="">Semua terapis</option>{staff.map(s => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
            <select className="input" style={{ margin: 0, width: "auto" }} aria-label="Urutkan" value={sort} onChange={e => setSort(e.target.value)}>
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <span className="small muted">{text ? `${rows.length} hasil di semua status` : `${rows.length} klien, ${sections[status] || ""}`}</span>
          </div>
          {!rows.length ? <div className="card muted">{clients.length ? text || therapist ? "Tidak ada klien yang cocok dengan pencarian ini." : "Tidak ada klien di bagian ini." : "Belum ada klien. Tambahkan klien pertama untuk mulai mencatat sesi."}</div>
          : view === "table" ? <div className="card" style={{ overflowX: "auto" }}><table className="t">
              <thead><tr><th>Nama</th><th>Panggilan</th><th>Status</th><th>Usia</th><th>Tanggal lahir</th><th>Jenis kelamin</th><th>Terapis</th></tr></thead>
              <tbody>{rows.map(c => (
                <tr key={c.id} style={{ cursor: "pointer" }} onClick={() => open(c)}><td><b>{c.full_name}</b></td><td>{c.nickname || "-"}</td><td><StatusTag status={c.status} /></td>
                  <td>{c.date_of_birth ? ageText(c.date_of_birth) : "-"}</td><td>{c.date_of_birth ? dmy(c.date_of_birth) : "-"}</td><td>{c.gender || "-"}</td><td className="muted">{team(c.id).join(", ") || "-"}</td></tr>))}</tbody>
            </table></div>
          : <div className="people">{rows.map(c => (
            <div key={c.id} className="person" role="link" tabIndex={0} onClick={() => open(c)} onKeyDown={e => { if (e.key === "Enter") open(c); }}>
              <Avatar name={c.nickname || c.full_name} />
              <div className="grow">
                <b>{c.full_name}</b>
                {c.nickname && <div className="small muted">{c.nickname}</div>}
                <div className="small muted">{c.date_of_birth ? `${dmy(c.date_of_birth)} - ${ageText(c.date_of_birth)}` : "Tanggal lahir belum diisi"}</div>
                <div className="row small" style={{ marginTop: 6, gap: 6 }}>
                  <StatusTag status={c.status} />
                  {c.status !== "pending" && c.status !== "assessment_only" && <span className="muted">{active[c.id] || 0} program berjalan</span>}
                  {waiting[c.id] > 0 && <span className="pill flag">{waiting[c.id]} perlu keputusan</span>}
                </div>
                <div className="row small ther" style={{ marginTop: 8, gap: 4 }}>{team(c.id).length ? team(c.id).map(n => <span key={n} className="ttag">{n}</span>) : <span className="muted">Belum ada terapis</span>}</div>
              </div>
            </div>
          ))}</div>}
          </div>
        </div>);
      }}</Loader>
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={c => go(`/clients/${c.id}/program`)} />}
    </>
  );
}
