import { useState } from "react";
import { supabase, run, SUPABASE_URL } from "../supabase.js";
import { useLoad, Loader, Modal, Field, Pill, go, useAction } from "../lib/ui.jsx";
import { fmtDate, isSpv, personalize, todayStr } from "../lib/logic.js";
import { downloadBlob } from "../lib/data.js";
import { draftKey, readDraft, writeDraft, removeDraft } from "../lib/localFirst.js";
import { FromDatabank } from "./ClientTargets.jsx";
import logoUrl from "../assets/logo.png";

import { Documents, BT_TYPES, ASSESSMENT_APP } from "./Intake.jsx";

// Only behavior-therapy assessments feed the program. OT assessments stay in the assessment app.
const fileUrl = path => `${SUPABASE_URL}/storage/v1/object/public/assessment-files/${path}`;

function Assessments({ ctx, rows, reload }) {
  const { client } = ctx;
  const [linking, setLinking] = useState(false);
  const [q, setQ] = useState("");
  const { error, act } = useAction();
  const mine = rows.filter(a => a.client_id === client.id);
  const first = client.full_name.toLowerCase().split(" ")[0];
  const free = rows.filter(a => !a.client_id).sort((a, b) => Number((b.client_name || "").toLowerCase().includes(first)) - Number((a.client_name || "").toLowerCase().includes(first)));
  const link = (a, on) => act(async () => { await run(supabase.from("assessments").update({ client_id: on ? client.id : null }).eq("id", a.id)); await reload(); });
  return (
    <div className="card">
      <div className="row spread"><h2>Asesmen terapi perilaku</h2>
        <div className="row">
          <a className="btn sm primary" href={`${ASSESSMENT_APP}#client=${client.id}`} target="_blank" rel="noreferrer">Buat VB-MAPP</a>
          <a className="btn sm primary" href={`${ASSESSMENT_APP}#client=${client.id}`} target="_blank" rel="noreferrer">Buat ABLLS-R</a>
          <button className="btn sm" onClick={() => setLinking(true)}>Tautkan asesmen</button></div></div>
      <p className="small muted" style={{ marginTop: 0 }}>Formulir asesmen terbuka di aplikasi asesmen. Setelah disimpan di sana, pilih Tautkan asesmen supaya hasilnya masuk ke riwayat anak ini dan bisa dijadikan dasar prioritas program.</p>
      {error && <div className="err">{error}</div>}
      {mine.length ? <table className="t">
        <thead><tr><th>Asesmen</th><th>Tanggal</th><th>Asesor</th><th>Skor</th><th>Kesimpulan</th><th /></tr></thead>
        <tbody>{mine.map(a => (
          <tr key={a.id}><td><b>{BT_TYPES[a.type]}</b>{a.test_round ? <span className="small muted"> ke-{a.test_round}</span> : null}</td>
            <td>{a.assessment_date ? fmtDate(a.assessment_date) : "-"}</td><td>{a.asesor || "-"}</td>
            <td>{a.total_score ?? "-"}{a.max_score ? ` / ${a.max_score}` : ""}</td><td className="muted">{a.kesimpulan || "-"}</td>
            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
              {a.report_docx_path && <a className="btn sm" href={fileUrl(a.report_docx_path)} target="_blank" rel="noreferrer">Laporan</a>}{" "}
              {a.file_path && <a className="btn sm" href={fileUrl(a.file_path)} target="_blank" rel="noreferrer">Excel</a>}{" "}
              <button className="btn sm" onClick={() => link(a, false)}>Lepas</button></td></tr>))}</tbody>
      </table> : <div className="muted">Belum ada asesmen yang ditautkan ke klien ini.</div>}
      {linking && <Modal title="Tautkan asesmen ke klien ini" onClose={() => setLinking(false)}>
        <input className="input" placeholder="Cari nama di aplikasi asesmen" value={q} onChange={e => setQ(e.target.value)} />
        {free.filter(a => (a.client_name || "").toLowerCase().includes(q.toLowerCase())).length ? <div className="list">{free.filter(a => (a.client_name || "").toLowerCase().includes(q.toLowerCase())).map(a => (
          <div key={a.id} className="item">
            <div className="grow"><b>{a.client_name || "Tanpa nama"}</b><div className="small muted">{BT_TYPES[a.type]}, {a.assessment_date ? fmtDate(a.assessment_date) : "tanpa tanggal"}{a.asesor ? `, ${a.asesor}` : ""}</div></div>
            <button className="btn sm primary" onClick={() => link(a, true)}>Tautkan</button>
          </div>))}</div> : <div className="muted">Tidak ada asesmen VB-MAPP atau ABLLS-R yang belum ditautkan.</div>}
      </Modal>}
    </div>
  );
}

