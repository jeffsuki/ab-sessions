import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, Pill, StatusPill, go, useAction } from "../lib/ui.jsx";
import { fmtDate, todayStr, quarterOf, quarterRange, inQuarter, monthName, PROMPT_HIERARCHIES, maintenanceLabel, MAINT_STEPS, advanceMaintenance,
  probeStatus, probeItemPass, probeItemDone, PROBE_STATUS, caregiverDue, defaultConfig, metric } from "../lib/logic.js";
import { loadHistory } from "../lib/data.js";
import TargetEditor from "./TargetEditor.jsx";

const PARTS = { program: "Program", schedule: "Jadwal", maintenance: "Maintenance", caregiver: "Caregiver training", probe: "Probe" };

// Part 1. The quarter's program is a view of the client's targets, so nothing is typed twice.
function Program({ ctx }) {
  const { client, targets, curricula } = ctx;
  const now = quarterOf(todayStr());
  const [yq, setYq] = useState(now);
  const { error, act } = useAction();
  const range = quarterRange(yq.year, yq.q);
  const cur = Object.fromEntries(curricula.map(c => [c.id, c]));
  const step = by => setYq(({ year, q }) => { const n = year * 4 + (q - 1) + by; return { year: Math.floor(n / 4), q: (n % 4) + 1 }; });
  // A grouped target is one binder row; its dates come from its items.
  const rows = targets.filter(t => !t.group_id).map(t => {
    if (t.kind !== "group") return t;
    const kids = targets.filter(k => k.group_id === t.id), started = kids.map(k => k.introduced_at).filter(Boolean).sort();
    const done = kids.length > 0 && kids.every(k => k.status === "mastered");
    return { ...t, introduced_at: started[0] || null, mastered_at: done ? kids.map(k => k.mastered_at).sort().at(-1) : null, discontinued_at: null, items: kids.length, mastered: kids.filter(k => k.status === "mastered").length };
  }).filter(t => t.status !== "discontinued" && inQuarter(t, range))
    .sort((a, b) => (cur[a.curriculum_id]?.name || "~").localeCompare(cur[b.curriculum_id]?.name || "~") || a.title.localeCompare(b.title));
  const save = (t, patch) => act(async () => { await run(supabase.from("targets").update(patch).eq("id", t.id)); await ctx.reload(); });
  let lastCat = null;
  return (
    <div className="card">
      <div className="row spread">
        <h2 style={{ margin: 0 }}>Program kuartal {yq.q}, {yq.year}</h2>
        <div className="row"><button className="btn sm" onClick={() => step(-1)}>Kuartal sebelumnya</button><button className="btn sm" disabled={yq.year === now.year && yq.q === now.q} onClick={() => setYq(now)}>Kuartal ini</button><button className="btn sm" onClick={() => step(1)}>Kuartal berikutnya</button></div>
      </div>
      <p className="small muted">Diambil dari tab Program. Month dan Mastery date terisi sendiri dari tanggal target mulai diajarkan dan mastered; isi Prompt hierarchy, Expected completion dan Notes di sini.</p>
      {error && <div className="err">{error}</div>}
      {rows.length ? <table className="t binder">
        <thead><tr><th>No</th><th>Category</th><th>Target</th><th>Target explanation</th><th>Month</th><th>Prompt hierarchy</th><th>Expected completion</th><th>Mastery date</th><th>Notes</th></tr></thead>
        <tbody>{rows.map((t, i) => {
          const cat = cur[t.curriculum_id]?.name || "Tanpa curriculum", showCat = cat !== lastCat; lastCat = cat;
          const late = t.expected_month && !t.mastered_at && t.expected_month.slice(0, 7) < todayStr().slice(0, 7);
          return (
            <tr key={t.id}>
              <td>{i + 1}</td><td>{showCat && <b>{cat}</b>}</td>
              <td><a onClick={() => go(`/clients/${client.id}/program/${t.id}`)}><b>{t.title}</b></a>{t.kind === "group" && <div className="small muted">Grup, {t.mastered} dari {t.items} item mastered</div>}</td>
              <td className="muted">{t.simplified_description || t.clinical_description || "-"}</td>
              <td>{t.introduced_at ? monthName(t.introduced_at) : <span className="muted">Belum mulai</span>}</td>
              <td><select className="cellin" aria-label={`Prompt hierarchy ${t.title}`} value={t.prompt_hierarchy || ""} onChange={e => save(t, { prompt_hierarchy: e.target.value || null })}>
                <option value="">—</option>{PROMPT_HIERARCHIES.map(h => <option key={h}>{h}</option>)}</select></td>
              <td><input className="cellin" type="month" aria-label={`Expected completion ${t.title}`} value={(t.expected_month || "").slice(0, 7)} style={late ? { color: "#C96A0B", fontWeight: 600 } : null}
                onChange={e => save(t, { expected_month: e.target.value ? `${e.target.value}-01` : null })} /></td>
              <td>{t.mastered_at ? fmtDate(t.mastered_at) : "-"}</td>
              <td><input className="cellin" aria-label={`Notes ${t.title}`} defaultValue={t.binder_note || ""} placeholder={late ? "Alasan melewati perkiraan" : ""} onBlur={e => { const v = e.target.value.trim() || null; if (v !== (t.binder_note || null)) save(t, { binder_note: v }); }} /></td>
            </tr>);
        })}</tbody>
      </table> : <div className="muted">Tidak ada program pada kuartal ini.</div>}
    </div>
  );
}

