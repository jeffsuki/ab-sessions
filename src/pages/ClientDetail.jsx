import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, StatusPill, Pill, Avatar, Dots, go, useAction } from "../lib/ui.jsx";
import { clientStatusLabel, REC_KINDS, METHODS, ageText, fmtDate, goalText, cumulativeMastered, metric, masteryProgress, maintenanceDue, todayStr } from "../lib/logic.js";
import { startSession, decideRecommendation, downloadBlob, loadHistory } from "../lib/data.js";
import { chartSvg } from "../lib/chart.js";
import { ClientForm } from "./Clients.jsx";
import ClientTargets from "./ClientTargets.jsx";
import ClientReports from "./ClientReports.jsx";
import ClientAssessment from "./ClientAssessment.jsx";
import ClientBinder, { PARTS } from "./ClientBinder.jsx";

const PROFILE_FIELDS = [["father", "Nama ayah"], ["mother", "Nama ibu"], ["guardian_phone", "No. HP orang tua"], ["school", "Sekolah"], ["siblings", "Saudara kandung"], ["background", "Riwayat & catatan asesmen"]];

function Profile({ ctx }) {
  const { client, staff, assigned } = ctx;
  const [edit, setEdit] = useState(false);
  const [profile, setProfile] = useState(null);
  const [abc, setAbc] = useState(null);
  const abcState = useLoad(() => run(supabase.from("abc_records").select("*").eq("client_id", client.id).order("occurred_at", { ascending: false })), [client.id]);
  const { busy, error, act } = useAction();
  const toggleStaff = s => act(async () => {
    await run(assigned.includes(s.id) ? supabase.from("client_staff").delete().eq("client_id", client.id).eq("staff_id", s.id) : supabase.from("client_staff").insert({ client_id: client.id, staff_id: s.id }));
    await ctx.reload();
  });
  const p = client.profile || {};
  return (
    <>
      {error && <div className="err">{error}</div>}
      <div className="card">
        <div className="row spread"><h2>Data dasar</h2><button className="btn sm" onClick={() => setEdit(true)}>Ubah</button></div>
        <div className="grid3">
          {[["Nama lengkap", client.full_name], ["Panggilan", client.nickname], ["Tanggal lahir", client.date_of_birth && `${fmtDate(client.date_of_birth)} (${ageText(client.date_of_birth)})`],
            ["Jenis kelamin", client.gender], ["Status", clientStatusLabel(client.status)], ["Tanggal masuk", client.date_admitted && fmtDate(client.date_admitted)],
            ["Tanggal selesai", client.date_discharged && fmtDate(client.date_discharged)], ["No. klien", client.client_no], ["Airtable ID", client.airtable_client_id]].map(([k, v]) => (
            <div key={k}><div className="small muted">{k}</div>{v || "-"}</div>))}
        </div>
        {client.note && <p className="muted">{client.note}</p>}
      </div>
      <div className="card">
        <div className="row spread"><h2>Keluarga &amp; latar belakang</h2><button className="btn sm" onClick={() => setProfile({ ...p })}>Ubah</button></div>
        <div className="grid2">{PROFILE_FIELDS.map(([k, label]) => <div key={k}><div className="small muted">{label}</div><span style={{ whiteSpace: "pre-wrap" }}>{p[k] || "-"}</span></div>)}</div>
      </div>
      <div className="card">
        <h2>Terapis yang ditugaskan</h2>
        <div className="row">{staff.filter(s => s.active).map(s => (
          <label key={s.id} className="switch"><input type="checkbox" disabled={busy} checked={assigned.includes(s.id)} onChange={() => toggleStaff(s)} />{s.full_name}</label>))}</div>
      </div>
      <div className="card">
        <div className="row spread"><h2>ABC data</h2><button className="btn sm" onClick={() => setAbc({ antecedent: "", behavior: "", consequence: "", reason: "" })}>+ Tambah</button></div>
        <Loader state={abcState}>{rows => rows.length ? (
          <table className="t"><thead><tr><th>Waktu</th><th>Antecedent</th><th>Behavior</th><th>Consequence</th><th>Fungsi</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.id}><td>{fmtDate(r.occurred_at)}{r.session_id && <div className="small muted">saat sesi</div>}</td><td>{r.antecedent}</td><td>{r.behavior}</td><td>{r.consequence || "-"}</td><td>{r.reason || "-"}</td></tr>)}</tbody></table>
        ) : <div className="muted">Belum ada catatan ABC.</div>}</Loader>
      </div>
      {edit && <ClientForm initial={client} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); ctx.reload(); }} />}
      {profile && <Modal title="Keluarga & latar belakang" onClose={() => setProfile(null)}>
        <form onSubmit={e => { e.preventDefault(); act(async () => { await run(supabase.from("clients").update({ profile }).eq("id", client.id)); setProfile(null); await ctx.reload(); }); }}>
          {PROFILE_FIELDS.map(([k, label]) => <Field key={k} label={label}>{k === "background" ? <textarea value={profile[k] || ""} onChange={e => setProfile({ ...profile, [k]: e.target.value })} /> : <input value={profile[k] || ""} onChange={e => setProfile({ ...profile, [k]: e.target.value })} />}</Field>)}
          <button className="btn primary" disabled={busy}>Simpan</button>
        </form></Modal>}
      {abc && <Modal title="Catat ABC data" onClose={() => setAbc(null)}>
        <form onSubmit={e => { e.preventDefault(); act(async () => { await run(supabase.from("abc_records").insert({ ...abc, client_id: client.id, staff_id: ctx.me.id })); setAbc(null); await abcState.reload(); }); }}>
          <Field label="Antecedent"><textarea required value={abc.antecedent} onChange={e => setAbc({ ...abc, antecedent: e.target.value })} /></Field>
          <Field label="Behavior"><textarea required value={abc.behavior} onChange={e => setAbc({ ...abc, behavior: e.target.value })} /></Field>
          <Field label="Consequence"><textarea value={abc.consequence} onChange={e => setAbc({ ...abc, consequence: e.target.value })} /></Field>
          <Field label="Kemungkinan fungsi perilaku"><input value={abc.reason} onChange={e => setAbc({ ...abc, reason: e.target.value })} /></Field>
          <button className="btn primary" disabled={busy}>Simpan</button>
        </form></Modal>}
    </>
  );
}