// The supervisor's priority program: goals picked from the databank, worded for this child.
function PriorityEditor({ ctx, program, items, assessments, onClose, onSaved }) {
  const { client, me, curricula } = ctx;
  const key = draftKey("priority", program?.id || `new-${client.id}`);
  const name = client.nickname || client.full_name.split(" ")[0];
  const [f, setF] = useState(() => readDraft(key) || {
    assessment_id: program?.assessment_id || "", assessment_date: program?.assessment_date || assessments[0]?.assessment_date || todayStr(),
    summary: program?.summary || "", note: program?.note || "", signer: program?.signer || me.full_name, signer_title: program?.signer_title || "",
    items: items.map(({ id, curriculum_id, heading, databank_target_id, title, goal, note }) => ({ id, curriculum_id, heading, databank_target_id, title, goal, note: note || "" })) });
  const [bank, setBank] = useState(false);
  const { busy, error, act } = useAction();
  const cur = Object.fromEntries(curricula.map(c => [c.id, c.name]));
  // Typing is kept on this device until the save reaches the server.
  const up = next => { writeDraft(key, next); setF(next); };
  const set = (k, v) => up({ ...f, [k]: v });
  const setItem = (i, k, v) => up({ ...f, items: f.items.map((it, j) => (j === i ? { ...it, [k]: v } : it)) });
  const move = (i, by) => { const j = i + by; if (j < 0 || j >= f.items.length) return; const a = [...f.items]; [a[i], a[j]] = [a[j], a[i]]; up({ ...f, items: a }); };
  const pick = rows => { up({ ...f, items: [...f.items, ...rows.map(r => ({ curriculum_id: r.curriculum_id, databank_target_id: r.id, title: r.title,
    heading: [cur[r.curriculum_id], r.subcategory].filter(Boolean).join(": "), goal: personalize(name, r.simplified_description || r.title), note: "" }))] }); setBank(false); };
  const save = publish => act(async () => {
    if (f.items.some(it => !it.goal.trim())) throw new Error("Setiap tujuan harus punya kalimat tujuan.");
    const head = { client_id: client.id, assessment_id: f.assessment_id || null, assessment_date: f.assessment_date || null, summary: f.summary, note: f.note,
      signer: f.signer, signer_title: f.signer_title, updated_at: new Date().toISOString(),
      ...(publish === undefined ? {} : publish ? { status: "published", published_at: new Date().toISOString() } : { status: "draft", published_at: null }) };
    const row = program?.id ? await run(supabase.from("priority_programs").update(head).eq("id", program.id).select().single())
      : await run(supabase.from("priority_programs").insert({ ...head, created_by: me.id }).select().single());
    // Update goals in place so targets already made from them keep their link.
    const keep = new Set(f.items.filter(it => it.id).map(it => it.id));
    for (const old of items) if (!keep.has(old.id)) await run(supabase.from("priority_items").delete().eq("id", old.id));
    for (const [i, it] of f.items.entries()) {
      const data = { program_id: row.id, client_id: client.id, curriculum_id: it.curriculum_id || null, databank_target_id: it.databank_target_id || null,
        heading: (it.heading || "").trim() || null, title: it.title || it.goal.slice(0, 80), goal: it.goal.trim(), note: (it.note || "").trim() || null, sort: i };
      await run(it.id ? supabase.from("priority_items").update(data).eq("id", it.id) : supabase.from("priority_items").insert(data));
    }
    removeDraft(key);
    onSaved();
  });
  return (
    <Modal wide title={program?.id ? "Ubah prioritas program" : "Prioritas program baru"} onClose={onClose}>
      {error && <div className="err">{error}</div>}
      <div className="grid2">
        <Field label="Berdasarkan asesmen"><select value={f.assessment_id} onChange={e => { const a = assessments.find(x => x.id === e.target.value); up({ ...f, assessment_id: e.target.value, assessment_date: a?.assessment_date || f.assessment_date }); }}>
          <option value="">Tanpa asesmen tertaut</option>{assessments.map(a => <option key={a.id} value={a.id}>{BT_TYPES[a.type]}, {a.assessment_date ? fmtDate(a.assessment_date) : "tanpa tanggal"}</option>)}</select></Field>
        <Field label="Tanggal asesmen"><input type="date" value={f.assessment_date || ""} onChange={e => set("assessment_date", e.target.value)} /></Field>
      </div>
      <Field label="Ringkasan hasil interview dan asesmen"><textarea className="long" style={{ minHeight: 180 }} value={f.summary} onChange={e => set("summary", e.target.value)} /></Field>
      <Field label="Catatan umum untuk program (mis. semua RL dari 6 arrays)"><input value={f.note} onChange={e => set("note", e.target.value)} /></Field>
      <div className="row spread" style={{ margin: "6px 0 8px" }}><h3 style={{ margin: 0 }}>Tujuan prioritas ({f.items.length})</h3>
        <div className="row"><button type="button" className="btn sm" onClick={() => up({ ...f, items: [...f.items, { heading: "", title: "", goal: `${name} akan `, note: "" }] })}>Tulis tujuan sendiri</button>
          <button type="button" className="btn sm primary" onClick={() => setBank(true)}>Ambil dari databank</button></div></div>
      {f.items.map((it, i) => (
        <div key={it.id || `n${i}`} className="pitem">
          <div className="row">
            <input className="input grow" style={{ margin: 0 }} aria-label={`Kategori tujuan ${i + 1}`} placeholder="Kategori, mis. Listener Responding: Receptive Label" value={it.heading || ""} onChange={e => setItem(i, "heading", e.target.value)} />
            <button type="button" className="btn sm" disabled={i === 0} aria-label="Naikkan" onClick={() => move(i, -1)}>Naik</button>
            <button type="button" className="btn sm" disabled={i === f.items.length - 1} aria-label="Turunkan" onClick={() => move(i, 1)}>Turun</button>
            <button type="button" className="btn sm danger" onClick={() => up({ ...f, items: f.items.filter((_, j) => j !== i) })}>Hapus</button>
          </div>
          <textarea className="input" style={{ margin: "8px 0 0", minHeight: 62 }} aria-label={`Tujuan ${i + 1}`} value={it.goal} onChange={e => setItem(i, "goal", e.target.value)} />
          <input className="input" style={{ margin: "8px 0 0" }} aria-label={`Catatan tujuan ${i + 1}`} placeholder="Catatan, mis. apabila belum mampu, turunkan ke VP-MTS matching shape" value={it.note || ""} onChange={e => setItem(i, "note", e.target.value)} />
        </div>))}
      {!f.items.length && <div className="muted" style={{ marginBottom: 12 }}>Belum ada tujuan. Ambil dari databank, lalu sesuaikan kalimatnya untuk anak ini.</div>}
      <div className="grid2" style={{ marginTop: 10 }}>
        <Field label="Ditandatangani oleh"><input value={f.signer} onChange={e => set("signer", e.target.value)} /></Field>
        <Field label="Gelar dan nomor sertifikasi"><input value={f.signer_title} onChange={e => set("signer_title", e.target.value)} placeholder="mis. S.Psi., TPT, Certification Number ..." /></Field>
      </div>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => save()}>Simpan</button>
        {program?.status === "published"
          ? <button className="btn" disabled={busy} onClick={() => save(false)}>Simpan dan kembalikan ke draft</button>
          : <button className="btn primary" disabled={busy || !f.items.length} onClick={() => save(true)}>Simpan dan terbitkan untuk terapis</button>}
      </div>
      {bank && <FromDatabank ctx={ctx} title="Pilih tujuan dari databank" action="Masukkan" onPick={pick} onClose={() => setBank(false)} />}
    </Modal>
  );
}