// Part 2. A typical session's activities.
function Schedule({ ctx }) {
  const { client } = ctx;
  const [rows, setRows] = useState(() => client.profile?.schedule || []);
  const [dirty, setDirty] = useState(false);
  const { busy, error, act } = useAction();
  const set = (i, k, v) => { setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r))); setDirty(true); };
  const total = rows.reduce((s, r) => s + (Number(r.minutes) || 0), 0);
  const save = () => act(async () => { await run(supabase.from("clients").update({ profile: { ...(client.profile || {}), schedule: rows.filter(r => (r.activity || "").trim()) } }).eq("id", client.id)); setDirty(false); await ctx.reload(); });
  return (
    <div className="card">
      <h2>Jadwal satu sesi</h2>
      <p className="small muted">Urutan kegiatan yang biasanya sama sepanjang minggu. Perbarui tiap bulan, cukup timpa yang lama.</p>
      {error && <div className="err">{error}</div>}
      <table className="t binder"><thead><tr><th>Activities</th><th style={{ width: 120 }}>Duration (menit)</th><th>Notes</th><th /></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}><td><input className="cellin" aria-label={`Kegiatan ${i + 1}`} value={r.activity || ""} onChange={e => set(i, "activity", e.target.value)} /></td>
            <td><input className="cellin" type="number" min="0" aria-label={`Durasi ${i + 1}`} value={r.minutes ?? ""} onChange={e => set(i, "minutes", e.target.value)} /></td>
            <td><input className="cellin" aria-label={`Catatan ${i + 1}`} value={r.note || ""} onChange={e => set(i, "note", e.target.value)} /></td>
            <td style={{ textAlign: "right" }}><button className="btn sm danger" onClick={() => { setRows(rs => rs.filter((_, j) => j !== i)); setDirty(true); }}>Hapus</button></td></tr>))}
          <tr><td><b>Total duration</b></td><td><b>{total} menit</b></td><td /><td /></tr></tbody></table>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn" onClick={() => { setRows(rs => [...rs, { activity: "", minutes: "", note: "" }]); setDirty(true); }}>Tambah kegiatan</button>
        <button className="btn primary" disabled={busy || !dirty} onClick={save}>Simpan jadwal</button>
      </div>
    </div>
  );
}

