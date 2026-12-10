// What opens under a program row: details, then the graph, then the session records (Blüm's order, colours and shapes).
import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, StatusPill, Pill, Shape, go, useAction } from "../lib/ui.jsx";
import { METHODS, STATUSES, goalText, metric, todayStr, fmtDate, maintenanceLabel, recordColumns, recordCounts, dataFromCounts,
  promptFill, statusPatchFor, statusPatch, isProbeOut, PROBE_STATE } from "../lib/logic.js";
import { loadHistory } from "../lib/data.js";
import { chartSvg, targetChart } from "../lib/chart.js";
import TargetEditor from "./TargetEditor.jsx";

// Asked after a successful probe, and again from the red reminder on the row or in a session.
export function ProbePassedPrompt({ target, onClose, onDone }) {
  const { busy, error, act } = useAction();
  const yes = () => act(async () => { await run(supabase.from("targets").update(statusPatchFor(target, "mastered", todayStr(), true)).eq("id", target.id)); await onDone(); });
  return (
    <Modal title="Probe passed" onClose={onClose}>
      {error && <div className="err">{error}</div>}
      <p style={{ marginTop: 0 }}><b>{target.title}</b>: every probe trial was correct. Change the status to mastered?</p>
      <p className="small muted">Probe out means mastered, with no teaching and no maintenance checks.</p>
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose}>Not now</button>
        <button className="btn primary" disabled={busy} onClick={yes}>Yes, mark mastered</button>
      </div>
    </Modal>
  );
}

const listOf = text => text.split(/[,\s]+/).map(Number).filter(n => Number.isFinite(n) && n >= 0);

// Correct a session record after the session.
function RecordEdit({ target, entry, onClose, onSaved }) {
  const cols = entry.data?.mode === "maintenance" ? [{ code: "+", name: "Probe correct" }, { code: "-", name: "Probe incorrect" }] : recordColumns(target);
  const [counts, setCounts] = useState(() => recordCounts(target, entry.data) || {});
  const [single, setSingle] = useState(() => target.method === "frequency" ? String(Number(entry.data?.count) || 0) : (entry.data?.[target.method === "duration" ? "episodes" : "latencies"] || []).join(", "));
  const [comment, setComment] = useState(entry.comment || "");
  const { busy, error, act } = useAction();
  const save = e => { e.preventDefault(); act(async () => {
    const data = cols ? dataFromCounts(target, entry.data, counts)
      : target.method === "frequency" ? { ...entry.data, count: Math.max(0, Math.round(Number(single) || 0)), touched: true }
      : { ...entry.data, [target.method === "duration" ? "episodes" : "latencies"]: listOf(single) };
    const m = metric(target, data);
    if (!m.hasData) throw new Error("A record needs at least one value. To remove it, use Delete record.");
    await run(supabase.from("session_entries").update({ data, comment: comment.trim() || null, value: m.value, success: m.success, updated_at: new Date().toISOString() }).eq("id", entry.id));
    await onSaved();
  }); };
  return (
    <Modal title={`Edit record, ${fmtDate(entry.date)}`} onClose={onClose}>
      <form onSubmit={save}>
        {error && <div className="err">{error}</div>}
        {cols ? <div className="recedit">{cols.map(c => (
          <label key={c.code} className="f"><span className="row" style={{ gap: 6 }}><Shape code={c.code} color={c.color} />{c.name}</span>
            <input type="number" min="0" step="1" inputMode="numeric" value={counts[c.code] ?? 0} onChange={e => setCounts({ ...counts, [c.code]: e.target.value })} /></label>))}</div>
          : target.method === "frequency" ? <Field label="Occurrences"><input type="number" min="0" step="1" value={single} onChange={e => setSingle(e.target.value)} /></Field>
          : <Field label={target.method === "duration" ? "Episodes in seconds, separated by commas" : "Latencies in seconds, separated by commas"}><input value={single} onChange={e => setSingle(e.target.value)} /></Field>}
        <Field label="Comment"><input value={comment} onChange={e => setComment(e.target.value)} /></Field>
        <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Save record</button></div>
      </form>
    </Modal>
  );
}

