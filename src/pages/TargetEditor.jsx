import { useEffect, useState } from "react";
import { supabase, run } from "../supabase.js";
import { Modal, Field, useAction } from "../lib/ui.jsx";
import { METHODS, STATUSES, defaultConfig, statusPatch, todayStr, PROMPT_HIERARCHIES, similarTitles, titleKey } from "../lib/logic.js";

const blank = { title: "", curriculum_id: "", method: "prompting", status: "pending", clinical_description: "", simplified_description: "",
  config: defaultConfig("prompting"), prompt_codes: [], track_behaviors: false, rec_rule: "consecutive", rec_count: 2,
  next_target_id: "", prompt_hierarchy: "", expected_month: "", binder_note: "", priority_item_id: null };

// mode "client": a target for one client.  mode "template": a databank entry.
export default function TargetEditor({ mode, initial, clientId, curricula, prompts, siblings = [], onSaved, onClose }) {
  const [f, setF] = useState(() => {
    const base = { ...blank, ...(initial || {}) };
    if (!initial?.prompt_codes?.length && base.method === "prompting") base.prompt_codes = prompts;
    base.curriculum_id = base.curriculum_id || ""; base.next_target_id = base.next_target_id || "";
    return base;
  });
  const { busy, error, act } = useAction();
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const cfg = (k, v) => setF(p => ({ ...p, config: { ...p.config, [k]: v } }));
  const num = v => (v === "" ? "" : Number(v));
  const selected = new Set((f.prompt_codes || []).map(p => p.code));

  const changeMethod = method => setF(p => ({ ...p, method, config: defaultConfig(method), prompt_codes: method === "prompting" ? (p.prompt_codes.length ? p.prompt_codes : prompts) : [] }));
  const togglePrompt = pr => set("prompt_codes", selected.has(pr.code) ? f.prompt_codes.filter(p => p.code !== pr.code) : prompts.filter(p => selected.has(p.code) || p.code === pr.code));

  // Databank only: look for an entry that already says the same thing under a slightly different name.
  const [bank, setBank] = useState([]);
  const [anyway, setAnyway] = useState("");          // the title the user confirmed as really different
  useEffect(() => { if (mode === "template") run(supabase.from("databank_targets").select("id,title,curriculum_id,subcategory")).then(setBank).catch(() => {}); }, [mode]);
  const curName = id => curricula.find(c => c.id === id)?.name || "No curriculum";
  const alike = mode === "template" ? similarTitles(f.title, bank, { exceptId: initial?.id }) : [];
  const twin = alike.find(r => titleKey(r.title) === titleKey(f.title) && (r.curriculum_id || "") === (f.curriculum_id || ""));
  const close = alike.filter(r => r.score >= 0.8);

  const save = e => {
    e.preventDefault();
    act(async () => {
      if (twin) throw new Error(`"${twin.title}" already exists in ${curName(twin.curriculum_id)}. Use that one, or give this target a different name.`);
      if (close.length && anyway !== f.title.trim()) { setAsk(true); return; }
      if (f.method === "prompting") {
        if (!f.prompt_codes.length) throw new Error("Choose at least one prompt.");
        if (!selected.has(f.config.goal_code)) throw new Error("The goal prompt must be one of the selected prompts.");
      }
      const common = { title: f.title.trim(), curriculum_id: f.curriculum_id || null, method: f.method,
        clinical_description: f.clinical_description || null, simplified_description: f.simplified_description || null,
        config: f.config, prompt_codes: f.prompt_codes.map(({ code, name, color, kind }) => ({ code, name, color, kind })) };
      if (mode === "template") {
        const row = { ...common, subcategory: (f.subcategory || "").trim() || null };
        const q = initial?.id ? supabase.from("databank_targets").update(row).eq("id", initial.id) : supabase.from("databank_targets").insert(row);
        return onSaved(await run(q.select().single()));
      }
      let row = { ...common, track_behaviors: f.track_behaviors, rec_rule: f.rec_rule, rec_count: Number(f.rec_count) || 1,
        next_target_id: f.next_target_id || null, prompt_hierarchy: f.prompt_hierarchy || null, expected_month: f.expected_month || null,
        binder_note: (f.binder_note || "").trim() || null, priority_item_id: f.priority_item_id || null };
      if (initial?.id) {
        if (f.status !== initial.status) row = { ...row, ...statusPatch(initial.status, f.status, todayStr()) };
        onSaved(await run(supabase.from("targets").update(row).eq("id", initial.id).select().single()));
      } else {
        row = { ...row, client_id: clientId, ...statusPatch("pending", f.status, todayStr()) };
        const items = f.group ? [...new Set((f.items || "").split("\n").map(x => x.trim()).filter(Boolean))] : [];
        if (f.group && !items.length) throw new Error("Write at least one item for this group, one per line.");
        const made = await run(supabase.from("targets").insert(f.group ? { ...row, kind: "group", next_target_id: null } : row).select().single());
        if (f.group) await run(supabase.from("targets").insert(items.map(title => ({ ...row, title, group_id: made.id, next_target_id: null }))));
        onSaved(made);
      }
    });
  };

  const [ask, setAsk] = useState(false);
  const Direction = () => (
    <Field label="Goal direction"><select value={f.config.direction} onChange={e => cfg("direction", e.target.value)}>
      <option value="increase">Increase (at least)</option><option value="decrease">Decrease (at most)</option></select></Field>
  );

  return (
    <Modal wide title={(initial?.id ? "Edit " : "New: ") + (mode === "template" ? "target databank" : "target")} onClose={onClose}>
      <form onSubmit={save}>
        {error && <div className="err">{error}</div>}
        <Field label="Title"><input required value={f.title} onChange={e => { set("title", e.target.value); setAsk(false); }} /></Field>
        {alike.length > 0 && <div className={"alike" + (ask || twin ? " warn" : "")} role="status">
          <b>{twin ? "This target already exists" : ask ? "This looks like a target that already exists. Use the existing one, or create anyway?" : "Similar targets already in the databank"}</b>
          {alike.map(r => <div key={r.id} className="row spread"><span>{r.title} <span className="small muted">{curName(r.curriculum_id)}{r.subcategory ? `, ${r.subcategory}` : ""}{r.score >= 0.8 ? ", very similar" : ""}</span></span>
            <button type="button" className="btn sm" onClick={onClose}>Use this one</button></div>)}
          {ask && !twin && <div className="row" style={{ justifyContent: "flex-end", marginTop: 6 }}><button type="button" className="btn sm primary" onClick={() => { setAnyway(f.title.trim()); setAsk(false); }}>It is different, keep my title</button></div>}
        </div>}
        <div className="grid3">
          <Field label="Data collection method"><select value={f.method} onChange={e => changeMethod(e.target.value)} disabled={!!initial?.id && mode === "client"}>
            {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Curriculum"><select value={f.curriculum_id} onChange={e => set("curriculum_id", e.target.value)}>
            <option value="">—</option>{curricula.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          {mode === "template" && <Field label="Subcategory"><input value={f.subcategory || ""} onChange={e => set("subcategory", e.target.value)} placeholder="e.g. Requesting items" /></Field>}
          {mode === "client" && <Field label="Status"><select value={f.status} onChange={e => set("status", e.target.value)}>
            {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>}
        </div>
        {mode === "client" && !initial?.id && <>
          <label className="switch" style={{ marginBottom: 10 }}><input type="checkbox" checked={!!f.group} onChange={e => set("group", e.target.checked)} />Grouped target: several items recorded the same way, recorded and mastered one by one</label>
          {f.group && <Field label="Items in the group, one per line"><textarea className="long" style={{ minHeight: 140 }} value={f.items || ""} onChange={e => set("items", e.target.value)} placeholder={"sleep\nstand\nsit"} /></Field>}
        </>}
        <Field label="Clinical description (for therapists & supervisors)"><textarea value={f.clinical_description || ""} onChange={e => set("clinical_description", e.target.value)} /></Field>
        <Field label="Simplified description (for parents, used in reports)"><textarea value={f.simplified_description || ""} onChange={e => set("simplified_description", e.target.value)} /></Field>

        <h3 style={{ marginTop: 6 }}>Goal &amp; success metric</h3>
        {f.method === "prompting" && (<>
          <div className="row" style={{ marginBottom: 10 }}>{prompts.map(p => (
            <label key={p.code} className="switch"><input type="checkbox" checked={selected.has(p.code)} onChange={() => togglePrompt(p)} />
              <span className="pill" style={{ background: p.color, color: "#fff" }}>{p.code}</span>{p.name}</label>
          ))}</div>
          <div className="grid2">
            <Field label="Goal prompt"><select value={f.config.goal_code} onChange={e => cfg("goal_code", e.target.value)}>
              {!selected.has(f.config.goal_code) && <option value={f.config.goal_code}>{f.config.goal_code} (not selected)</option>}
              {f.prompt_codes.map(p => <option key={p.code} value={p.code}>{p.code} — {p.name}</option>)}</select></Field>
            <Field label="Minimum successes per session"><input type="number" min="1" required value={f.config.min_count} onChange={e => cfg("min_count", num(e.target.value))} /></Field>
          </div>
        </>)}
        {(f.method === "trial" || f.method === "percentage") && <div className="grid2">
          <Field label="Goal (% correct)"><input type="number" min="1" max="100" required value={f.config.goal_pct} onChange={e => cfg("goal_pct", num(e.target.value))} /></Field>
          <Field label="Minimum number of trials"><input type="number" min="1" required value={f.config.min_trials} onChange={e => cfg("min_trials", num(e.target.value))} /></Field>
        </div>}
        {f.method === "frequency" && <div className="grid2"><Direction />
          <Field label="Goal (count per session)"><input type="number" min="0" required value={f.config.goal_count} onChange={e => cfg("goal_count", num(e.target.value))} /></Field></div>}
        {(f.method === "duration" || f.method === "latency") && <div className="grid2"><Direction />
          <Field label={f.method === "duration" ? "Goal (total seconds per session)" : "Goal (average seconds)"}><input type="number" min="0" required value={f.config.goal_seconds} onChange={e => cfg("goal_seconds", num(e.target.value))} /></Field></div>}
        {f.method === "interval" && <div className="grid2"><Direction />
          <Field label="Goal (% of intervals)"><input type="number" min="0" max="100" required value={f.config.goal_pct} onChange={e => cfg("goal_pct", num(e.target.value))} /></Field>
          <Field label="Number of intervals"><input type="number" min="1" max="60" required value={f.config.interval_count} onChange={e => cfg("interval_count", num(e.target.value))} /></Field>
          <Field label="Length of each interval (seconds)"><input type="number" min="1" required value={f.config.interval_seconds} onChange={e => cfg("interval_seconds", num(e.target.value))} /></Field></div>}
        {f.method === "probe" && <p className="muted small">Cold probe: one first trial per session, recorded Yes or No.</p>}

        {mode === "client" && (<>
          <h3 style={{ marginTop: 6 }}>Mastery recommendations</h3>
          <div className="grid2">
            <Field label="Rule"><select value={f.rec_rule} onChange={e => set("rec_rule", e.target.value)}>
              <option value="consecutive">Consecutive successes</option><option value="total">Total successful sessions</option><option value="off">No recommendation</option></select></Field>
            <Field label="Number of sessions"><input type="number" min="1" value={f.rec_count} disabled={f.rec_rule === "off"} onChange={e => set("rec_count", num(e.target.value))} /></Field>
          </div>
          <Field label="Next target after mastered (progression)"><select value={f.next_target_id} onChange={e => set("next_target_id", e.target.value)}>
            <option value="">—</option>{siblings.filter(s => s.id !== initial?.id).map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></Field>
          <h3 style={{ marginTop: 6 }}>Binder</h3>
          <div className="grid2">
            <Field label="Prompt hierarchy"><select value={f.prompt_hierarchy || ""} onChange={e => set("prompt_hierarchy", e.target.value)}>
              <option value="">—</option>{PROMPT_HIERARCHIES.map(h => <option key={h}>{h}</option>)}</select></Field>
            <Field label="Expected target completion"><input type="month" value={(f.expected_month || "").slice(0, 7)} onChange={e => set("expected_month", e.target.value ? `${e.target.value}-01` : "")} /></Field>
          </div>
          <Field label="Binder note (reason if mastery passes the expected date)"><input value={f.binder_note || ""} onChange={e => set("binder_note", e.target.value)} /></Field>
          <p className="small muted" style={{ marginTop: 0 }}>After mastery the target enters the maintenance schedule automatically: 3 probes must be 100%, then twice a week, once a week, once every 2 weeks, and once a month three times.</p>
          <label className="switch" style={{ marginBottom: 14 }}><input type="checkbox" checked={f.track_behaviors} onChange={e => set("track_behaviors", e.target.checked)} />Record problem behavior on this target card</label>
        </>)}
        <button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </Modal>
  );
}