function Sessions({ ctx }) {
  const { client, targets } = ctx;
  const state = useLoad(() => run(supabase.from("sessions").select("*").eq("client_id", client.id).order("started_at", { ascending: false })), [client.id]);
  const { busy, error, act } = useAction();
  const staff = Object.fromEntries(ctx.staff.map(s => [s.id, s.full_name]));
  const duration = s => { if (!s.ended_at) return "-"; const m = Math.round((new Date(s.ended_at) - new Date(s.started_at)) / 60000); return m >= 60 ? `${Math.floor(m / 60)} j ${m % 60} mnt` : `${m} mnt`; };
  const remove = s => { if (window.confirm(`Hapus sesi ${fmtDate(s.session_date)} beserta seluruh datanya? Tindakan ini tidak bisa dibatalkan.`)) act(async () => { await run(supabase.from("sessions").delete().eq("id", s.id)); await state.reload(); }); };
  const exportCsv = () => act(async () => {
    const rows = await run(supabase.from("session_entries").select("value,success,data,comment,target_id,sessions!inner(session_date,status,staff_id)").eq("recorded", true).eq("sessions.client_id", client.id).eq("sessions.status", "completed"));
    const byId = Object.fromEntries(targets.map(t => [t.id, t]));
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Tanggal", "Target", "Method", "Hasil", "Nilai", "Goal tercapai", "Dicatat oleh", "Komentar"].join(",")];
    rows.sort((a, b) => (a.sessions.session_date < b.sessions.session_date ? -1 : 1)).forEach(r => {
      const t = byId[r.target_id]; if (!t) return;
      lines.push([r.sessions.session_date, t.title, METHODS[t.method], metric(t, r.data).display, r.value, r.success ? "ya" : "tidak", staff[r.sessions.staff_id], r.comment].map(q).join(","));
    });
    downloadBlob(new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" }), `Sesi_${client.full_name.replace(/\s+/g, "_")}.csv`);
  });
  return (
    <>
      {error && <div className="err">{error}</div>}
      <div className="row spread" style={{ marginBottom: 12 }}>
        <span className="small muted">Sesi baru memuat semua program In acquisition, ditambah program Mastered yang jadwal maintenance-nya sudah tiba.</span>
        <button className="btn" disabled={busy} onClick={exportCsv}>Unduh data sesi (CSV)</button>
      </div>
      <Loader state={state}>{rows => rows.length ? (
        <div className="card"><table className="t">
          <thead><tr><th>Tanggal</th><th>Status</th><th>Durasi</th><th>Terapis</th><th>Catatan</th><th /></tr></thead>
          <tbody>{rows.map(s => (
            <tr key={s.id}><td>{fmtDate(s.session_date)}</td>
              <td>{s.status === "completed" ? <Pill color="#3F7613" bg="#EDF7DF">Selesai</Pill> : <Pill color="#1B5E97" bg="#E6F1FA">Berlangsung</Pill>}</td>
              <td>{duration(s)}</td><td>{staff[s.staff_id] || "-"}</td><td className="muted">{s.note || "-"}</td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => go(`/session/${s.id}`)}>{s.status === "completed" ? "Lihat" : "Lanjutkan"}</button>{" "}
                {ctx.me.role !== "therapist" && <button className="btn sm danger" onClick={() => remove(s)}>Hapus</button>}</td></tr>))}</tbody>
        </table></div>
      ) : <div className="card muted">Belum ada sesi.</div>}</Loader>
    </>
  );
}