// Part 3. Generated from the maintenance checks recorded in sessions.
function Maintenance({ ctx }) {
  const { client, targets } = ctx;
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const tracked = targets.filter(t => t.kind !== "group" && (t.maintained_at || (t.status === "mastered" && t.maintenance?.enabled) || t.maintenance?.last_result === "fail"));
  const ids = tracked.map(t => t.id).join(",");
  const from = `${month}-01`, to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const state = useLoad(() => loadHistory(ids ? ids.split(",") : [], { from, to }), [ids, month]);
  const group = Object.fromEntries(targets.filter(t => t.kind === "group").map(t => [t.id, t.title]));
  return (
    <div className="card">
      <div className="row spread"><h2 style={{ margin: 0 }}>Maintenance, {monthName(from)}</h2><input className="input" style={{ margin: 0, width: "auto" }} type="month" aria-label="Bulan" value={month} onChange={e => e.target.value && setMonth(e.target.value)} /></div>
      <p className="small muted">Tiap cek adalah 3 probe dan harus 100%. Lulus: pindah ke {MAINT_STEPS.map(s => s.label).join(", ")}, lalu maintained. Tidak lulus: target dibuka lagi dengan phase line RE-OPEN TARGET. Cek dicatat di sesi, jadi tabel ini terisi sendiri.</p>
      <div className="row small" style={{ marginBottom: 10 }}><span className="mchip pass">Tepat 100%</span><span className="mchip fail">Kurang dari 100%</span></div>
      <Loader state={state}>{hist => tracked.length ? <table className="t binder">
        <thead><tr><th>Maintained</th><th>No</th><th>Program</th><th>Cek pada bulan ini</th><th>Jadwal sekarang</th><th>Cek berikutnya</th></tr></thead>
        <tbody>{tracked.map((t, i) => {
          const checks = (hist[t.id] || []).filter(e => e.data?.mode === "maintenance");
          return (
            <tr key={t.id}>
              <td>{t.maintained_at ? <Pill color="#3F7613" bg="#EDF7DF">Maintained {fmtDate(t.maintained_at)}</Pill> : "-"}</td><td>{i + 1}</td>
              <td><a onClick={() => go(`/clients/${client.id}/program/${t.id}`)}><b>{t.group_id ? `${group[t.group_id] || "Grup"}: ${t.title}` : t.title}</b></a></td>
              <td>{checks.length ? <div className="row" style={{ gap: 6 }}>{checks.map(e => <span key={e.id} className={"mchip " + (e.success ? "pass" : "fail")} title={metric(t, e.data).display}>{fmtDate(e.date)}</span>)}</div> : <span className="muted">Belum ada cek</span>}</td>
              <td>{t.status !== "mastered" ? <StatusPill status={t.status} /> : maintenanceLabel(t.maintenance)}{t.maintenance?.last_result === "fail" && t.status !== "mastered" && <div className="small muted">Re-open</div>}</td>
              <td>{t.status === "mastered" && t.maintenance?.next_due ? <span style={t.maintenance.next_due <= todayStr() ? { color: "#C96A0B", fontWeight: 600 } : null}>{fmtDate(t.maintenance.next_due)}</span> : "-"}</td>
            </tr>);
        })}</tbody>
      </table> : <div className="muted">Belum ada target mastered. Target masuk ke sini otomatis setelah mastered.</div>}</Loader>
    </div>
  );
}

