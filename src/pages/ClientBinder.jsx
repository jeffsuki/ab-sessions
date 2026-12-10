import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, Pill, StatusPill, go, useAction } from "../lib/ui.jsx";
import { fmtDate, todayStr, quarterOf, quarterRange, inQuarter, monthName, PROMPT_HIERARCHIES, maintenanceLabel, MAINT_STEPS, advanceMaintenance,
  probeStatus, probeItemPass, probeItemDone, PROBE_STATUS, caregiverDue, defaultConfig, metric } from "../lib/logic.js";
import { loadHistory } from "../lib/data.js";
import TargetEditor from "./TargetEditor.jsx";

export const PARTS = { maintenance: "Maintenance", caregiver: "Caregiver training", probe: "Probe history" };

// Part 3. Generated from the maintenance checks recorded in sessions.
function Maintenance({ ctx }) {
  const { client, targets } = ctx;
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const tracked = targets.filter(t => t.kind !== "group" && (t.maintained_at || (t.status === "mastered" && t.maintenance?.enabled) || t.maintenance?.last_result === "fail"));
  const ids = tracked.map(t => t.id).join(",");
  const from = `${month}-01`, to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const state = useLoad(() => loadHistory(ids ? ids.split(",") : [], { from, to }), [ids, month]);
  // Checks that were due in a session but not done, with the reason the therapist gave.
  const skips = useLoad(async () => { const rows = ids ? await run(supabase.from("session_entries").select("target_id,data,updated_at").in("target_id", ids.split(",")).eq("recorded", false)) : [];
    const m = {}; rows.filter(r => r.data?.skip_reason).sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1)).forEach(r => { (m[r.target_id] ||= []).push(r.data.skip_reason); }); return m; }, [ids]);
  const group = Object.fromEntries(targets.filter(t => t.kind === "group").map(t => [t.id, t.title]));
  return (
    <div className="card">
      <div className="row spread"><h2 style={{ margin: 0 }}>Maintenance, {monthName(from)}</h2><input className="input" style={{ margin: 0, width: "auto" }} type="month" aria-label="Month" value={month} onChange={e => e.target.value && setMonth(e.target.value)} /></div>
      <p className="small muted">Each check is 3 probes and must be 100%. Pass: move to {MAINT_STEPS.map(s => s.label).join(", ")}, then maintained. Fail: the target is re-opened with the phase line RE-OPEN TARGET. Checks are recorded in the session, so this table fills itself in.</p>
      <div className="row small" style={{ marginBottom: 10 }}><span className="mchip pass">Exactly 100%</span><span className="mchip fail">Below 100%</span></div>
      <Loader state={state}>{hist => tracked.length ? <table className="t binder">
        <thead><tr><th>Maintained</th><th>No</th><th>Program</th><th>Checks this month</th><th>Not done</th><th>Current schedule</th><th>Next check</th></tr></thead>
        <tbody>{tracked.map((t, i) => {
          const checks = (hist[t.id] || []).filter(e => e.data?.mode === "maintenance");
          return (
            <tr key={t.id}>
              <td>{t.maintained_at ? <Pill color="#3F7613" bg="#EDF7DF">Maintained {fmtDate(t.maintained_at)}</Pill> : "-"}</td><td>{i + 1}</td>
              <td><a onClick={() => go(`/clients/${client.id}/program/${t.id}`)}><b>{t.group_id ? `${group[t.group_id] || "Group"}: ${t.title}` : t.title}</b></a></td>
              <td>{checks.length ? <div className="row" style={{ gap: 6 }}>{checks.map(e => <span key={e.id} className={"mchip " + (e.success ? "pass" : "fail")} title={metric(t, e.data).display}>{fmtDate(e.date)}</span>)}</div> : <span className="muted">No checks yet</span>}</td>
              <td>{skips.data?.[t.id]?.length ? <span style={{ color: "#C96A0B", fontWeight: 600 }}>{skips.data[t.id].length}x<div className="small muted" style={{ fontWeight: 400 }}>last: {skips.data[t.id].at(-1)}</div></span> : "-"}</td>
              <td>{t.status !== "mastered" ? <StatusPill status={t.status} /> : maintenanceLabel(t.maintenance)}{t.maintenance?.last_result === "fail" && t.status !== "mastered" && <div className="small muted">Re-open</div>}</td>
              <td>{t.status === "mastered" && t.maintenance?.next_due ? <span style={t.maintenance.next_due <= todayStr() ? { color: "#C96A0B", fontWeight: 600 } : null}>{fmtDate(t.maintenance.next_due)}</span> : "-"}</td>
            </tr>);
        })}</tbody>
      </table> : <div className="muted">No mastered targets yet. Targets appear here automatically once mastered.</div>}</Loader>
    </div>
  );
}

