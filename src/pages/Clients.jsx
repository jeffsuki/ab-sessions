import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, Avatar, go, useAction, Pill } from "../lib/ui.jsx";
import { isSpv, canOpenClient, CLIENT_STATUSES, CLIENT_SECTIONS, CLIENT_STATUS_COLORS, clientStatusLabel, ageText, fmtDate, todayStr } from "../lib/logic.js";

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
    <Modal title={initial?.id ? "Edit client details" : intake ? "Register a child for assessment" : "New client"} onClose={onClose}>
      <form onSubmit={save}>
        {error && <div className="err">{error}</div>}
        <Field label="Full name"><input required value={f.full_name} onChange={set("full_name")} /></Field>
        <div className="grid2">
          <Field label="Nickname"><input value={f.nickname || ""} onChange={set("nickname")} /></Field>
          <Field label="Date of birth"><input type="date" value={f.date_of_birth || ""} onChange={set("date_of_birth")} /></Field>
          <Field label="Gender"><select value={f.gender || ""} onChange={set("gender")}><option value="">Choose…</option><option>Male</option><option>Female</option></select></Field>
          <Field label="Status"><select value={f.status} onChange={set("status")}>{Object.entries(CLIENT_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}{!CLIENT_STATUSES[f.status] && <option value={f.status}>{clientStatusLabel(f.status)}</option>}</select></Field>
          <Field label="Date admitted"><input type="date" value={f.date_admitted || ""} onChange={set("date_admitted")} /></Field>
          <Field label="End date"><input type="date" value={f.date_discharged || ""} onChange={set("date_discharged")} /></Field>
          <Field label="Client no."><input value={f.client_no || ""} onChange={set("client_no")} /></Field>
          <Field label="Airtable record ID (optional)"><input value={f.airtable_client_id || ""} onChange={set("airtable_client_id")} placeholder="rec…" /></Field>
        </div>
        <Field label="Notes"><textarea value={f.note || ""} onChange={set("note")} /></Field>
        <button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </Modal>
  );
}

export const StatusTag = ({ status }) => { const [c, bg] = CLIENT_STATUS_COLORS[status] || CLIENT_STATUS_COLORS.pending; return <Pill color={c} bg={bg}>{clientStatusLabel(status)}</Pill>; };

