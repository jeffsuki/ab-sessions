import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, go, useAction } from "../lib/ui.jsx";
import { METHODS, isSpv } from "../lib/logic.js";
import TargetEditor from "./TargetEditor.jsx";

// Small generic editor for simple lookup tables.
function Lookup({ table, title, intro, fields, order, can }) {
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
      <div className="row spread"><h2>{title}</h2>{can && <button className="btn primary sm" onClick={() => setEdit(blank)}>Tambah</button>}</div>
      <p className="small muted">{intro}</p>
      {error && !edit && <div className="err">{error}</div>}
      <Loader state={state}>{rows => (
        <table className="t">
          <thead><tr>{fields.map(f => <th key={f.key}>{f.label}</th>)}<th /></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id}>
              {fields.map(f => <td key={f.key}>{f.type === "color" ? <span className="pill" style={{ background: r[f.key], color: "#fff" }}>{r[f.key]}</span> : r[f.key]}</td>)}
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{can && <><button className="btn sm" onClick={() => setEdit(r)}>Ubah</button> <button className="btn sm danger" onClick={() => remove(r)}>Hapus</button></>}</td>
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

// Databank: one tab per curriculum down the left, that curriculum's targets on the right.
function Databank({ sub, can }) {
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
    <>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{d => {
        const cats = d.curricula.map(c => ({ ...c, n: d.targets.filter(t => t.curriculum_id === c.id).length }));
        const loose = d.targets.filter(t => !t.curriculum_id).length;
        if (loose) cats.push({ id: "none", name: "Tanpa curriculum", color: "#C3CCD8", n: loose });
        const active = cats.find(c => c.id === sub) || cats.find(c => c.n) || cats[0];
        const name = Object.fromEntries(cats.map(c => [c.id, c.name]));
        const text = q.trim().toLowerCase();
        const rows = text
          ? d.targets.filter(t => `${t.title} ${t.simplified_description || ""} ${t.subcategory || ""}`.toLowerCase().includes(text))
          : d.targets.filter(t => (t.curriculum_id || "none") === active?.id);
        const groups = {};
        rows.forEach(t => { const k = (text ? `${name[t.curriculum_id || "none"] || "Lainnya"}, ` : "") + (t.subcategory || "Lainnya"); (groups[k] ||= []).push(t); });
        return (
          <div className="lib">
            <nav className="lib-nav" aria-label="Curriculum">
              <input className="input" style={{ margin: "0 0 8px" }} placeholder="Cari di semua curriculum" value={q} onChange={e => setQ(e.target.value)} />
              <div className="lib-tabs">{cats.map(c => (
                <a key={c.id} className={!text && active?.id === c.id ? "on" : ""} onClick={() => { setQ(""); go(`/repo/databank/${c.id}`); }}>
                  <span className="cdot" style={{ background: c.color }} /><span className="grow">{c.name}</span><span className="small muted">{c.n}</span></a>))}</div>
            </nav>
            <div className="card lib-main">
              <div className="row spread" style={{ marginBottom: 6 }}>
                <h2 style={{ margin: 0 }}>{text ? `Hasil pencarian (${rows.length})` : <><span className="cdot" style={{ background: active?.color, display: "inline-block", marginRight: 8 }} />{active?.name} ({rows.length})</>}</h2>
                {can && <button className="btn primary sm" onClick={() => setEdit({ curriculum_id: active && active.id !== "none" ? active.id : "" })}>Tambah target</button>}
              </div>
              <p className="small muted" style={{ marginTop: 0 }}>Template yang bisa dipakai untuk klien mana pun. Menambahkannya ke klien membuat salinan, jadi mengubah template tidak mengubah target klien.</p>
              {Object.entries(groups).sort(([x], [y]) => x.localeCompare(y)).map(([k, items]) => (
                <div key={k}>
                  <div className="bank-h"><span>{k}</span><span className="small muted">{items.length}</span></div>
                  <table className="t"><tbody>{items.map(t => (
                    <tr key={t.id}>
                      <td><b>{t.title}</b><div className="small muted">{t.simplified_description || t.clinical_description}</div></td>
                      <td style={{ whiteSpace: "nowrap" }}>{METHODS[t.method]}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {can && <><button className="btn sm" onClick={() => setEdit(t)}>Ubah</button>{" "}
                        <button className="btn sm danger" onClick={() => { if (window.confirm(`Hapus "${t.title}"?`)) act(async () => { await run(supabase.from("databank_targets").delete().eq("id", t.id)); await state.reload(); }); }}>Hapus</button></>}
                      </td>
                    </tr>))}</tbody></table>
                </div>))}
              {!rows.length && <div className="muted">{text ? "Tidak ada target yang cocok." : "Belum ada target di curriculum ini. Pilih Tambah target untuk membuat yang pertama."}</div>}
            </div>
            {edit && <TargetEditor mode="template" initial={edit.id || edit.curriculum_id ? edit : null} curricula={d.curricula} prompts={d.prompts}
              onClose={() => setEdit(null)} onSaved={() => { setEdit(null); state.reload(); }} />}
          </div>);
      }}</Loader>
    </>
  );
}

const TABS = { curricula: "Curricula", databank: "Databank", prompts: "Prompting", behaviors: "Problem behaviors" };

export default function Repository({ tab, sub, me }) {
  const can = isSpv(me);
  return (
    <>
      <h1 style={{ marginBottom: 14 }}>Pustaka klinis</h1>
      {!can && <div className="info">Pustaka dikelola oleh supervisor. Anda bisa melihat dan memakai isinya untuk klien.</div>}
      <div className="tabs">{Object.entries(TABS).map(([k, v]) => <a key={k} className={tab === k ? "on" : ""} onClick={() => go(`/repo/${k}`)}>{v}</a>)}</div>
      {tab === "curricula" && <Lookup can={can} table="curricula" title="Curricula" order="name" intro="Kelompok untuk mengklasifikasi target."
        fields={[{ key: "name", label: "Nama", required: true }, { key: "color", label: "Warna", type: "color", default: "#1E75BC" }, { key: "description", label: "Deskripsi" }]} />}
      {tab === "databank" && <Databank sub={sub} can={can} />}
      {tab === "prompts" && <Lookup can={can} table="prompts" title="Prompting" order="sort_order" intro="Pilihan prompt bawaan saat membuat target Prompting. Target yang sudah ada menyimpan salinannya sendiri, jadi perubahan di sini hanya berlaku untuk target baru."
        fields={[{ key: "code", label: "Kode", required: true }, { key: "name", label: "Nama", required: true }, { key: "color", label: "Warna", type: "color", default: "#718096" },
          { key: "kind", label: "Jenis", options: ["prompt", "incorrect", "independent"], default: "prompt" }, { key: "sort_order", label: "Urutan", type: "number", default: 0 }]} />}
      {tab === "behaviors" && <Lookup can={can} table="behavior_codes" title="Problem behavior codes" order="code" intro="Kode perilaku yang bisa dihitung pada kartu target saat sesi."
        fields={[{ key: "code", label: "Kode", required: true }, { key: "name", label: "Nama", required: true }]} />}
    </>
  );
}