export default function TargetPanel({ target, ctx, passed, plan, pstate }) {
  const state = useLoad(async () => {
    const [hist, lines] = await Promise.all([loadHistory([target.id]), run(supabase.from("phase_lines").select("*").eq("target_id", target.id).order("line_date"))]);
    return { entries: hist[target.id] || [], lines };
  }, [target.id], `target:${target.id}`);
  const cols = recordColumns(target);
  const [mode, setMode] = useState(target.method === "prompting" ? "frequency" : "percentage");
  const [only, setOnly] = useState(null);
  const [editing, setEditing] = useState(false);
  const [phase, setPhase] = useState(null);
  const [rec, setRec] = useState(null);
  const { error, act } = useAction();
  const staff = Object.fromEntries(ctx.staff.map(s => [s.id, s.full_name]));
  const setStatus = to => act(async () => { await run(supabase.from("targets").update(statusPatchFor(target, to, todayStr(), passed)).eq("id", target.id)); await ctx.reload(); });
  const remove = () => { if (window.confirm(`Delete the target "${target.title}" with all its data?`)) act(async () => { await run(supabase.from("targets").delete().eq("id", target.id)); await ctx.reload(); }); };
  const delRec = e => { if (window.confirm(`Delete the record of ${fmtDate(e.date)}? This cannot be undone.`)) act(async () => { await run(supabase.from("session_entries").delete().eq("id", e.id)); await state.reload(); }); };
  const next = ctx.targets.find(t => t.id === target.next_target_id);
  const pct = mode === "percentage";

  return (
    <div className="tpanel" onClick={e => e.stopPropagation()}>
      {error && <div className="err">{error}</div>}
      <section>
        <div className="row spread"><h3>Details</h3>
          <div className="row"><button className="btn sm" onClick={() => setEditing(true)}>Edit</button><button className="btn sm danger" onClick={remove}>Delete</button></div></div>
        {plan && <div className="planbox"><div className="small muted">Plan: prompt hierarchy, expected completion, notes</div>{plan}</div>}
        <div className="grid2">
          <div><div className="small muted">Data collection method</div>{METHODS[target.method]}</div>
          <div><div className="small muted">Status</div><StatusPill status={target.status} target={target} />{pstate && <> <Pill color={PROBE_STATE[pstate].color} bg={PROBE_STATE[pstate].bg}>{PROBE_STATE[pstate].label}</Pill></>}</div>
          <div><div className="small muted">Clinical description</div>{target.clinical_description || "-"}</div>
          <div><div className="small muted">Simplified description</div>{target.simplified_description || "-"}</div>
          <div><div className="small muted">Goal &amp; success metric</div><b>{goalText(target)}</b></div>
          <div><div className="small muted">Mastery recommendations</div>{target.rec_rule === "off" ? "Inactive" : `${target.rec_count} successful sessions ${target.rec_rule === "consecutive" ? "in a row" : "(total)"}`}</div>
          <div><div className="small muted">Maintenance</div>{target.status !== "mastered" ? "Start after mastered" : isProbeOut(target) ? "Not needed (probe out)" : `${maintenanceLabel(target.maintenance)}${target.maintenance?.next_due ? `, next check ${fmtDate(target.maintenance.next_due)}` : ""}`}</div>
          <div><div className="small muted">Next target</div>{next ? next.title : "-"}</div>
        </div>
        {target.method === "prompting" && <div className="legend">{(target.prompt_codes || []).map(p => <span key={p.code}><Shape code={p.code} color={p.color} /><b>{p.code}</b> {p.name}</span>)}</div>}
        <div className="row small muted" style={{ marginTop: 10 }}>
          <span>Introduced: {fmtDate(target.introduced_at)}</span><span>Paused: {fmtDate(target.paused_at)}</span><span>Reintroduced: {fmtDate(target.reintroduced_at)}</span>
          <span>Mastered: {fmtDate(target.mastered_at)}</span><span>Discontinued: {fmtDate(target.discontinued_at)}</span>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <span className="small muted">Change status:</span>
          {Object.keys(STATUSES).filter(s => s !== target.status).map(s => <button key={s} className="btn sm" onClick={() => setStatus(s)}>{STATUSES[s].label}</button>)}
          {/* a mastered target can be switched by hand between the two kinds of mastered */}
          {target.status === "mastered" && (isProbeOut(target)
            ? <button className="btn sm" onClick={() => act(async () => { await run(supabase.from("targets").update({ maintenance: statusPatch("in_acquisition", "mastered", todayStr()).maintenance }).eq("id", target.id)); await ctx.reload(); })}>Set probe in (maintenance needed)</button>
            : <button className="btn sm" onClick={() => act(async () => { await run(supabase.from("targets").update({ maintenance: { enabled: false, probe_out: true } }).eq("id", target.id)); await ctx.reload(); })}>Set probe out (no maintenance)</button>)}
        </div>
      </section>

      <Loader state={state}>{({ entries, lines }) => (<>
        <section>
          <div className="row spread">
            <div className="row"><h3>Progress <span className="count">{entries.length}</span></h3>
              {cols && <select className="cellin" aria-label="Graph shows" value={mode} onChange={e => setMode(e.target.value)}><option value="frequency">By frequency</option><option value="percentage">By percentage</option></select>}</div>
            <button className="btn sm" onClick={() => setPhase({ line_date: todayStr(), label: "" })}>+ Phase line</button>
          </div>
          {cols && cols.length > 1 && <div className="pfilter">
            <button className={only ? "" : "on"} onClick={() => setOnly(null)}>All</button>
            {cols.map(c => <button key={c.code} className={only === c.code ? "on" : ""} onClick={() => setOnly(only === c.code ? null : c.code)}><Shape code={c.code} color={c.color} />{c.name}</button>)}
          </div>}
          <div className="chart" dangerouslySetInnerHTML={{ __html: chartSvg(targetChart(target, entries, lines, cols ? { mode, only } : {})) }} />
          {lines.length > 0 && <div className="row small" style={{ marginTop: 8 }}>{lines.map(l => (
            <Pill key={l.id}>{fmtDate(l.line_date)} · {l.label} <a onClick={() => act(async () => { await run(supabase.from("phase_lines").delete().eq("id", l.id)); await state.reload(); })}>×</a></Pill>))}</div>}
        </section>
        <section>
          <div className="row"><h3>Session records <span className="count">{entries.length}</span></h3>
            {cols && <div className="seg" role="group" aria-label="Records show"><button className={pct ? "" : "on"} onClick={() => setMode("frequency")}>Frequency</button><button className={pct ? "on" : ""} onClick={() => setMode("percentage")}>Percentage</button></div>}</div>
          {entries.length ? <div style={{ overflowX: "auto" }}><table className="t recs">
            <thead><tr><th>Date</th>
              {cols ? cols.map(c => <th key={c.code} className="num" title={c.name}><Shape code={c.code} color={c.color} size={11} /> {c.code === "+" || c.code === "-" || c.code === "P" ? c.name : c.code}</th>) : <th>Result</th>}
              <th>Goal</th><th>Recorded by</th><th>Comments</th><th /></tr></thead>
            <tbody>{[...entries].reverse().map(e => { const c = recordCounts(target, e.data), total = c ? Object.values(c).reduce((a, b) => a + b, 0) : 0; return (
              <tr key={e.id}><td style={{ whiteSpace: "nowrap" }}>{fmtDate(e.date)}{e.data?.mode === "maintenance" && <div className="small muted">maintenance</div>}</td>
                {cols ? cols.map(col => { const n = c?.[col.code] || 0, f = promptFill(col.code, col.color); return (
                  <td key={col.code} className="num"><span className={"rc" + (n ? " on" : "")} style={n ? { background: f.bg, color: f.ink, boxShadow: `inset 0 0 0 1.5px ${f.line}` } : null}>{pct ? `${total ? Math.round(n / total * 100) : 0}%` : n}</span></td>); })
                  : <td><span className="rc on wide" style={{ background: e.success ? "#2AB1A8" : "#E4E4E4", color: e.success ? "#fff" : "#4A5568" }}>{metric(target, e.data).display}</span></td>}
                <td>{e.success ? <Pill color="#3F7613" bg="#EDF7DF">Met</Pill> : <Pill color="#A2540A" bg="#FDEBD8">Not yet</Pill>}</td>
                <td>{staff[e.staff_id] ? <span className="ttag">{staff[e.staff_id].split(" ")[0]}</span> : "-"}</td><td className="muted">{e.comment || "-"}</td>
                <td><details className="rowmenu"><summary aria-label={`Record of ${fmtDate(e.date)}, actions`}>⋮</summary><div>
                  <button onClick={() => setRec(e)}>Edit record</button>
                  <button onClick={() => go(`/session/${e.session_id}`)}>See record on session</button>
                  <button className="del" onClick={() => delRec(e)}>Delete record</button></div></details></td></tr>); })}</tbody></table></div>
            : <div className="muted">No session has recorded this target yet.</div>}
        </section>
        {phase && <Modal title="Phase line" onClose={() => setPhase(null)}>
          <form onSubmit={e => { e.preventDefault(); act(async () => { await run(supabase.from("phase_lines").insert({ target_id: target.id, ...phase })); setPhase(null); await state.reload(); }); }}>
            <Field label="Date"><input type="date" required value={phase.line_date} onChange={e => setPhase({ ...phase, line_date: e.target.value })} /></Field>
            <Field label="Label (e.g. Prompt change, Therapist change)"><input required value={phase.label} onChange={e => setPhase({ ...phase, label: e.target.value })} /></Field>
            <button className="btn primary">Save</button>
          </form></Modal>}
        {rec && <RecordEdit target={target} entry={rec} onClose={() => setRec(null)} onSaved={async () => { setRec(null); await state.reload(); }} />}
      </>)}</Loader>
      {editing && <TargetEditor mode="client" initial={target} clientId={ctx.client.id} curricula={ctx.curricula} prompts={ctx.prompts} siblings={ctx.targets}
        onClose={() => setEditing(false)} onSaved={() => { setEditing(false); ctx.reload(); }} />}
    </div>
  );
}
