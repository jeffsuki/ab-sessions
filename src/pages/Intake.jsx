import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, Pill, Avatar, go, useAction } from "../lib/ui.jsx";
import { ageText, fmtDate, todayStr } from "../lib/logic.js";
import { ClientForm, ClientPicker } from "./Clients.jsx";

// Intake follows the centre's flow: enquiry in the CRM, registration form and reinforcer survey
// (filled in Fillout, uploaded here), assessments if needed, then therapy.
export const DOC_KINDS = { registration: "Formulir registrasi", reinforcer: "Reinforcer survey", mchat: "M-CHAT", other: "Dokumen lain" };
export const BT_TYPES = { VBMAPP: "VB-MAPP", ABLLS: "ABLLS-R" };
const BUCKET = "client-docs";
const MAX_BYTES = 15 * 1024 * 1024;

export async function openDocument(doc) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(doc.file_path, 300);
  if (error) throw new Error(error.message);
  window.open(data.signedUrl, "_blank", "noopener");
}

// Registration form, reinforcer survey and other intake papers for one child.
export function Documents({ ctx, onChange }) {
  const { client, me } = ctx;
  const state = useLoad(() => run(supabase.from("client_documents").select("*").eq("client_id", client.id).order("doc_date", { ascending: false })), [client.id]);
  const [add, setAdd] = useState(null);
  const { busy, error, act } = useAction();
  const upload = e => { e.preventDefault(); act(async () => {
    const file = add.file;
    if (!file) throw new Error("Pilih berkasnya dulu.");
    if (file.size > MAX_BYTES) throw new Error("Berkas terlalu besar. Maksimal 15 MB.");
    const path = `${client.id}/${add.kind}-${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined });
    if (up.error) throw new Error(up.error.message);
    await run(supabase.from("client_documents").insert({ client_id: client.id, kind: add.kind, title: add.title.trim() || DOC_KINDS[add.kind], file_path: path, file_name: file.name,
      doc_date: add.doc_date, note: add.note || null, uploaded_by: me.id }));
    setAdd(null); await state.reload(); onChange?.();
  }); };
  const remove = d => { if (window.confirm(`Hapus "${d.title}"?`)) act(async () => {
    await supabase.storage.from(BUCKET).remove([d.file_path]);
    await run(supabase.from("client_documents").delete().eq("id", d.id)); await state.reload(); onChange?.(); }); };
  const start = kind => setAdd({ kind, title: DOC_KINDS[kind], doc_date: todayStr(), note: "", file: null });
  return (
    <div className="card">
      <div className="row spread"><h2>Formulir intake</h2><button className="btn sm" onClick={() => start("other")}>Unggah dokumen lain</button></div>
      <p className="small muted" style={{ marginTop: 0 }}>Formulir registrasi dan reinforcer survey diisi orang tua lewat Fillout. Unduh hasilnya, lalu unggah di sini supaya tersimpan bersama data anak.</p>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{rows => (<>
        <div className="docgrid">{["registration", "reinforcer", "mchat"].map(k => { const has = rows.filter(r => r.kind === k); const soon = k === "mchat"; return (
          <div key={k} className={"doc" + (has.length ? " ok" : "")}>
            <b>{DOC_KINDS[k]}</b>
            <div className="small muted">{has.length ? `Terunggah ${fmtDate(has[0].doc_date)}` : soon ? "Formulir M-CHAT di aplikasi ini menyusul. Sementara, unggah hasilnya." : "Belum ada"}</div>
            <div className="row" style={{ marginTop: 8 }}>
              {has[0] && <button className="btn sm" onClick={() => act(() => openDocument(has[0]))}>Buka</button>}
              <button className="btn sm primary" onClick={() => start(k)}>{has.length ? "Unggah versi baru" : "Unggah"}</button>
            </div>
          </div>); })}</div>
        {rows.length > 0 && <table className="t" style={{ marginTop: 14 }}>
          <thead><tr><th>Dokumen</th><th>Tanggal</th><th>Berkas</th><th>Catatan</th><th /></tr></thead>
          <tbody>{rows.map(d => (
            <tr key={d.id}><td><b>{d.title}</b><div className="small muted">{DOC_KINDS[d.kind]}</div></td><td>{fmtDate(d.doc_date)}</td><td className="muted">{d.file_name || "-"}</td><td className="muted">{d.note || "-"}</td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => act(() => openDocument(d))}>Buka</button>{" "}<button className="btn sm danger" onClick={() => remove(d)}>Hapus</button></td></tr>))}</tbody>
        </table>}
      </>)}</Loader>
      {add && <Modal title={`Unggah ${DOC_KINDS[add.kind].toLowerCase()}`} onClose={() => setAdd(null)}>
        <form onSubmit={upload}>
          {error && <div className="err">{error}</div>}
          <Field label="Berkas (PDF, gambar, Word atau Excel, maksimal 15 MB)"><input type="file" required accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.csv" onChange={e => setAdd({ ...add, file: e.target.files[0] || null })} /></Field>
          <div className="grid2">
            <Field label="Judul"><input required value={add.title} onChange={e => setAdd({ ...add, title: e.target.value })} /></Field>
            <Field label="Tanggal diisi"><input type="date" required value={add.doc_date} onChange={e => setAdd({ ...add, doc_date: e.target.value })} /></Field>
          </div>
          <Field label="Catatan"><input value={add.note} onChange={e => setAdd({ ...add, note: e.target.value })} /></Field>
          <button className="btn primary" disabled={busy}>{busy ? "Mengunggah" : "Unggah"}</button>
        </form></Modal>}
    </div>
  );
}

// Top-level Asesmen page: children in the intake stage, and the history of every assessment and form.
export default function Intake() {
  const state = useLoad(async () => {
    const [clients, assessments, docs, programs] = await Promise.all([
      run(supabase.from("clients").select("*").order("created_at", { ascending: false })),
      run(supabase.from("assessments").select("id,type,client_name,asesor,assessment_date,test_round,total_score,max_score,client_id,created_at").in("type", Object.keys(BT_TYPES)).order("created_at", { ascending: false })),
      run(supabase.from("client_documents").select("*").order("created_at", { ascending: false })),
      run(supabase.from("priority_programs").select("client_id,status")),
    ]);
    return { clients, assessments, docs, programs };
  }, []);
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState(null);
  const [make, setMake] = useState(null);
  const [q, setQ] = useState("");
  const { error, act } = useAction();
  return (
    <>
      <div className="row spread" style={{ marginBottom: 6 }}><h1>Asesmen</h1><div className="row"><button className="btn" onClick={() => setMake({ client_id: "", type: "VBMAPP" })}>Buat asesmen</button><button className="btn primary" onClick={() => setAdding(true)}>Daftarkan anak</button></div></div>
      <p className="muted" style={{ marginTop: 0 }}>Dari pendaftaran sampai siap terapi: formulir registrasi, reinforcer survey, asesmen, lalu prioritas program.</p>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{({ clients, assessments, docs, programs }) => {
        const name = Object.fromEntries(clients.map(c => [c.id, c.full_name]));
        const waiting = clients.filter(c => c.status === "pending");
        const has = (c, kind) => docs.some(d => d.client_id === c.id && d.kind === kind);
        const assessedOnly = c => act(async () => { await run(supabase.from("clients").update({ status: "assessment_only" }).eq("id", c.id)); await state.reload(); });
        const begin = c => act(async () => { await run(supabase.from("clients").update({ status: "active", date_admitted: c.date_admitted || todayStr() }).eq("id", c.id)); await state.reload(); });
        const history = [
          ...assessments.map(a => ({ key: `a${a.id}`, date: a.assessment_date || a.created_at.slice(0, 10), client_id: a.client_id, who: a.client_id ? name[a.client_id] : a.client_name || "Tanpa nama",
            what: `${BT_TYPES[a.type]}${a.test_round ? ` ke-${a.test_round}` : ""}`, detail: [a.asesor, a.total_score != null ? `skor ${a.total_score}${a.max_score ? ` / ${a.max_score}` : ""}` : null].filter(Boolean).join(", "), a })),
          ...docs.map(d => ({ key: `d${d.id}`, date: d.doc_date, client_id: d.client_id, who: name[d.client_id] || "-", what: d.title, detail: d.file_name || "", d })),
        ].filter(h => `${h.who} ${h.what}`.toLowerCase().includes(q.toLowerCase())).sort((x, y) => (x.date < y.date ? 1 : -1));
        return (<>
          <h2 style={{ marginTop: 18 }}>Pending, dalam proses asesmen ({waiting.length})</h2>
          {waiting.length ? <div className="list">{waiting.map(c => {
            const n = assessments.filter(a => a.client_id === c.id).length, pub = programs.some(p => p.client_id === c.id && p.status === "published");
            const steps = [["Registrasi", has(c, "registration")], ["Reinforcer survey", has(c, "reinforcer")], [n ? `${n} asesmen` : "Asesmen", n > 0], ["Prioritas program", pub]];
            return (
              <div key={c.id} className="item intake">
                <Avatar name={c.full_name} />
                <div className="grow"><b>{c.full_name}</b><div className="small muted">{c.date_of_birth ? ageText(c.date_of_birth) : "Tanggal lahir belum diisi"}{c.airtable_client_id ? ", terhubung ke CRM" : ""}</div>
                  <div className="row" style={{ gap: 6, marginTop: 6 }}>{steps.map(([label, ok]) => <span key={label} className={"step" + (ok ? " ok" : "")}>{label}</span>)}</div></div>
                <button className="btn sm" onClick={() => go(`/clients/${c.id}/assessment`)}>Buka</button>
                <button className="btn sm" title="Asesmen selesai, tidak lanjut terapi" onClick={() => assessedOnly(c)}>Asesmen saja</button>
                <button className="btn sm primary" onClick={() => begin(c)}>Mulai terapi</button>
              </div>);
          })}</div> : <div className="card muted">Tidak ada anak yang sedang dalam proses asesmen. Pilih Daftarkan anak setelah pendaftaran masuk lewat CRM.</div>}

          <div className="row spread" style={{ margin: "22px 0 10px" }}><h2 style={{ margin: 0 }}>Riwayat asesmen dan formulir</h2>
            <input className="input" style={{ margin: 0, maxWidth: 280 }} placeholder="Cari nama atau jenis" value={q} onChange={e => setQ(e.target.value)} /></div>
          <div className="card">{history.length ? <table className="t">
            <thead><tr><th>Tanggal</th><th>Anak</th><th>Jenis</th><th>Keterangan</th><th /></tr></thead>
            <tbody>{history.map(h => (
              <tr key={h.key}><td style={{ whiteSpace: "nowrap" }}>{fmtDate(h.date)}</td>
                <td>{h.client_id ? <a onClick={() => go(`/clients/${h.client_id}/assessment`)}><b>{h.who}</b></a> : <><b>{h.who}</b> <Pill color="#A2540A" bg="#FDEBD8">Belum ditautkan</Pill></>}</td>
                <td>{h.what}</td><td className="muted">{h.detail || "-"}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  {h.d && <button className="btn sm" onClick={() => act(() => openDocument(h.d))}>Buka</button>}
                  {h.a && !h.client_id && <button className="btn sm primary" onClick={() => setLink({ a: h.a, client_id: "" })}>Tautkan ke anak</button>}
                  {h.a && h.client_id && <button className="btn sm" onClick={() => go(`/clients/${h.client_id}/assessment`)}>Lihat</button>}
                </td></tr>))}</tbody>
          </table> : <div className="muted">Belum ada asesmen atau formulir.</div>}</div>
          {make && <Modal title="Buat asesmen" onClose={() => setMake(null)}>
            <form onSubmit={e => { e.preventDefault(); go(`/assess/${make.type}/${make.client_id}`); }}>
              <Field label="Anak"><ClientPicker clients={clients} value={make.client_id} onChange={id => setMake({ ...make, client_id: id })} /></Field>
              <Field label="Jenis asesmen"><select value={make.type} onChange={e => setMake({ ...make, type: e.target.value })}>
                {Object.entries(BT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option disabled>M-CHAT (menyusul)</option></select></Field>
              <p className="small muted">Anak belum terdaftar? Tutup jendela ini lalu pilih Daftarkan anak.</p>
              <button className="btn primary" disabled={!make.client_id}>Mulai</button>
            </form></Modal>}
          {link && <Modal title={`Tautkan ${BT_TYPES[link.a.type]} ${link.a.client_name || ""}`} onClose={() => setLink(null)}>
            <form onSubmit={e => { e.preventDefault(); act(async () => { await run(supabase.from("assessments").update({ client_id: link.client_id }).eq("id", link.a.id)); setLink(null); await state.reload(); }); }}>
              <Field label="Anak"><ClientPicker clients={clients} value={link.client_id} onChange={id => setLink({ ...link, client_id: id })} /></Field>
              <button className="btn primary" disabled={!link.client_id}>Tautkan</button>
            </form></Modal>}
        </>);
      }}</Loader>
      {adding && <ClientForm intake initial={{ full_name: "", nickname: "", date_of_birth: "", gender: "", status: "pending", date_admitted: "", client_no: "", airtable_client_id: "", note: "" }}
        onClose={() => setAdding(false)} onSaved={c => { setAdding(false); go(`/clients/${c.id}/assessment`); }} />}
    </>
  );
}