function Overview({ ctx }) {
  const { client, targets } = ctx;
  const items = targets.filter(t => t.kind !== "group");
  const groupName = Object.fromEntries(targets.filter(t => t.kind === "group").map(t => [t.id, t.title]));
  const running = items.filter(t => t.status === "in_acquisition");
  const mastered = items.filter(t => t.status === "mastered");
  const state = useLoad(async () => {
    const [recs, history] = await Promise.all([
      run(supabase.from("recommendations").select("*").eq("client_id", client.id).order("created_at", { ascending: false })),
      loadHistory(running.concat(mastered).map(t => t.id)),
    ]);
    return { recs, history };
  }, [client.id, targets]);
  const { busy, error, act } = useAction();
  const [showPast, setShowPast] = useState(false);
  const byId = Object.fromEntries(targets.map(t => [t.id, t]));
  const cur = Object.fromEntries(ctx.curricula.map(c => [c.id, c]));
  const staff = Object.fromEntries(ctx.staff.map(s => [s.id, s.full_name]));
  const decide = (rec, accept) => act(async () => { await decideRecommendation(rec, accept, byId, ctx.me); await ctx.reload(); });

  return (
    <Loader state={state}>{({ recs, history }) => {
      const open = recs.filter(r => r.status === "new"), past = recs.filter(r => r.status !== "new");
      const due = mastered.filter(t => maintenanceDue(t, history[t.id]?.at(-1)?.date, todayStr()));
      return (
        <>
          {error && <div className="err">{error}</div>}
          {open.length > 0 && (
            <div className="decide">
              <h2>Perlu keputusan ({open.length})</h2>
              <div className="list">{open.map(r => {
                const t = byId[r.target_id];
                return (
                  <div key={r.id} className="item">
                    <div className="grow"><b>{t ? t.title : "Program sudah dihapus"}</b><div className="small muted">{REC_KINDS[r.kind].label}{t && `. Kriteria: ${goalText(t)}`}</div></div>
                    <StatusPill status={r.from_status} /><span aria-hidden="true">ke</span><StatusPill status={r.to_status} />
                    <button className="btn sm" disabled={busy} onClick={() => decide(r, false)}>Abaikan</button>
                    <button className="btn sm primary" disabled={busy} onClick={() => decide(r, true)}>Terima</button>
                  </div>);
              })}</div>
            </div>
          )}
          <div className="stats">
            <div className="stat"><b>{running.length}</b>Program berjalan</div>
            <div className="stat s-ok"><b>{mastered.length}</b>Sudah mastered</div>
            <div className="stat s-wait"><b>{items.filter(t => t.status === "pending").length}</b>Menunggu giliran</div>
            <div className="stat s-due"><b>{due.length}</b>Maintenance jatuh tempo</div>
          </div>
          <div className="card">
            <h2>Program berjalan</h2>
            {running.length ? <div className="list" style={{ marginBottom: 0 }}>{running.map(t => {
              const p = masteryProgress(t, history[t.id] || []);
              return (
                <div key={t.id} className="item click cbar" style={{ "--c": cur[t.curriculum_id]?.color || "#C3CCD8" }} onClick={() => go(`/clients/${client.id}/program/${t.id}`)}>
                  <div className="grow"><b>{t.group_id ? `${groupName[t.group_id] || "Grup"}: ${t.title}` : t.title}</b><div className="small muted">{goalText(t)}</div></div>
                  <Dots recent={p.recent} />
                  {t.rec_rule !== "off" && <span className="toward" title="Sesi yang sudah memenuhi kriteria menuju mastery">
                    {p.need <= 8 && <span className="steps" aria-hidden="true">{Array.from({ length: p.need }, (_, i) => <i key={i} className={i < p.done ? "y" : ""} />)}</span>}
                    <span className="small muted">{p.done} dari {p.need} sesi</span></span>}
                </div>);
            })}</div> : <div className="muted">Belum ada program berjalan. Buka Program untuk menambah target atau mengaktifkan yang menunggu.</div>}
          </div>
          {due.length > 0 && <div className="card"><h2>Maintenance jatuh tempo</h2>
            <div className="small muted" style={{ marginBottom: 8 }}>Program ini otomatis masuk ke sesi berikutnya.</div>
            {due.map(t => <div key={t.id}>{t.title}</div>)}</div>}
          <div className="card">
            <h2>Target mastered dari waktu ke waktu</h2>
            <div className="chart" dangerouslySetInnerHTML={{ __html: chartSvg({ series: [{ name: "Mastered", color: "#1E75BC", points: cumulativeMastered(items) }], yLabel: "Jumlah kumulatif" }) }} />
          </div>
          {past.length > 0 && <div className="card">
            <div className="row spread"><h2 style={{ margin: 0 }}>Riwayat keputusan ({past.length})</h2><button className="btn sm" onClick={() => setShowPast(!showPast)}>{showPast ? "Sembunyikan" : "Tampilkan"}</button></div>
            {showPast && <table className="t" style={{ marginTop: 10 }}><tbody>{past.map(r => (
              <tr key={r.id}><td>{fmtDate(r.created_at)}</td><td><b>{byId[r.target_id]?.title || "Program sudah dihapus"}</b><div className="small muted">{REC_KINDS[r.kind].label}</div></td>
                <td>{r.status === "accepted" ? "Diterima" : "Diabaikan"} oleh {staff[r.decided_by] || "-"}</td></tr>))}</tbody></table>}
          </div>}
        </>
      );
    }}</Loader>
  );
}