function Priority({ ctx, assessments }) {
  const { client, me, targets } = ctx;
  const spv = isSpv(me);
  const state = useLoad(async () => {
    const [programs, items] = await Promise.all([
      run(supabase.from("priority_programs").select("*").eq("client_id", client.id).order("created_at", { ascending: false })),
      run(supabase.from("priority_items").select("*").eq("client_id", client.id).order("sort")),
    ]);
    return { programs, items };
  }, [client.id]);
  const [edit, setEdit] = useState(null);
  const { busy, error, act } = useAction();
  const made = new Set(targets.map(t => t.priority_item_id).filter(Boolean));
  const download = (p, items) => act(async () => {
    const [logoBuf, { buildPriorityBlob }] = await Promise.all([fetch(logoUrl).then(r => r.arrayBuffer()), import("../lib/reportDocx.js")]);
    downloadBlob(await buildPriorityBlob({ client, program: p, items, logo: new Uint8Array(logoBuf) }), `Prioritas_Program_ABA_${client.full_name.replace(/[^\w\-]+/g, "_")}.docx`);
  });
  const remove = p => { if (window.confirm("Hapus prioritas program ini? Target yang sudah dibuat darinya tidak ikut terhapus.")) act(async () => { await run(supabase.from("priority_programs").delete().eq("id", p.id)); await state.reload(); await ctx.reload(); }); };
  return (
    <div className="card">
      <div className="row spread"><h2>Prioritas program</h2>{spv && <button className="btn primary sm" onClick={() => setEdit({})}>Buat prioritas program</button>}</div>
      <p className="small muted" style={{ marginTop: 0 }}>Disusun supervisor setelah asesmen, dari tujuan di databank. Terapis membuat target dari sini di tab Program.</p>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{({ programs, items }) => programs.length ? programs.map(p => {
        const mine = items.filter(it => it.program_id === p.id);
        const heads = [...new Set(mine.map(it => it.heading || "Lainnya"))];
        return (
          <div key={p.id} className="pprog">
            <div className="row spread">
              <div><b>Asesmen {p.assessment_date ? fmtDate(p.assessment_date) : "tanpa tanggal"}</b> {p.status === "published" ? <Pill color="#3F7613" bg="#EDF7DF">Diterbitkan</Pill> : <Pill color="#55657A" bg="#EAEFF5">Draft</Pill>}
                <div className="small muted">{mine.length} tujuan, {mine.filter(it => made.has(it.id)).length} sudah jadi target. {p.signer}</div></div>
              <div className="row">
                <button className="btn sm" disabled={busy} onClick={() => download(p, mine)}>Download Word</button>
                {p.status === "published" && <button className="btn sm" onClick={() => go(`/clients/${client.id}/program`)}>Buat target</button>}
                {spv && <><button className="btn sm" onClick={() => setEdit(p)}>Ubah</button><button className="btn sm danger" onClick={() => remove(p)}>Hapus</button></>}
              </div>
            </div>
            {p.note && <div className="small muted" style={{ marginTop: 6 }}>{p.note}</div>}
            {heads.map(h => (
              <div key={h}><div className="bank-h"><span>{h}</span></div>
                <ol className="goals">{mine.filter(it => (it.heading || "Lainnya") === h).map(it => (
                  <li key={it.id}>{it.goal}{it.note && <span className="muted"> *{it.note}</span>}{made.has(it.id) && <> <Pill color="#1B5E97" bg="#E6F1FA">Sudah jadi target</Pill></>}</li>))}</ol>
              </div>))}
          </div>);
      }) : <div className="muted">{spv ? "Belum ada prioritas program untuk klien ini." : "Supervisor belum menyusun prioritas program untuk klien ini."}</div>}</Loader>
      {edit && <PriorityEditor ctx={ctx} program={edit.id ? edit : null} items={edit.id ? state.data.items.filter(it => it.program_id === edit.id) : []} assessments={assessments}
        onClose={() => setEdit(null)} onSaved={() => { setEdit(null); state.reload(); }} />}
    </div>
  );
}

export default function ClientAssessment({ ctx }) {
  const state = useLoad(() => run(supabase.from("assessments").select("id,type,client_name,client_no,asesor,assessment_date,test_round,total_score,max_score,kesimpulan,file_path,report_docx_path,client_id,created_at")
    .in("type", Object.keys(BT_TYPES)).order("created_at", { ascending: false })), [ctx.client.id]);
  return (
    <Loader state={state}>{rows => (<>
      {ctx.client.status === "pending" && <div className="info">Anak ini masih dalam proses asesmen. Setelah prioritas program terbit, pilih Mulai terapi di halaman Asesmen.</div>}
      <Documents ctx={ctx} />
      <Assessments ctx={ctx} rows={rows} reload={state.reload} />
      <Priority ctx={ctx} assessments={rows.filter(a => a.client_id === ctx.client.id)} />
    </>)}</Loader>
  );
}