// Part 4. Caregiver training. Each objective carries the specific skills the parent will be taught, and how far the parent has come with each.
// The steps follow behavioural skills training: explain and model, the parent practises with feedback, the parent does it alone.
const CG_STEPS = { todo: { label: "Not yet taught", color: "#718096", bg: "#EDF2F7" }, practising: { label: "Practising with help", color: "#A2540A", bg: "#FDEBD8" }, done: { label: "Does it independently", color: "#3F7613", bg: "#EDF7DF" } };
const CG_NEXT = { todo: "practising", practising: "done", done: "todo" };
function Caregiver({ ctx }) {
  const { client, me } = ctx;
  const state = useLoad(() => run(supabase.from("caregiver_trainings").select("*").eq("client_id", client.id).order("date_introduced", { ascending: false })), [client.id]);
  const [edit, setEdit] = useState(null);
  const [open, setOpen] = useState(null);
  const { busy, error, act } = useAction();
  const save = e => { e.preventDefault(); act(async () => {
    // keep the progress of specifics whose wording did not change
    const old = Object.fromEntries((edit.specifics || []).map(x => [x.text, x.status]));
    const specifics = [...new Set(edit.list.split("\n").map(x => x.trim()).filter(Boolean))].map(text => ({ text, status: old[text] || "todo" }));
    const row = { objective: edit.objective.trim(), definition: edit.definition || null, date_introduced: edit.date_introduced || null, date_met: edit.date_met || null, note: edit.note || null, specifics };
    const made = await run((edit.id ? supabase.from("caregiver_trainings").update(row).eq("id", edit.id) : supabase.from("caregiver_trainings").insert({ ...row, client_id: client.id, created_by: me.id })).select().single());
    setEdit(null); setOpen(made.id); await state.reload(); }); };
  // Tapping a specific moves it one step on; when the last one is done the objective is dated as met.
  const step = (r, i) => act(async () => {
    const specifics = r.specifics.map((x, j) => (j === i ? { ...x, status: CG_NEXT[x.status] || "practising" } : x));
    const all = specifics.every(x => x.status === "done");
    await run(supabase.from("caregiver_trainings").update({ specifics, date_met: all ? r.date_met || todayStr() : null }).eq("id", r.id)); await state.reload(); });
  const form = r => ({ ...r, definition: r.definition || "", date_met: r.date_met || "", note: r.note || "", specifics: r.specifics || [], list: (r.specifics || []).map(x => x.text).join("\n") });
  return (
    <div className="card">
      <div className="row spread"><h2 style={{ margin: 0 }}>Caregiver training</h2><button className="btn primary sm" onClick={() => setEdit(form({ objective: "", date_introduced: todayStr() }))}>Add training</button></div>
      <p className="small muted">At least 30 minutes of consultation or practice with the parent or caregiver. New clients (under 1 month of therapy): every 2 weeks. Existing clients: at least once a quarter. Not required for teletherapy. Click an objective to see the specifics being taught.</p>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{rows => { const due = caregiverDue(client.date_admitted, rows.map(r => r.date_introduced).filter(Boolean).sort().at(-1), todayStr()); return (<>
        {due.due ? <div className="info">Caregiver training is due{due.next ? ` (due ${fmtDate(due.next)})` : ""}. Rule for this client: {due.isNew ? "every 2 weeks" : "once a quarter"}.</div>
          : <div className="small muted" style={{ marginBottom: 10 }}>Next training due by {fmtDate(due.next)}.</div>}
        {rows.length ? <div className="list cg">{rows.map((r, i) => { const sp = r.specifics || [], n = sp.filter(x => x.status === "done").length, on = open === r.id; return (
          <div key={r.id} className="trow">
            <div className={"item click prow" + (on ? " open" : "")} style={{ "--bar": r.date_met ? "#6BA539" : n || sp.some(x => x.status === "practising") ? "#F4D430" : "#C3CCD8" }} aria-expanded={on} onClick={() => setOpen(on ? null : r.id)}>
              <div className="grow"><b><span className={"caret" + (on ? " on" : "")} aria-hidden="true">›</span>{i + 1}. {r.objective}</b>
                <div className="small muted">Introduced {r.date_introduced ? fmtDate(r.date_introduced) : "-"}{sp.length ? `, ${n} of ${sp.length} specifics independent` : ", no specifics listed yet"}</div></div>
              {r.date_met ? <Pill color="#3F7613" bg="#EDF7DF">Met {fmtDate(r.date_met)}</Pill> : <Pill color="#A2540A" bg="#FDEBD8">In training</Pill>}
            </div>
            {on && <div className="tpanel" onClick={e => e.stopPropagation()}>
              <section>
                <div className="row spread"><h3>Specifics taught to the parent</h3>
                  <div className="row"><button className="btn sm" onClick={() => setEdit(form(r))}>Edit</button>
                    <button className="btn sm danger" onClick={() => { if (window.confirm(`Delete "${r.objective}"?`)) act(async () => { await run(supabase.from("caregiver_trainings").delete().eq("id", r.id)); await state.reload(); }); }}>Delete</button></div></div>
                {r.definition && <p className="small" style={{ margin: "8px 0 0" }}><span className="muted">Definition: </span>{r.definition}</p>}
                {sp.length ? <ol className="cgl">{sp.map((x, j) => { const st = CG_STEPS[x.status] || CG_STEPS.todo; return (
                  <li key={j}><span className="grow">{x.text}</span>
                    <button className="cgs" style={{ color: st.color, background: st.bg }} disabled={busy} title="Tap to move to the next step" aria-label={`${x.text}: ${st.label}. Tap to change`} onClick={() => step(r, j)}>{st.label}</button></li>); })}</ol>
                  : <p className="muted small">No specifics yet. Press Edit and list what the parent will be taught, one per line.</p>}
                {sp.length > 0 && <p className="small muted" style={{ marginBottom: 0 }}>Tap a status to move it on: not yet taught, practising with help, does it independently. The objective is marked met when every specific is independent.</p>}
                {r.note && <p className="small" style={{ marginBottom: 0 }}><span className="muted">Notes: </span>{r.note}</p>}
              </section>
            </div>}
          </div>); })}</div> : <div className="muted">No caregiver training recorded yet.</div>}
      </>); }}</Loader>
      {edit && <Modal title={edit.id ? "Edit caregiver training" : "New caregiver training"} onClose={() => setEdit(null)}>
        <form onSubmit={save}>
          <Field label="Objective (fill in with the target)"><input required value={edit.objective} onChange={e => setEdit({ ...edit, objective: e.target.value })} /></Field>
          <Field label="Definition (must be objective)"><textarea value={edit.definition} onChange={e => setEdit({ ...edit, definition: e.target.value })} /></Field>
          <Field label="Specifics to teach the parent, one per line"><textarea rows={5} value={edit.list} placeholder={"Wait 3 seconds before prompting\nGive the item right after the request\nDo not give the item when the child cries"} onChange={e => setEdit({ ...edit, list: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="Date introduced"><input type="date" value={edit.date_introduced || ""} onChange={e => setEdit({ ...edit, date_introduced: e.target.value })} /></Field>
            <Field label="Date met"><input type="date" value={edit.date_met || ""} onChange={e => setEdit({ ...edit, date_met: e.target.value })} /></Field>
          </div>
          <Field label="Notes"><input value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /></Field>
          <button className="btn primary" disabled={busy}>Save</button>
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
        <div className="row spread"><h2 style={{ margin: 0 }}>Probe</h2><button className="btn primary sm" onClick={() => setAdd({ title: "", curriculum_id: "", probe_date: todayStr(), items: "" })}>New probe</button></div>
        <p className="small muted">To get valid baseline data. Each item is tried 3 times; tap a box for Yes, tap again for No. All Yes means PROBE-OUT (can already do). Otherwise PROBE-IN, and the items not yet mastered can be made into targets right away. Old probe data is kept.</p>
        {error && <div className="err">{error}</div>}
      </div>
      <Loader state={state}>{rows => rows.length ? rows.map(p => {
        const items = local[p.id] || p.items || [], st = probeStatus(items), failing = items.filter(it => probeItemDone(it) && !probeItemPass(it));
        return (
          <div key={p.id} className="card">
            <div className="row spread">
              <div><div className="row small muted" style={{ gap: 6 }}><span className="cdot" style={{ background: cur[p.curriculum_id]?.color || "#C3CCD8" }} />{cur[p.curriculum_id]?.name || "No curriculum"}, {fmtDate(p.probe_date)}</div><b style={{ fontSize: 16 }}>{p.title}</b></div>
              <div className="row"><Pill color={PROBE_STATUS[st].color} bg={PROBE_STATUS[st].bg}>{PROBE_STATUS[st].label}</Pill>
                {failing.length > 0 && !p.target_id && <button className="btn sm primary" onClick={() => setMake({ probe: p, failing })}>Make target ({failing.length})</button>}
                <button className="btn sm danger" onClick={() => { if (window.confirm(`Delete the probe "${p.title}"?`)) act(async () => { await run(supabase.from("probes").delete().eq("id", p.id)); await state.reload(); }); }}>Delete</button></div>
            </div>
            <table className="t binder" style={{ marginTop: 10 }}>
              <thead><tr><th>Item</th><th>Trial 1</th><th>Trial 2</th><th>Trial 3</th><th>Result</th><th>Notes</th></tr></thead>
              <tbody>{items.map((it, i) => (
                <tr key={i}><td><b>{it.label}</b></td>
                  {[0, 1, 2].map(k => { const v = it.trials?.[k] ?? null; return (
                    <td key={k}><button className={"pcell" + (v === true ? " y" : v === false ? " n" : "")} aria-label={`${it.label}, trial ${k + 1}: ${v === true ? "Yes" : v === false ? "No" : "empty"}`}
                      onClick={() => setItems(p, items.map((x, j) => (j === i ? { ...x, trials: [0, 1, 2].map(m => (m === k ? cycle(x.trials?.[m]) : x.trials?.[m] ?? null)) } : x)))}>{v === true ? "Yes" : v === false ? "No" : ""}</button></td>); })}
                  <td>{!probeItemDone(it) ? <span className="muted">-</span> : probeItemPass(it) ? <span style={{ color: "var(--ok)", fontWeight: 600 }}>Can already do</span> : <span style={{ color: "#A2540A", fontWeight: 600 }}>Needs teaching</span>}</td>
                  <td><input className="cellin" aria-label={`Note ${it.label}`} defaultValue={it.note || ""} onBlur={e => { if (e.target.value !== (it.note || "")) setItems(p, items.map((x, j) => (j === i ? { ...x, note: e.target.value } : x))); }} /></td></tr>))}</tbody>
            </table>
          </div>);
      }) : <div className="card muted">No probes for this client yet.</div>}</Loader>
      {add && <Modal title="New probe" onClose={() => setAdd(null)}>
        <form onSubmit={create}>
          <Field label="What is probed"><input required value={add.title} onChange={e => setAdd({ ...add, title: e.target.value })} placeholder="e.g. Tacting noun verb" /></Field>
          <div className="grid2">
            <Field label="Curriculum"><select value={add.curriculum_id} onChange={e => setAdd({ ...add, curriculum_id: e.target.value })}><option value="">—</option>{curricula.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Date"><input type="date" required value={add.probe_date} onChange={e => setAdd({ ...add, probe_date: e.target.value })} /></Field>
          </div>
          <Field label="Items, one per line (leave empty for a concept without items)"><textarea className="long" style={{ minHeight: 140 }} value={add.items} onChange={e => setAdd({ ...add, items: e.target.value })} placeholder={"eat rice\nhold head\nput on shoes"} /></Field>
          <button className="btn primary" disabled={busy}>Create probe</button>
        </form></Modal>}
      {make && <TargetEditor mode="client" clientId={client.id} curricula={ctx.curricula} prompts={ctx.prompts} siblings={ctx.targets}
        initial={{ title: make.probe.title, curriculum_id: make.probe.curriculum_id || "", method: "trial", config: defaultConfig("trial"), status: "in_acquisition",
          ...(make.failing.length > 1 || make.failing[0].label !== make.probe.title ? { group: true, items: make.failing.map(it => it.label).join("\n") } : {}) }}
        onClose={() => setMake(null)} onSaved={() => { setMake(null); ctx.reload(); go(`/clients/${client.id}/program`); }} />}
    </>
  );
}

export default function ClientBinder({ ctx, sub }) {
  const part = sub;
  return (
    <>
      {part === "maintenance" && <Maintenance ctx={ctx} />}
      {part === "caregiver" && <Caregiver ctx={ctx} />}
      {part === "probe" && <Probes ctx={ctx} />}
    </>
  );
}
