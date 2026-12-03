import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, go, useAction } from "../lib/ui.jsx";
import { METHODS } from "../lib/logic.js";
import TargetEditor from "./TargetEditor.jsx";

// Small generic editor for simple lookup tables.
function Lookup({ table, title, intro, fields, order }) {
  const state = useLoad(() => run(supabase.from(table).select("*").order(order)), [table]);
  const [edit, setEdit] = useState(null);
  const { busy, error, act } = useAction();
  const blank = Object.fromEntries(fields.map(f => [f.key, f.default ?? ""]));
  const save = e => {
    e.preventDefault();
    act(async () => {
      const row = Object.fromEntries(fields.map(f => [f.key, f.type === "number" ? Number(edit[f.key]) || 0 : edit[f.key] || (f.required ? "" : null)]));
      await run(edit.id ? supabase.from(table).update(row).eq("id", edit.id) : supabase.from(table).insert(row));
      setEdit(null); await state.reload();
    });
  };
  const remove = row => { if (window.confirm(`Hapus "${row[fields[0].key]}"?`)) act(async () => { await run(supabase.from(table).delete().eq("id", row.id)); await state.reload(); }); };
  return (
    <div className="card">
      <div className="row spread"><h2>{title}</h2><button className="btn primary sm" onClick={() => setEdit(blank)}>+ Tambah</button></div>
      <p className="small muted">{intro}</p>
      {error && !edit && <div className="err">{error}</div>}
      <Loader state={state}>{rows => (
        <table className="t">
          <thead><tr>{fields.map(f => <th key={f.key}>{f.label}</th>)}<th /></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id}>
              {fields.map(f => <td key={f.key}>{f.type === "color" ? <span className="pill" style={{ background: r[f.key], color: "#fff" }}>{r[f.key]}</span> : r[f.key]}</td>)}
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => setEdit(r)}>Ubah</button> <button className="btn sm danger" onClick={() => remove(r)}>Hapus</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}</Loader>
      {edit && (
        <Modal title={title} onClose={() => setEdit(null)}>
          <form onSubmit={save}>
            {error && <div className="err">{error}</div>}
            {fields.map(f => (
              <Field key={f.key} label={f.label}>
                {f.options
                  ? <select value={edit[f.key] ?? ""} onChange={e => setEdit({ ...edit, [f.key]: e.target.value })}>{f.options.map(o => <option key={o}>{o}</option>)}</select>
                  : <input type={f.type || "text"} required={f.required} value={edit[f.key] ?? ""} onChange={e => setEdit({ ...edit, [f.key]: e.target.value })} />}
              </Field>
            ))}
            <button className="btn primary" disabled={busy}>Simpan</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Databank() {
  const state = useLoad(async () => {
    const [targets, curricula, prompts] = await Promise.all([
      run(supabase.from("databank_targets").select("*").order("title")),
      run(supabase.from("curricula").select("*").order("name")),
      run(supabase.from("prompts").select("*").order("sort_order")),
    ]);
    return { targets, curricula, prompts };
  }, []);
  const [edit, setEdit] = useState(null);
  const [q, setQ] = useState("");
  const { error, act } = useAction();
  return (
    <div className="card">
      <div className="row spread"><h2>Target databank</h2><button className="btn primary sm" onClick={() => setEdit({})}>+ Target baru</button></div>
      <p className="small muted">Template target yang bisa dipakai ulang untuk klien mana pun. Menambahkannya ke klien membuat salinan; mengubah template tidak mengubah target klien.</p>
      <input className="input" placeholder="Cari judul…" value={q} onChange={e => setQ(e.target.value)} style={{ marginBottom: 10 }} />
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{d => {
        const cur = Object.fromEntries(d.curricula.map(c => [c.id, c]));
        const rows = d.targets.filter(t => t.title.toLowerCase().includes(q.toLowerCase()));
        return (<>
          {rows.length ? <table className="t">
            <thead><tr><th>Judul</th><th>Curriculum</th><th>Method</th><th /></tr></thead>
            <tbody>{rows.map(t => (
              <tr key={t.id}>
                <td><b>{t.title}</b><div className="small muted">{t.clinical_description}</div></td>
                <td>{cur[t.curriculum_id]?.name || "-"}</td><td>{METHODS[t.method]}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <button className="btn sm" onClick={() => setEdit(t)}>Ubah</button>{" "}
                  <button className="btn sm danger" onClick={() => { if (window.confirm(`Hapus "${t.title}"?`)) act(async () => { await run(supabase.from("databank_targets").delete().eq("id", t.id)); await state.reload(); }); }}>Hapus</button>
                </td>
              </tr>
            ))}</tbody>
          </table> : <div className="muted">Databank masih kosong.</div>}
          {edit && <TargetEditor mode="template" initial={edit.id ? edit : null} curricula={d.curricula} prompts={d.prompts}
            onClose={() => setEdit(null)} onSaved={() => { setEdit(null); state.reload(); }} />}
        </>);
      }}</Loader>
    </div>
  );
}

const TABS = { curricula: "Curricula", databank: "Databank", prompts: "Prompting", behaviors: "Problem behaviors" };

export default function Repository({ tab }) {
  return (
    <>
      <h1 style={{ marginBottom: 14 }}>Pustaka klinis</h1>
      <div className="tabs">{Object.entries(TABS).map(([k, v]) => <a key={k} className={tab === k ? "on" : ""} onClick={() => go(`/repo/${k}`)}>{v}</a>)}</div>
      {tab === "curricula" && <Lookup table="curricula" title="Curricula" order="name" intro="Kelompok untuk mengklasifikasi target."
        fields={[{ key: "name", label: "Nama", required: true }, { key: "color", label: "Warna", type: "color", default: "#1E75BC" }, { key: "description", label: "Deskripsi" }]} />}
      {tab === "databank" && <Databank />}
      {tab === "prompts" && <Lookup table="prompts" title="Prompting" order="sort_order" intro="Pilihan prompt bawaan saat membuat target Prompting. Target yang sudah ada menyimpan salinannya sendiri, jadi perubahan di sini hanya berlaku untuk target baru."
        fields={[{ key: "code", label: "Kode", required: true }, { key: "name", label: "Nama", required: true }, { key: "color", label: "Warna", type: "color", default: "#718096" },
          { key: "kind", label: "Jenis", options: ["prompt", "incorrect", "independent"], default: "prompt" }, { key: "sort_order", label: "Urutan", type: "number", default: 0 }]} />}
      {tab === "behaviors" && <Lookup table="behavior_codes" title="Problem behavior codes" order="code" intro="Kode perilaku yang bisa dihitung pada kartu target saat sesi."
        fields={[{ key: "code", label: "Kode", required: true }, { key: "name", label: "Nama", required: true }]} />}
    </>
  );
}