const TABS = { overview: "Ringkasan", assessment: "Asesmen", program: "Program", sessions: "Sesi", reports: "Laporan", profile: "Profil" };

// The binder is part of Program now; old /binder links still land in the right place.
export default function ClientDetail({ clientId, tab: rawTab, sub: rawSub, me }) {
  const tab = rawTab === "binder" ? "program" : rawTab, sub = rawTab === "binder" && rawSub === "program" ? undefined : rawSub;
  const state = useLoad(async () => {
    const [client, targets, curricula, prompts, staff, links, open] = await Promise.all([
      run(supabase.from("clients").select("*").eq("id", clientId).single()),
      run(supabase.from("targets").select("*").eq("client_id", clientId)),
      run(supabase.from("curricula").select("*").order("name")),
      run(supabase.from("prompts").select("*").order("sort_order")),
      run(supabase.from("staff").select("*").order("full_name")),
      run(supabase.from("client_staff").select("staff_id").eq("client_id", clientId)),
      run(supabase.from("sessions").select("id").eq("client_id", clientId).eq("status", "in_progress").limit(1)),
    ]);
    return { client, targets, curricula, prompts, staff, assigned: links.map(l => l.staff_id), openSession: open[0]?.id || null };
  }, [clientId]);
  const { busy, error, act } = useAction();
  return (
    <Loader state={state}>{d => {
      const ctx = { ...d, me, reload: state.reload };
      const c = d.client;
      const team = d.staff.filter(s => d.assigned.includes(s.id)).map(s => s.full_name);
      return (
        <>
          <a className="small" onClick={() => go("/clients")}>Kembali ke daftar klien</a>
          <div className="row hero">
            <Avatar name={c.nickname || c.full_name} large />
            <div className="grow">
              <h1>{c.full_name}</h1>
              <div className="small muted">{[c.date_of_birth && ageText(c.date_of_birth), clientStatusLabel(c.status), team.length ? `Terapis: ${team.join(", ")}` : "Belum ada terapis ditugaskan"].filter(Boolean).join(", ")}</div>
            </div>
            {d.openSession || d.targets.some(t => t.kind !== "group" && (t.status === "in_acquisition" || (t.status === "mastered" && t.maintenance?.enabled)))
              ? <button className="btn gold lg" disabled={busy} onClick={() => act(async () => go(`/session/${await startSession(c, d.targets, me)}`))}>{d.openSession ? "Lanjutkan sesi" : "Mulai sesi"}</button>
              : <button className="btn gold lg" onClick={() => go(`/clients/${clientId}/program`)}>Pilih program dulu</button>}
          </div>
          {!d.openSession && !d.targets.some(t => t.kind !== "group" && t.status === "in_acquisition") && tab !== "program" && (
            <div className="info">{d.targets.length
              ? <>Belum ada program yang sedang diajarkan. Buka <a onClick={() => go(`/clients/${clientId}/program`)}>Program</a> dan tandai In acquisition pada program yang ingin dimasukkan ke sesi.</>
              : <>Klien ini belum punya program. Buka <a onClick={() => go(`/clients/${clientId}/program`)}>Program</a>, lalu ambil target dari databank atau buat target baru. Setelah itu sesi bisa dimulai.</>}</div>)}
          {error && <div className="err">{error}</div>}
          <div className="tabs">{Object.entries(TABS).map(([k, v]) => <a key={k} className={tab === k ? "on" : ""} onClick={() => go(`/clients/${clientId}/${k}`)}>{v}</a>)}</div>
          {tab === "overview" && <Overview ctx={ctx} />}
          {tab === "assessment" && <ClientAssessment ctx={ctx} />}
          {tab === "program" && (!sub || PARTS[sub]) && <div className="chips subnav">{[["", "Program"], ...Object.entries(PARTS)].map(([k, v]) =>
            <button key={k} className={"chip" + ((sub || "") === k ? " on" : "")} onClick={() => go(`/clients/${clientId}/program${k ? `/${k}` : ""}`)}>{v}</button>)}</div>}
          {tab === "program" && (PARTS[sub] ? <ClientBinder ctx={ctx} sub={sub} /> : <ClientTargets ctx={ctx} sub={sub} />)}
          {tab === "sessions" && <Sessions ctx={ctx} />}
          {tab === "reports" && <ClientReports ctx={ctx} />}
          {tab === "profile" && <Profile ctx={ctx} />}
        </>
      );
    }}</Loader>
  );
}