// Type a name to find a child. Used wherever a child has to be chosen from the whole list.
export function ClientPicker({ clients, value, onChange, placeholder = "Type the child's name" }) {
  const [q, setQ] = useState("");
  const chosen = clients.find(c => c.id === value);
  if (chosen) return (
    <div className="picked"><Avatar name={chosen.nickname || chosen.full_name} /><div className="grow"><b>{chosen.full_name}</b><div className="small muted">{[chosen.nickname, chosen.date_of_birth && ageText(chosen.date_of_birth), clientStatusLabel(chosen.status)].filter(Boolean).join(", ")}</div></div>
      <button type="button" className="btn sm" onClick={() => { onChange(""); setQ(""); }}>Change</button></div>);
  const hits = clients.filter(c => `${c.full_name} ${c.nickname || ""} ${c.client_no || ""}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  return (
    <div className="picker">
      <input className="input" style={{ margin: 0 }} autoFocus placeholder={placeholder} aria-label="Find child" value={q} onChange={e => setQ(e.target.value)} />
      <div className="picker-list">{hits.length ? hits.map(c => (
        <button type="button" key={c.id} onClick={() => onChange(c.id)}><b>{c.full_name}</b><span className="small muted">{[c.nickname, c.date_of_birth && ageText(c.date_of_birth), clientStatusLabel(c.status)].filter(Boolean).join(", ")}</span></button>))
        : <div className="small muted" style={{ padding: 10 }}>No matching names.</div>}</div>
    </div>);
}

const dmy = d => d.slice(0, 10).split("-").reverse().join("/");     // 19/07/2024, as on the Blüm cards
const SORTS = { recent: "Newest first", name: "Name A-Z", youngest: "Youngest first" };
const pref = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };

export default function Clients({ me }) {
  const state = useLoad(async () => {
    const [clients, targets, recs, links, staff, mine] = await Promise.all([
      run(supabase.from("clients").select("*").order("full_name")),
      run(supabase.from("targets").select("client_id,status").eq("status", "in_acquisition")),
      run(supabase.from("recommendations").select("client_id,status,kind").eq("status", "new")),
      run(supabase.from("client_staff").select("client_id,staff_id")),
      run(supabase.from("staff").select("id,full_name").order("full_name")),
      isSpv(me) ? Promise.resolve([]) : run(supabase.from("sessions").select("client_id").eq("staff_id", me?.id)),
    ]);
    const count = rows => rows.reduce((m, r) => ({ ...m, [r.client_id]: (m[r.client_id] || 0) + 1 }), {});
    return { clients, active: count(targets), waiting: count(recs), mfail: count(recs.filter(r => r.kind === "maintenance_failed")), links, staff, mine: [...new Set(mine.map(r => r.client_id))] };
  }, [], "clients");
  const [q, setQ] = useState("");
  const [status, setStatusRaw] = useState(() => pref("ab:clients-status", "active"));
  const setStatus = v => { setStatusRaw(v); setQ(""); try { localStorage.setItem("ab:clients-status", v); } catch { /* private mode */ } };
  const [therapist, setTherapist] = useState("");
  const [sort, setSort] = useState("recent");
  const [view, setViewRaw] = useState(() => pref("ab:clients-view", "card"));
  const setView = v => { setViewRaw(v); try { localStorage.setItem("ab:clients-view", v); } catch { /* private mode */ } };
  const [adding, setAdding] = useState(false);
  const [locked, setLocked] = useState(false);
  const open = (c, mine) => { if (canOpenClient(me, c, mine)) go(`/clients/${c.id}/overview`); else { setLocked(c.full_name); setTimeout(() => setLocked(false), 5000); } };
  return (
    <>
      <div className="row spread" style={{ marginBottom: 16 }}>
        <div className="row"><h1 style={{ margin: 0 }}>Clients</h1>
          <div className="seg">{[["card", "Card"], ["table", "Table"]].map(([k, v]) => <button key={k} className={view === k ? "on" : ""} onClick={() => setView(k)}>{v}</button>)}</div></div>
        <button className="btn primary" onClick={() => setAdding(true)}>Add client</button>
      </div>
      <Loader state={state}>{({ clients, active, waiting, mfail = {}, links, staff, mine }) => {
        const names = Object.fromEntries(staff.map(s => [s.id, s.full_name]));
        const team = id => links.filter(l => l.client_id === id).map(l => names[l.staff_id]).filter(Boolean);
        const text = q.trim();
        const sections = Object.fromEntries(Object.entries({ ...CLIENT_SECTIONS, ...(clients.some(c => c.status === "on_hold") ? { on_hold: "On hold" } : {}) }).filter(([k]) => k !== "assessment_only" || isSpv(me)));
        const rows = clients.filter(c =>
          (c.status !== "assessment_only" || isSpv(me)) &&
          (text ? true : c.status === status) &&      // a search looks through every section
          (!therapist || links.some(l => l.client_id === c.id && l.staff_id === therapist)) &&
          `${c.full_name} ${c.nickname || ""}`.toLowerCase().includes(q.toLowerCase()))
          .sort((a, b) => sort === "name" ? a.full_name.localeCompare(b.full_name) : sort === "youngest" ? (b.date_of_birth || "").localeCompare(a.date_of_birth || "") : (b.created_at || "").localeCompare(a.created_at || ""));
        return (<div className="lib">
          <nav className="lib-nav" aria-label="Client status">
            <div className="lib-tabs">{Object.entries(sections).map(([k, v]) => (
              <a key={k} role="button" className={!text && status === k ? "on" : ""} onClick={() => setStatus(k)}><span className="grow">{v}</span><span className="small muted">{clients.filter(c => c.status === k).length}</span></a>))}</div>
          </nav>
          <div className="lib-main">
          <div className="row" style={{ marginBottom: 14 }}>
            <input className="input grow" style={{ margin: 0, maxWidth: 320 }} placeholder="Search name in all statuses" value={q} onChange={e => setQ(e.target.value)} />
            <select className="input" style={{ margin: 0, width: "auto" }} aria-label="Therapist" value={therapist} onChange={e => setTherapist(e.target.value)}>
              <option value="">All therapists</option>{staff.map(s => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
            <select className="input" style={{ margin: 0, width: "auto" }} aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)}>
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <span className="small muted">{text ? `${rows.length} results in all statuses` : `${rows.length} clients, ${sections[status] || ""}`}</span>
          </div>
          {locked && <div className="card" role="status" style={{ marginBottom: 12 }}>{locked}'s file is closed. Only supervisors, admins and therapists who have run a session with this child can open a discharged client.</div>}
          {!rows.length ? <div className="card muted">{clients.length ? text || therapist ? "No clients match this search." : "No clients in this section." : "No clients yet. Add the first client to start recording sessions."}</div>
          : view === "table" ? <div className="card" style={{ overflowX: "auto" }}><table className="t">
              <thead><tr><th>Name</th><th>Nickname</th><th>Status</th><th>Age</th><th>Date of birth</th><th>Gender</th><th>Therapist</th></tr></thead>
              <tbody>{rows.map(c => (
                <tr key={c.id} className={canOpenClient(me, c, mine) ? "" : "locked"} style={{ cursor: canOpenClient(me, c, mine) ? "pointer" : "not-allowed" }} onClick={() => open(c, mine)}><td><b>{c.full_name}</b></td><td>{c.nickname || "-"}</td><td><StatusTag status={c.status} /></td>
                  <td>{c.date_of_birth ? ageText(c.date_of_birth) : "-"}</td><td>{c.date_of_birth ? dmy(c.date_of_birth) : "-"}</td><td>{c.gender || "-"}</td><td className="muted">{team(c.id).join(", ") || "-"}</td></tr>))}</tbody>
            </table></div>
          : <div className="people">{rows.map(c => (
            <div key={c.id} className={`person${canOpenClient(me, c, mine) ? "" : " locked"}`} role="link" aria-disabled={!canOpenClient(me, c, mine)} tabIndex={0} onClick={() => open(c, mine)} onKeyDown={e => { if (e.key === "Enter") open(c, mine); }}>
              <Avatar name={c.nickname || c.full_name} />
              <div className="grow">
                <b>{c.full_name}</b>
                {c.nickname && <div className="small muted">{c.nickname}</div>}
                <div className="small muted">{c.date_of_birth ? `${dmy(c.date_of_birth)} - ${ageText(c.date_of_birth)}` : "Date of birth not entered"}</div>
                <div className="row small" style={{ marginTop: 6, gap: 6 }}>
                  <StatusTag status={c.status} />
                  {c.status !== "pending" && c.status !== "assessment_only" && <span className="muted">{active[c.id] || 0} programs running</span>}
                  {waiting[c.id] > 0 && <span className="pill flag">{waiting[c.id]} need a decision</span>}
                  {mfail[c.id] > 0 && <span className="palert" style={{ cursor: "inherit" }}>{mfail[c.id]} maintenance failed</span>}
                </div>
                <div className="row small ther" style={{ marginTop: 8, gap: 4 }}>{team(c.id).length ? team(c.id).map(n => <span key={n} className="ttag">{n}</span>) : <span className="muted">No therapist yet</span>}</div>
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