// Part 4. Caregiver training log.
function Caregiver({ ctx }) {
  const { client, me } = ctx;
  const state = useLoad(() => run(supabase.from("caregiver_trainings").select("*").eq("client_id", client.id).order("date_introduced", { ascending: false })), [client.id]);
  const [edit, setEdit] = useState(null);
  const { busy, error, act } = useAction();
  const save = e => { e.preventDefault(); act(async () => {
    const row = { objective: edit.objective.trim(), definition: edit.definition || null, date_introduced: edit.date_introduced || null, date_met: edit.date_met || null, note: edit.note || null };
    await run(edit.id ? supabase.from("caregiver_trainings").update(row).eq("id", edit.id) : supabase.from("caregiver_trainings").insert({ ...row, client_id: client.id, created_by: me.id }));
    setEdit(null); await state.reload(); }); };
  return (
    <div className="card">
      <div className="row spread"><h2 style={{ margin: 0 }}>Caregiver training</h2><button className="btn primary sm" onClick={() => setEdit({ objective: "", definition: "", date_introduced: todayStr(), date_met: "", note: "" })}>Tambah training</button></div>
      <p className="small muted">Minimal 30 menit konsultasi atau latihan dengan orang tua atau pengasuh. Klien baru (di bawah 1 bulan terapi): tiap 2 minggu. Klien lama: minimal sekali per kuartal. Tidak wajib untuk teleterapi.</p>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{rows => { const due = caregiverDue(client.date_admitted, rows.map(r => r.date_introduced).filter(Boolean).sort().at(-1), todayStr()); return (<>
        {due.due ? <div className="info">Caregiver training sudah waktunya{due.next ? ` (jatuh tempo ${fmtDate(due.next)})` : ""}. Aturan untuk klien ini: {due.isNew ? "tiap 2 minggu" : "sekali per kuartal"}.</div>
          : <div className="small muted" style={{ marginBottom: 10 }}>Training berikutnya paling lambat {fmtDate(due.next)}.</div>}
        {rows.length ? <table className="t binder">
          <thead><tr><th>No</th><th>Caregiver's training objectives</th><th>Definition</th><th>Date introduced</th><th>Date met</th><th>Notes</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={r.id}><td>{i + 1}</td><td><b>{r.objective}</b></td><td className="muted">{r.definition || "-"}</td><td>{r.date_introduced ? fmtDate(r.date_introduced) : "-"}</td><td>{r.date_met ? fmtDate(r.date_met) : "-"}</td><td className="muted">{r.note || "-"}</td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => setEdit({ ...r, definition: r.definition || "", date_met: r.date_met || "", note: r.note || "" })}>Ubah</button>{" "}
                <button className="btn sm danger" onClick={() => { if (window.confirm(`Hapus "${r.objective}"?`)) act(async () => { await run(supabase.from("caregiver_trainings").delete().eq("id", r.id)); await state.reload(); }); }}>Hapus</button></td></tr>))}</tbody>
        </table> : <div className="muted">Belum ada caregiver training yang dicatat.</div>}
      </>); }}</Loader>
      {edit && <Modal title={edit.id ? "Ubah caregiver training" : "Caregiver training baru"} onClose={() => setEdit(null)}>
        <form onSubmit={save}>
          <Field label="Objective (isi dengan target)"><input required value={edit.objective} onChange={e => setEdit({ ...edit, objective: e.target.value })} /></Field>
          <Field label="Definition (harus objektif)"><textarea value={edit.definition} onChange={e => setEdit({ ...edit, definition: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="Date introduced"><input type="date" value={edit.date_introduced || ""} onChange={e => setEdit({ ...edit, date_introduced: e.target.value })} /></Field>
            <Field label="Date met"><input type="date" value={edit.date_met || ""} onChange={e => setEdit({ ...edit, date_met: e.target.value })} /></Field>
          </div>
          <Field label="Notes"><input value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /></Field>
          <button className="btn primary" disabled={busy}>Simpan</button>
        </form></Modal>}
    </div>
  );
}

// Part 5. Probe: each item is tried three times. All yes = already known (PROBE-OUT), otherwise it goes into teaching (PROBE-IN).
function Probes({ ctx }) {
  const { client, me, curricula } = ctx;
  const state = useLoad(() => run(supabase.from("probes").select("*").eq("client_id", client.id).order("created_at", { ascending: false })), [client.id]);
  const [add, setAdd] = useState(null);
  const [make, setMake] = useState(null);
  const [local, setLocal] = useState({});   // probe id -> items being edited
  const { busy, error, act } = useAction();
  const cur = Object.fromEntries(curricula.map(c => [c.id, c]));
  const create = e => { e.preventDefault(); act(async () => {
    const labels = [...new Set(add.items.split("\n").map(x => x.trim()).filter(Boolean))];
    await run(supabase.from("probes").insert({ client_id: client.id, created_by: me.id, title: add.title.trim(), curriculum_id: add.curriculum_id || null, probe_date: add.probe_date,
      items: (labels.length ? labels : [add.title.trim()]).map(label => ({ label, trials: [null, null, null], note: "" })) }));
    setAdd(null); await state.reload(); }); };
  const setItems = (p, items) => { setLocal(l => ({ ...l, [p.id]: items })); act(async () => { await run(supabase.from("probes").update({ items, updated_at: new Date().toISOString() }).eq("id", p.id)); }); };
  const cycle = v => (v === null || v === undefined ? true : v === true ? false : null);
  return (
    <>
      <div className="card">
        <div className="row spread"><h2 style={{ margin: 0 }}>Probe</h2><button className="btn primary sm" onClick={() => setAdd({ title: "", curriculum_id: "", probe_date: todayStr(), items: "" })}>Probe baru</button></div>
        <p className="small muted">Untuk mengambil data awal yang valid. Tiap item dicoba 3 kali; ketuk kotak untuk Ya, ketuk lagi untuk Tidak. Semua Ya berarti PROBE-OUT (sudah bisa). Selain itu PROBE-IN, dan item yang belum bisa dapat langsung dijadikan target. Data probe lama tidak dihapus saat binder diperbarui.</p>
        {error && <div className="err">{error}</div>}
      </div>
      <Loader state={state}>{rows => rows.length ? rows.map(p => {
        const items = local[p.id] || p.items || [], st = probeStatus(items), failing = items.filter(it => probeItemDone(it) && !probeItemPass(it));
        return (
          <div key={p.id} className="card">
            <div className="row spread">
              <div><div className="row small muted" style={{ gap: 6 }}><span className="cdot" style={{ background: cur[p.curriculum_id]?.color || "#C3CCD8" }} />{cur[p.curriculum_id]?.name || "Tanpa curriculum"}, {fmtDate(p.probe_date)}</div><b style={{ fontSize: 16 }}>{p.title}</b></div>
              <div className="row"><Pill color={PROBE_STATUS[st].color} bg={PROBE_STATUS[st].bg}>{PROBE_STATUS[st].label}</Pill>
                {failing.length > 0 && <button className="btn sm primary" onClick={() => setMake({ probe: p, failing })}>Jadikan target ({failing.length})</button>}
                <button className="btn sm danger" onClick={() => { if (window.confirm(`Hapus probe "${p.title}"?`)) act(async () => { await run(supabase.from("probes").delete().eq("id", p.id)); await state.reload(); }); }}>Hapus</button></div>
            </div>
            <table className="t binder" style={{ marginTop: 10 }}>
              <thead><tr><th>Item</th><th>Trial 1</th><th>Trial 2</th><th>Trial 3</th><th>Hasil</th><th>Notes</th></tr></thead>
              <tbody>{items.map((it, i) => (
                <tr key={i}><td><b>{it.label}</b></td>
                  {[0, 1, 2].map(k => { const v = it.trials?.[k] ?? null; return (
                    <td key={k}><button className={"pcell" + (v === true ? " y" : v === false ? " n" : "")} aria-label={`${it.label}, trial ${k + 1}: ${v === true ? "Ya" : v === false ? "Tidak" : "kosong"}`}
                      onClick={() => setItems(p, items.map((x, j) => (j === i ? { ...x, trials: [0, 1, 2].map(m => (m === k ? cycle(x.trials?.[m]) : x.trials?.[m] ?? null)) } : x)))}>{v === true ? "Ya" : v === false ? "Tidak" : ""}</button></td>); })}
                  <td>{!probeItemDone(it) ? <span className="muted">-</span> : probeItemPass(it) ? <span style={{ color: "var(--ok)", fontWeight: 600 }}>Sudah bisa</span> : <span style={{ color: "#A2540A", fontWeight: 600 }}>Perlu diajarkan</span>}</td>
                  <td><input className="cellin" aria-label={`Catatan ${it.label}`} defaultValue={it.note || ""} onBlur={e => { if (e.target.value !== (it.note || "")) setItems(p, items.map((x, j) => (j === i ? { ...x, note: e.target.value } : x))); }} /></td></tr>))}</tbody>
            </table>
          </div>);
      }) : <div className="card muted">Belum ada probe untuk klien ini.</div>}</Loader>
      {add && <Modal title="Probe baru" onClose={() => setAdd(null)}>
        <form onSubmit={create}>
          <Field label="Yang diprobe"><input required value={add.title} onChange={e => setAdd({ ...add, title: e.target.value })} placeholder="mis. Tacting noun verb" /></Field>
          <div className="grid2">
            <Field label="Curriculum"><select value={add.curriculum_id} onChange={e => setAdd({ ...add, curriculum_id: e.target.value })}><option value="">—</option>{curricula.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Tanggal"><input type="date" required value={add.probe_date} onChange={e => setAdd({ ...add, probe_date: e.target.value })} /></Field>
          </div>
          <Field label="Item, satu per baris (kosongkan untuk konsep tanpa item)"><textarea className="long" style={{ minHeight: 140 }} value={add.items} onChange={e => setAdd({ ...add, items: e.target.value })} placeholder={"makan nasi\npegang kepala\npasang sepatu"} /></Field>
          <button className="btn primary" disabled={busy}>Buat probe</button>
        </form></Modal>}
      {make && <TargetEditor mode="client" clientId={client.id} curricula={ctx.curricula} prompts={ctx.prompts} siblings={ctx.targets}
        initial={{ title: make.probe.title, curriculum_id: make.probe.curriculum_id || "", method: "trial", config: defaultConfig("trial"), status: "in_acquisition",
          ...(make.failing.length > 1 || make.failing[0].label !== make.probe.title ? { group: true, items: make.failing.map(it => it.label).join("\n") } : {}) }}
        onClose={() => setMake(null)} onSaved={() => { setMake(null); ctx.reload(); go(`/clients/${client.id}/program`); }} />}
    </>
  );
}

export default function ClientBinder({ ctx, sub }) {
  const part = PARTS[sub] ? sub : "program";
  return (
    <>
      <div className="chips">{Object.entries(PARTS).map(([k, v]) => <button key={k} className={"chip" + (part === k ? " on" : "")} onClick={() => go(`/clients/${ctx.client.id}/binder/${k}`)}>{v}</button>)}</div>
      {part === "program" && <Program ctx={ctx} />}
      {part === "schedule" && <Schedule key={ctx.client.id} ctx={ctx} />}
      {part === "maintenance" && <Maintenance ctx={ctx} />}
      {part === "caregiver" && <Caregiver ctx={ctx} />}
      {part === "probe" && <Probes ctx={ctx} />}
    </>
  );
}
