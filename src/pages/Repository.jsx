import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, go, useAction } from "../lib/ui.jsx";
import { METHODS, isSpv } from "../lib/logic.js";
import TargetEditor from "./TargetEditor.jsx";

// Small generic editor for simple lookup tables.
function Lookup({ table, title, intro, fields, order, can }) {
  const state = useLoad(() => run(supabase.from(table).select("*").order(order)), [table], `repo:${table}`);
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
  const remove = row => { if (window.confirm(`Delete "${row[fields[0].key]}"?`)) act(async () => { await run(supabase.from(table).delete().eq("id", row.id)); await state.reload(); }); };
  return (
    <div className="card">
      <div className="row spread"><h2>{title}</h2>{can && <button className="btn primary sm" onClick={() => setEdit(blank)}>Add</button>}</div>
      <p className="small muted">{intro}</p>
      {error && !edit && <div className="err">{error}</div>}
      <Loader state={state}>{rows => (
        <table className="t">
          <thead><tr>{fields.map(f => <th key={f.key}>{f.label}</th>)}<th /></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id}>
              {fields.map(f => <td key={f.key}>{f.type === "color" ? <span className="pill" style={{ background: r[f.key], color: "#fff" }}>{r[f.key]}</span> : r[f.key]}</td>)}
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{can && <><button className="btn sm" onClick={() => setEdit(r)}>Edit</button> <button className="btn sm danger" onClick={() => remove(r)}>Delete</button></>}</td>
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
            <button className="btn primary" disabled={busy}>Save</button>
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
  }, [], "databank-full");
  const [edit, setEdit] = useState(null);
  const [q, setQ] = useState("");
  const { error, act } = useAction();
  return (
    <>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{d => {
        const cats = d.curricula.map(c => ({ ...c, n: d.targets.filter(t => t.curriculum_id === c.id).length }));
        const loose = d.targets.filter(t => !t.curriculum_id).length;
        if (loose) cats.push({ id: "none", name: "No curriculum", color: "#C3CCD8", n: loose });
        const active = cats.find(c => c.id === sub) || cats.find(c => c.n) || cats[0];
        const name = Object.fromEntries(cats.map(c => [c.id, c.name]));
        const text = q.trim().toLowerCase();
        const rows = text
          ? d.targets.filter(t => `${t.title} ${t.simplified_description || ""} ${t.subcategory || ""}`.toLowerCase().includes(text))
          : d.targets.filter(t => (t.curriculum_id || "none") === active?.id);
        const groups = {};
        rows.forEach(t => { const k = (text ? `${name[t.curriculum_id || "none"] || "Other"}, ` : "") + (t.subcategory || "Other"); (groups[k] ||= []).push(t); });
        return (
          <div className="lib">
            <nav className="lib-nav" aria-label="Curriculum">
              <input className="input" style={{ margin: "0 0 8px" }} placeholder="Search all curricula" value={q} onChange={e => setQ(e.target.value)} />
              <div className="lib-tabs">{cats.map(c => (
                <a key={c.id} className={!text && active?.id === c.id ? "on" : ""} onClick={() => { setQ(""); go(`/repo/databank/${c.id}`); }}>
                  <span className="cdot" style={{ background: c.color }} /><span className="grow">{c.name}</span><span className="small muted">{c.n}</span></a>))}</div>
            </nav>
            <div className="card lib-main">
              <div className="row spread" style={{ marginBottom: 6 }}>
                <h2 style={{ margin: 0 }}>{text ? `Search results (${rows.length})` : <><span className="cdot" style={{ background: active?.color, display: "inline-block", marginRight: 8 }} />{active?.name} ({rows.length})</>}</h2>
                {can && <button className="btn primary sm" onClick={() => setEdit({ curriculum_id: active && active.id !== "none" ? active.id : "" })}>Add target</button>}
              </div>
              <p className="small muted" style={{ marginTop: 0 }}>Templates that can be used for any client. Adding one to a client makes a copy, so changing the template does not change the client's target.</p>
              {Object.entries(groups).sort(([x], [y]) => x.localeCompare(y)).map(([k, items]) => (
                <div key={k}>
                  <div className="bank-h"><span>{k}</span><span className="small muted">{items.length}</span></div>
                  <table className="t"><tbody>{items.map(t => (
                    <tr key={t.id}>
                      <td><b>{t.title}</b><div className="small muted">{t.simplified_description || t.clinical_description}</div></td>
                      <td style={{ whiteSpace: "nowrap" }}>{METHODS[t.method]}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {can && <><button className="btn sm" onClick={() => setEdit(t)}>Edit</button>{" "}
                        <button className="btn sm danger" onClick={() => { if (window.confirm(`Delete "${t.title}"?`)) act(async () => { await run(supabase.from("databank_targets").delete().eq("id", t.id)); await state.reload(); }); }}>Delete</button></>}
                      </td>
                    </tr>))}</tbody></table>
                </div>))}
              {!rows.length && <div className="muted">{text ? "No matching targets." : "No targets in this curriculum yet. Choose Add target to create the first one."}</div>}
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
      <h1 style={{ marginBottom: 14 }}>Clinical library</h1>
      {!can && <div className="info">The library is managed by supervisors. You can view it and use its contents for clients.</div>}
      <div className="tabs">{Object.entries(TABS).map(([k, v]) => <a key={k} className={tab === k ? "on" : ""} onClick={() => go(`/repo/${k}`)}>{v}</a>)}</div>
      {tab === "curricula" && <Lookup can={can} table="curricula" title="Curricula" order="name" intro="Groups for classifying targets."
        fields={[{ key: "name", label: "Name", required: true }, { key: "color", label: "Color", type: "color", default: "#1E75BC" }, { key: "description", label: "Description" }]} />}
      {tab === "databank" && <Databank sub={sub} can={can} />}
      {tab === "prompts" && <Lookup can={can} table="prompts" title="Prompting" order="sort_order" intro="Default prompt choices when creating a Prompting target. Existing targets keep their own copy, so changes here only apply to new targets."
        fields={[{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "color", label: "Color", type: "color", default: "#718096" },
          { key: "kind", label: "Type", options: ["prompt", "incorrect", "independent"], default: "prompt" }, { key: "sort_order", label: "Order", type: "number", default: 0 }]} />}
      {tab === "behaviors" && <Lookup can={can} table="behavior_codes" title="Problem behavior codes" order="code" intro="Behavior codes that can be counted on a target card during a session."
        fields={[{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }]} />}
    </>
  );
}
