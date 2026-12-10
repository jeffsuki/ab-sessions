import { useEffect, useRef, useState } from "react";
import { draftKey, readDraft, writeDraft, removeDraft } from "../lib/localFirst.js";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, StatusPill, Shape, go, useAction } from "../lib/ui.jsx";
import { ProbePassedPrompt } from "./TargetPanel.jsx";
import { ProbeGoal } from "./ClientTargets.jsx";
import { METHODS, metric, goalText, fmtSeconds, fmtDate, MAINT_PROBES, maintenanceLabel, promptFill, promptStyle, probePassed, probeState, PROBE_STATE, MAINT_SKIP_REASONS, maintenanceDueText, maintenanceOutcome } from "../lib/logic.js";
import { endSession } from "../lib/data.js";

// `start` lives in the session screen so a running timer survives switching targets.
function Stopwatch({ label, onStop, disabled, start, setStart }) {
  const [, tick] = useState(0);
  useEffect(() => { if (!start) return; const i = setInterval(() => tick(n => n + 1), 250); return () => clearInterval(i); }, [start]);
  const elapsed = start ? (Date.now() - start) / 1000 : 0;
  return (
    <>
      <div className="clock">{fmtSeconds(elapsed)}</div>
      {start
        ? <button className="btn danger lg" onClick={() => { onStop(Math.max(1, Math.round(elapsed))); setStart(null); }}>Stop and save</button>
        : <button className="btn primary lg" disabled={disabled} onClick={() => setStart(Date.now())}>{label}</button>}
    </>
  );
}

// The running record of taps, newest last, with one undo for the last tap.
function Tape({ items, onUndo, ro, empty }) {
  return (
    <div className="row spread">
      <div className="tape grow">{items.length ? items.slice(-40).map((it, i) => <span key={i} style={{ background: it.color }}>{it.label}</span>) : <span className="small muted" style={{ color: "var(--muted)", background: "none", fontWeight: 400 }}>{empty}</span>}</div>
      {!ro && items.length > 0 && <button className="btn sm" onClick={onUndo}>Undo</button>}
    </div>
  );
}

const GREEN = "#2F855A", AMBER = "#D69E2E", RED = "#D64545";

// One recorder per data collection method. `set` replaces the entry's data.
function Recorder({ target, data, set, ro, timer, setTimer }) {
  const cfg = target.config || {};
  const d = data || {};
  if (d.mode === "maintenance") {
    const pr = d.probes || [], full = pr.length >= MAINT_PROBES;
    return (<>
      <div className="small muted">Maintenance check: {MAINT_PROBES} probes, all must be correct.</div>
      <div className="choices">
        <button className="choice" style={{ "--c": GREEN }} disabled={ro || full} onClick={() => set({ ...d, probes: [...pr, true] })}>Probe correct</button>
        <button className="choice" style={{ "--c": RED }} disabled={ro || full} onClick={() => set({ ...d, probes: [...pr, false] })}>Probe incorrect</button>
      </div>
      <Tape ro={ro} items={pr.map(v => ({ label: v ? "+" : "−", color: v ? GREEN : RED }))} onUndo={() => set({ ...d, probes: pr.slice(0, -1) })} empty="Record three probes." />
    </>);
  }
  switch (target.method) {
    case "prompting": {
      const codes = target.prompt_codes || [];
      const color = Object.fromEntries(codes.map(p => [p.code, promptStyle(p.code, p.color).color === "#E4E4E4" ? "#9AA5B1" : promptStyle(p.code, p.color).color]));
      const seq = d.seq || [];
      const n = code => Number(d.counts?.[code]) || 0;
      const tap = code => set({ ...d, counts: { ...d.counts, [code]: n(code) + 1 }, seq: [...seq, code] });
      const undo = () => { const code = seq.at(-1); set({ ...d, counts: { ...d.counts, [code]: Math.max(0, n(code) - 1) }, seq: seq.slice(0, -1) }); };
      return (<>
        <div className="ladder">{codes.map(p => (
          <button key={p.code} className="rung" style={{ "--c": promptStyle(p.code, p.color).color }} disabled={ro} onClick={() => tap(p.code)} aria-label={`${p.name}, ${n(p.code)}`}>
            <Shape code={p.code} color={p.color} size={18} /><span className="rung-code">{p.code}</span><span className="rung-name">{p.name}</span><span className="rung-n">{n(p.code)}</span>
          </button>))}</div>
        <Tape ro={ro} items={seq.map(c => ({ label: c, color: color[c] || "#8896A8" }))} onUndo={undo} empty="Tap the row for the prompt given on each trial." />
      </>);
    }
    case "trial": {
      const trials = d.trials || [];
      const add = v => set({ ...d, trials: [...trials, v] });
      return (<>
        <div className="choices">
          <button className="choice" style={{ "--c": GREEN }} disabled={ro} onClick={() => add("+")}>Correct</button>
          <button className="choice" style={{ "--c": AMBER }} disabled={ro} onClick={() => add("p")}>With prompt</button>
          <button className="choice" style={{ "--c": RED }} disabled={ro} onClick={() => add("-")}>Incorrect</button>
        </div>
        <Tape ro={ro} items={trials.map(t => ({ label: t === "+" ? "+" : t === "p" ? "P" : "−", color: t === "+" ? GREEN : t === "p" ? AMBER : RED }))} onUndo={() => set({ ...d, trials: trials.slice(0, -1) })} empty="Record the result of each trial in order." />
      </>);
    }
    case "percentage": {
      const seq = d.seq || [];
      const tap = k => set({ ...d, [k]: (Number(d[k]) || 0) + 1, seq: [...seq, k] });
      const undo = () => { const k = seq.at(-1); set({ ...d, [k]: Math.max(0, (Number(d[k]) || 0) - 1), seq: seq.slice(0, -1) }); };
      return (<>
        <div className="ladder">
          <button className="rung" style={{ "--c": GREEN }} disabled={ro} onClick={() => tap("correct")}><span className="rung-name" style={{ color: "inherit", fontWeight: 600 }}>Correct</span><span className="rung-n">{Number(d.correct) || 0}</span></button>
          <button className="rung" style={{ "--c": RED }} disabled={ro} onClick={() => tap("incorrect")}><span className="rung-name" style={{ color: "inherit", fontWeight: 600 }}>Incorrect</span><span className="rung-n">{Number(d.incorrect) || 0}</span></button>
        </div>
        <Tape ro={ro} items={seq.map(k => ({ label: k === "correct" ? "+" : "−", color: k === "correct" ? GREEN : RED }))} onUndo={undo} empty="Count correct and incorrect responses." />
      </>);
    }
    case "frequency": {
      const count = Number(d.count) || 0;
      return (<>
        <button className="pad" disabled={ro} onClick={() => set({ ...d, count: count + 1, touched: true })} aria-label={`Add occurrence, now ${count}`}><b>{count}</b>tap for each occurrence</button>
        <div className="row" style={{ justifyContent: "center" }}>
          {!ro && count > 0 && <button className="btn sm" onClick={() => set({ ...d, count: count - 1 })}>Undo</button>}
          {!ro && !count && <label className="switch"><input type="checkbox" checked={!!d.touched} onChange={e => set({ ...d, touched: e.target.checked })} />Observed, no occurrence</label>}
        </div>
      </>);
    }
    case "duration":
    case "latency": {
      const key = target.method === "duration" ? "episodes" : "latencies";
      const list = d[key] || [];
      return (<>
        <Stopwatch disabled={ro} start={timer} setStart={setTimer} label={target.method === "duration" ? "Start timing" : "Instruction given"} onStop={sec => set({ ...d, [key]: [...list, sec] })} />
        <Tape ro={ro} items={list.map(sec => ({ label: fmtSeconds(sec), color: "#1E75BC" }))} onUndo={() => set({ ...d, [key]: list.slice(0, -1) })}
          empty={target.method === "duration" ? "Each episode is recorded here." : "Stop when the child starts to respond."} />
      </>);
    }
    case "interval": {
      const n = Number(cfg.interval_count) || 10;
      const iv = Array.from({ length: n }, (_, i) => d.intervals?.[i] ?? null);
      const cycle = i => set({ ...d, intervals: iv.map((v, j) => (j !== i ? v : v === null ? true : v === true ? false : null)) });
      return (<>
        <div className="small muted">Each box is one interval of {cfg.interval_seconds} seconds. Tap once if the behavior occurs, twice if it does not.</div>
        <div className="cells">{iv.map((v, i) => <button key={i} disabled={ro} className={v === null ? "" : v ? "y" : "n"} onClick={() => cycle(i)} aria-label={`Interval ${i + 1}: ${v === null ? "empty" : v ? "occurs" : "does not occur"}`}>{v === null ? i + 1 : v ? "Yes" : "No"}</button>)}</div>
      </>);
    }
    case "probe":
      return <div className="choices">
        <button className={"choice" + (d.result === "yes" ? "" : " off")} style={{ "--c": GREEN }} disabled={ro} onClick={() => set({ ...d, result: d.result === "yes" ? null : "yes" })}>Yes, correct</button>
        <button className={"choice" + (d.result === "no" ? "" : " off")} style={{ "--c": RED }} disabled={ro} onClick={() => set({ ...d, result: d.result === "no" ? null : "no" })}>No</button></div>;
    default: return null;
  }
}

// Board cards record with square tiles: tap adds one, the bar under a tile takes one back.
// Returns null for methods that need the full recorder (timers and interval grids).
function tilesFor(target, d = {}) {
  const n = v => Number(v) || 0;
  if (d.mode === "maintenance") {
    const pr = d.probes || [];
    return [[true, "Probe correct", GREEN, "Correct"], [false, "Probe incorrect", RED, "Incorrect"]].map(([k, name, color, label]) => ({
      key: String(k), label, name, color, count: pr.filter(x => x === k).length,
      inc: () => (pr.length >= MAINT_PROBES ? d : { ...d, probes: [...pr, k] }),
      dec: () => { const i = pr.lastIndexOf(k); return { ...d, probes: i < 0 ? pr : pr.filter((_, j) => j !== i) }; },
    }));
  }
  switch (target.method) {
    case "prompting": {
      const seq = d.seq || [];
      return (target.prompt_codes || []).map(p => ({
        key: p.code, label: p.code, name: p.name, color: promptStyle(p.code, p.color).color, code: p.code, count: n(d.counts?.[p.code]),
        inc: () => ({ ...d, counts: { ...d.counts, [p.code]: n(d.counts?.[p.code]) + 1 }, seq: [...seq, p.code] }),
        dec: () => { const i = seq.lastIndexOf(p.code); return { ...d, counts: { ...d.counts, [p.code]: Math.max(0, n(d.counts?.[p.code]) - 1) }, seq: i < 0 ? seq : seq.filter((_, j) => j !== i) }; },
      }));
    }
    case "trial": {
      const t = d.trials || [];
      return [["+", "Correct", GREEN], ["p", "With prompt", AMBER], ["-", "Incorrect", RED]].map(([k, name, color]) => ({
        key: k, label: k === "p" ? "Prompt" : k === "+" ? "Correct" : "Incorrect", name, color, count: t.filter(x => x === k).length,
        inc: () => ({ ...d, trials: [...t, k] }),
        dec: () => { const i = t.lastIndexOf(k); return { ...d, trials: i < 0 ? t : t.filter((_, j) => j !== i) }; },
      }));
    }
    case "percentage": {
      const seq = d.seq || [];
      return [["correct", "Correct", GREEN, "Correct"], ["incorrect", "Incorrect", RED, "Incorrect"]].map(([k, name, color, label]) => ({
        key: k, label, name, color, count: n(d[k]),
        inc: () => ({ ...d, [k]: n(d[k]) + 1, seq: [...seq, k] }),
        dec: () => { const i = seq.lastIndexOf(k); return { ...d, [k]: Math.max(0, n(d[k]) - 1), seq: i < 0 ? seq : seq.filter((_, j) => j !== i) }; },
      }));
    }
    case "frequency":
      return [{ key: "count", label: "×", name: "Occurrence", color: "#1E75BC", count: n(d.count), zero: !!d.touched,
        inc: () => ({ ...d, count: n(d.count) + 1, touched: true }), dec: () => ({ ...d, count: Math.max(0, n(d.count) - 1) }) }];
    case "probe":
      return [["yes", "Yes, correct", GREEN, "Yes"], ["no", "No", RED, "No"]].map(([k, name, color, label]) => ({
        key: k, label, name, color, count: d.result === k ? 1 : 0, mark: true,
        inc: () => ({ ...d, result: d.result === k ? null : k }), dec: () => ({ ...d, result: null }) }));
    default: return null;
  }
}

function Elapsed({ since, until }) {
  const [, tick] = useState(0);
  useEffect(() => { if (until) return; const i = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(i); }, [until]);
  const sec = Math.max(0, Math.floor(((until ? new Date(until) : new Date()) - new Date(since)) / 1000));
  const pad = x => String(x).padStart(2, "0");
  return <span className="mono">{pad(Math.floor(sec / 3600))}:{pad(Math.floor(sec / 60) % 60)}:{pad(sec % 60)}</span>;
}

const IcoInfo = () => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="2" /><path d="M6 8h8M6 11h8" /></svg>;
const IcoNote = () => <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 4h12v9H9l-3 3v-3H4z" /><path d="M7 8h6" /></svg>;

export default function SessionBoard({ sessionId, me }) {
  const state = useLoad(async () => {
    const session = await run(supabase.from("sessions").select("*").eq("id", sessionId).single());
    const [client, targets, entries, codes, curricula, probes, recs] = await Promise.all([
      run(supabase.from("clients").select("*").eq("id", session.client_id).single()),
      run(supabase.from("targets").select("*").eq("client_id", session.client_id)),
      run(supabase.from("session_entries").select("*").eq("session_id", sessionId)),
      run(supabase.from("behavior_codes").select("*").order("code")),
      run(supabase.from("curricula").select("*")),
      run(supabase.from("probes").select("*").eq("client_id", session.client_id)),
      run(supabase.from("recommendations").select("target_id,kind").eq("client_id", session.client_id).eq("status", "new")),
    ]);
    return { session, client, targets, entries, codes, curricula, probes, failed: new Set(recs.filter(r => r.kind === "maintenance_failed").map(r => r.target_id)), passed: new Set(probes.filter(p => p.target_id && probePassed(p)).map(p => p.target_id)) };
  }, [sessionId]);
  const [entries, setEntries] = useState(null);
  const [note, setNote] = useState("");
  const [saveState, setSaveState] = useState("saved");
  const [modal, setModal] = useState(null);
  const [skipped, setSkipped] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem(`ab:probe-skip:${sessionId}`) || "[]")); } catch { return new Set(); } });
  const [active, setActive] = useState(0);
  // "board" shows every target at once; "focus" shows one at a time. Remembered per device.
  const [view, setViewState] = useState(() => { try { return localStorage.getItem("ab:session-view") || "board"; } catch { return "board"; } });
  const setView = v => { try { localStorage.setItem("ab:session-view", v); } catch { /* ignore */ } setViewState(v); };
  const [timers, setTimers] = useState({});
  const [tab, setTab] = useState("targets");
  const [openNote, setOpenNote] = useState(null);   // entry id whose comment box is open on the board
  const [pages, setPages] = useState({});           // group id -> index of the item shown
  const [log, setLog] = useState([]);
  const dirty = useRef(new Set());
  const latest = useRef([]);
  const { busy, error, act } = useAction();

  // Unsent taps and comments are mirrored on the device, so closing the tab or
  // losing signal mid-session does not lose them.
  const localKey = draftKey("session", sessionId);
  const local = useRef({ entries: {}, note: null, log: [] });
  const saveLocal = () => writeDraft(localKey, local.current);
  useEffect(() => {
    if (!state.data) return;
    const kept = state.data.session.status === "completed" ? null : readDraft(localKey);
    local.current = { entries: kept?.entries || {}, note: kept?.note ?? null, log: kept?.log || [] };
    setLog(local.current.log);
    const unsent = Object.keys(local.current.entries);
    setEntries(state.data.entries.map(e => (local.current.entries[e.id] ? { ...e, ...local.current.entries[e.id] } : e)));
    setNote(local.current.note ?? state.data.session.note ?? "");
    if (unsent.length) { unsent.forEach(id => dirty.current.add(id)); setSaveState("dirty"); }
  }, [state.data]); // eslint-disable-line react-hooks/exhaustive-deps
  latest.current = entries || [];

  const flush = async () => {
    for (const id of [...dirty.current]) {
      const e = latest.current.find(x => x.id === id);
      if (e) {
        const sent = JSON.stringify([e.data, e.comment, e.recorded]);
        await run(supabase.from("session_entries").update({ data: e.data, comment: e.comment || null, recorded: e.recorded, updated_at: new Date().toISOString() }).eq("id", id));
        const now = latest.current.find(x => x.id === id);
        if (now && JSON.stringify([now.data, now.comment, now.recorded]) !== sent) continue; // changed while sending: keep it queued
      }
      dirty.current.delete(id); delete local.current.entries[id]; saveLocal();
    }
  };
  // Autosave shortly after each change so a dropped connection loses very little.
  useEffect(() => {
    if (saveState !== "dirty") return;
    const t = setTimeout(() => { setSaveState("saving"); flush().then(() => setSaveState(dirty.current.size ? "dirty" : "saved"), () => setSaveState("error")); }, 700);
    return () => clearTimeout(t);
  }, [saveState, entries]); // eslint-disable-line react-hooks/exhaustive-deps

  // A failed save retries on its own, and at once when the signal returns.
  useEffect(() => {
    if (saveState !== "error") return;
    const again = () => setSaveState("dirty");
    const t = setTimeout(again, 5000);
    window.addEventListener("online", again);
    return () => { clearTimeout(t); window.removeEventListener("online", again); };
  }, [saveState]);

  const patch = (id, p) => {
    const cur = latest.current.find(e => e.id === id);
    if (cur) { const n = { ...cur, ...p }; local.current.entries[id] = { data: n.data, comment: n.comment, recorded: n.recorded }; saveLocal(); }
    dirty.current.add(id); setEntries(es => es.map(e => (e.id === id ? { ...e, ...p } : e))); setSaveState("dirty");
  };
  const changeNote = text => { local.current.note = text; saveLocal(); setNote(text); };
  // What was tapped and when, kept on this device for the length of the session.
  const logAct = text => { local.current.log = [...local.current.log, { at: new Date().toISOString(), text }].slice(-300); saveLocal(); setLog(local.current.log); };

  return (
    <Loader state={state}>{({ session, client, targets, codes, curricula, passed, probes, failed }) => {
      if (!entries) return null;
      const ro = session.status === "completed";
      const byId = Object.fromEntries(targets.map(t => [t.id, t]));
      const cur = Object.fromEntries(curricula.map(c => [c.id, c]));
      // Maintenance checks come first: they are done cold, before any teaching.
      const isMaint = en => en.data?.mode === "maintenance";
      const shown = entries.filter(e => byId[e.target_id]).sort((a, b) => Number(isMaint(b)) - Number(isMaint(a)));
      const nMaint = shown.filter(isMaint).length;
      // A due check that was not done needs a reason before the session can end; it stays due for the next session.
      const missed = shown.filter(en => isMaint(en) && !(en.recorded && metric(byId[en.target_id], en.data).hasData));
      const maintNote = (tt, en) => isMaint(en) ? <div className="mnote"><b>{maintenanceDueText(tt.maintenance, session.session_date)}</b>, {maintenanceLabel(tt.maintenance).toLowerCase()}
        {failed.has(tt.id) && <div className="mfail">Failed the last check. Waiting for the supervisor to decide on re-opening.</div>}</div> : null;
      const idx = Math.min(active, Math.max(0, shown.length - 1));
      const e = shown[idx], t = e && byId[e.target_id], m = e && metric(t, e.data);
      const finish = () => act(async () => {
        if (Object.values(timers).some(Boolean)) throw new Error("A timer is still running. Stop it first so the duration is saved.");
        if (missed.some(en => !en.data?.skip_reason)) throw new Error("Choose a reason for each maintenance check that was not done.");
        await flush();
        await endSession({ ...session, note }, latest.current, byId);
        removeDraft(localKey);
        go(`/clients/${client.id}/overview`);
      });
      // Red reminder on a target whose probe was all correct but that is still being run.
      const alertFor = tt => !ro && passed.has(tt.id) && tt.status !== "mastered" ? <button className="palert" title="The probe was successful. Tap to change the status to mastered." onClick={() => setModal({ probe: tt })}>Probe passed</button> : null;
      // Probe status of each target. A target in acquisition that was never probed asks once, before it can be recorded,
      // whether to probe first; the probe can also be run from its tag at any time during the session.
      const probeFor = tt => probes.find(p => p.target_id === tt.id);
      const pState = tt => probeState(tt, probeFor(tt), tt.group_id ? probes.find(p => p.target_id === tt.group_id) : null);
      const skipProbe = tt => setSkipped(prev => { const next = new Set(prev).add(tt.id); try { localStorage.setItem(`ab:probe-skip:${sessionId}`, JSON.stringify([...next])); } catch { /* fine */ } return next; });
      const probeTag = (tt, en) => { if (en.data?.mode === "maintenance") return null; const k = pState(tt), st = PROBE_STATE[k];
        return k === "pending" && !ro ? <button className="ptag" style={{ color: st.color, background: st.bg }} onClick={() => setModal({ probeRun: tt, entry: en.id })}>{st.label}, probe now</button>
          : <span className="ptag" style={{ color: st.color, background: st.bg }}>{st.label}</span>; };
      const gate = (tt, en) => !ro && en.recorded && en.data?.mode !== "maintenance" && tt.status === "in_acquisition" && pState(tt) === "pending" && !skipped.has(tt.id) && !metric(tt, en.data).hasData
        ? <div className="pgate" role="group" aria-label={`Probe ${tt.title} first?`}><b>Not probed yet</b>
            <div className="small">Probe first to check whether this is already known?</div>
            <div className="row"><button className="btn sm primary" onClick={() => setModal({ probeRun: tt, entry: en.id })}>Probe first</button><button className="btn sm" onClick={() => skipProbe(tt)}>Record without probe</button></div></div> : null;
      const unprobed = entries.filter(en => byId[en.target_id] && gate(byId[en.target_id], en)).map(en => byId[en.target_id]);
      const offBoard = targets.filter(x => x.kind !== "group" && x.status !== "discontinued" && !entries.some(en => en.target_id === x.id));
      const addTarget = x => act(async () => {
        const row = await run(supabase.from("session_entries").insert({ session_id: session.id, target_id: x.id, data: x.status === "mastered" ? { mode: "maintenance", probes: [] } : {} }).select().single());
        setEntries(es => [...es, row]); setActive(shown.length); setModal(null);
      });
      // What gets recorded for one target: result line, recorder, behaviors, comment.
      const body = (en, tt, mm) => en.recorded ? <>
        <div className="focus-result" style={{ color: !mm.hasData ? "var(--muted)" : mm.success ? "var(--ok)" : "#B7600A" }}>
          {mm.hasData ? `${mm.display}, ${mm.success ? "criteria met" : "not met"}` : "No data yet"}
        </div>
        <Recorder target={tt} data={en.data} ro={ro} set={data => patch(en.id, { data })} timer={timers[en.id] || null} setTimer={v => setTimers(ts => ({ ...ts, [en.id]: v }))} />
        {tt.track_behaviors && codes.length > 0 && <div>
          <div className="small muted" style={{ marginBottom: 4 }}>Problem behavior during this target</div>
          <div className="row">{codes.map(c => { const v = Number(en.data?.behaviors?.[c.code]) || 0; return (
            <span key={c.code} className="row" style={{ gap: 4 }}>
              <button className="btn sm" title={c.name} disabled={ro} onClick={() => patch(en.id, { data: { ...en.data, behaviors: { ...en.data?.behaviors, [c.code]: v + 1 } } })}>{c.code} {v}</button>
              {!ro && v > 0 && <a onClick={() => patch(en.id, { data: { ...en.data, behaviors: { ...en.data?.behaviors, [c.code]: v - 1 } } })}>kurangi</a>}
            </span>); })}</div></div>}
        <input className="input" style={{ margin: 0 }} placeholder="Comment for this target" value={en.comment || ""} disabled={ro} onChange={ev => patch(en.id, { comment: ev.target.value })} />
      </> : <div className="small muted">Skipped this session, not recorded.</div>;
      // Board: one card per target. A grouped target is one card that pages through its items.
      const blocks = [];
      shown.forEach(en => { const g = byId[en.target_id].group_id;
        if (g && byId[g]) { const hit = blocks.find(b => b.group === g); hit ? hit.entries.push(en) : blocks.push({ group: g, entries: [en] }); }
        else blocks.push({ entries: [en] }); });
      const boardCard = b => {
        const group = b.group ? byId[b.group] : null;
        const page = group ? Math.min(pages[b.group] || 0, b.entries.length - 1) : 0;
        const en = b.entries[page], tt = byId[en.target_id], mm = metric(tt, en.data);
        const tiles = tilesFor(tt, en.data);
        const name = group ? `${group.title}: ${tt.title}` : tt.title;
        const tap = (tile, dir) => { patch(en.id, { data: dir > 0 ? tile.inc() : tile.dec() }); logAct(`${name}: ${tile.name} ${dir > 0 ? "+1" : "−1"}`); };
        const go2 = i => setPages(ps => ({ ...ps, [b.group]: (i + b.entries.length) % b.entries.length }));
        return (
          <section key={b.group || en.id} className={"bcard" + (en.recorded ? "" : " off") + (isMaint(en) ? " mt" : "")} style={{ "--c": cur[(group || tt).curriculum_id]?.color || "#C3CCD8" }}>
            <div className="bcard-bar">
              <button className="ic" aria-label={`Detail ${name}`} onClick={() => setModal({ detail: tt, group })}><IcoInfo /></button>
              <button className={"ic" + (en.comment ? " dot" : "")} aria-label={`Comment ${name}`} onClick={() => setOpenNote(openNote === en.id ? null : en.id)}><IcoNote /></button>
              <label className="tgl" title="Turn off to skip this target in this session"><input type="checkbox" aria-label={`Record ${name}`} checked={en.recorded} disabled={ro} onChange={() => patch(en.id, { recorded: !en.recorded })} /><span /></label>
            </div>
            <div className="bcard-body">
              <div className="small muted">{cur[(group || tt).curriculum_id]?.name || "No curriculum"}{tt.status === "mastered" && ", maintenance"}</div>
              <b className="bcard-t">{group ? group.title : tt.title}</b>
              {alertFor(tt)}{probeTag(tt, en)}{maintNote(tt, en)}
              {group && <div className="bcard-item"><button className="ic" aria-label="Previous item" onClick={() => go2(page - 1)}>‹</button><span>{tt.title}</span><button className="ic" aria-label="Next item" onClick={() => go2(page + 1)}>›</button></div>}
              {openNote === en.id && <textarea className="input" style={{ margin: 0, minHeight: 60 }} autoFocus placeholder="Comment for this target" value={en.comment || ""} disabled={ro} onChange={ev => patch(en.id, { comment: ev.target.value })} />}
              {!en.recorded ? <div className="small muted bcard-skip">Skipped this session</div>
                : gate(tt, en) ? gate(tt, en)
                : tiles ? <div className="tiles">{tiles.map(tile => (
                    <div key={tile.key} className="tile-w">
                      <button className={"tile" + (tile.count || tile.zero ? " on" : "") + (tile.code ? " pr" : "")} style={tile.code ? { "--k": tile.color, "--kb": promptFill(tile.code).bg, "--ki": promptFill(tile.code).ink } : { "--k": tile.color }} disabled={ro} onClick={() => tap(tile, 1)} aria-label={`${tile.name}, ${tile.count}`}>
                        <small>{tile.code && <Shape code={tile.code} size={9} />}{tile.label}</small><span>{tile.mark ? (tile.count ? "✓" : "+") : tile.count || "+"}</span></button>
                      <button className="tile-dec" disabled={ro || !tile.count} onClick={() => tap(tile, -1)} aria-label={`Decrease ${tile.name}`}>−</button>
                    </div>))}</div>
                : <div className="bcard-rec"><Recorder target={tt} data={en.data} ro={ro} set={data => patch(en.id, { data })} timer={timers[en.id] || null} setTimer={v => setTimers(ts => ({ ...ts, [en.id]: v }))} /></div>}
              {group && <div className="pager">{b.entries.map((x, i) => { const xm = metric(byId[x.target_id], x.data); return (
                <button key={x.id} className={(i === page ? "on" : "") + (x.recorded && xm.hasData ? (xm.success ? " hit" : " has") : "")} aria-label={`Item ${i + 1}: ${byId[x.target_id].title}`} onClick={() => go2(i)} />); })}</div>}
            </div>
            <div className="bcard-foot">
              <span>{en.data?.mode === "maintenance" ? <>Maintenance: <b>{MAINT_PROBES} probes correct, schedule {maintenanceLabel(tt.maintenance)}</b></> : <>Goal: <b>{goalText(tt)}</b></>}</span>
              <span className="bcard-res" style={{ color: !mm.hasData ? "var(--muted)" : mm.success ? "var(--ok)" : "#B7600A" }}>{en.recorded && mm.hasData ? mm.display : ""}</span>
            </div>
          </section>);
      };
      const saveText = ro ? "Session finished, view only" : saveState === "saved" ? "Saved" : saveState === "error" ? "Saved on this device, waiting for signal" : "Saving";
      return (
        <div className="sess">
          <div className="sess-top">
            <button className="btn sm" onClick={() => go(`/clients/${client.id}/sessions`)}>Leave session</button>
            <div className="grow"><b>{client.full_name}</b><div className="sub">{ro ? "Done" : "Recording"} <Elapsed since={session.started_at} until={session.ended_at} />, {fmtDate(session.session_date)}, {saveText}</div></div>
            <div className="viewsw" role="group" aria-label="Session view">
              <button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Board</button>
              <button className={view === "focus" ? "on" : ""} onClick={() => setView("focus")}>Focus</button>
            </div>
            <button className="btn sm" onClick={() => setModal("activity")}>Activity</button>
            {!ro && <>
              <button className="btn sm" onClick={() => setModal("add")}>Add target</button>
              <button className="btn sm" onClick={() => setModal({ antecedent: "", behavior: "", consequence: "", reason: "" })}>Record ABC</button>
              <button className="btn gold" onClick={() => setModal("end")}>End session</button>
            </>}
          </div>
          {error && <div className="err" style={{ margin: 12 }}>{error}</div>}
          {unprobed.length > 0 && <div className="info pnote" role="status"><span><b>{unprobed.length} target{unprobed.length === 1 ? " has" : "s have"} not been probed.</b> Each one asks before you record it; you can probe it right here in the session.</span>
            <button className="btn sm" onClick={() => unprobed.forEach(skipProbe)}>Record all without probe</button></div>}
          {saveState === "error" && <div className="info" style={{ margin: 12 }}>Signal lost. Session data is safe on this device and is sent automatically when the signal is back. <a onClick={() => setSaveState("dirty")}>Send now</a></div>}
          {view === "board" && <>
            <div className="sess-tabs" role="tablist">
              <button role="tab" aria-selected={tab === "targets"} className={tab === "targets" ? "on" : ""} onClick={() => setTab("targets")}>Target</button>
              <button role="tab" aria-selected={tab === "comments"} className={tab === "comments" ? "on" : ""} onClick={() => setTab("comments")}>Comments</button>
            </div>
            {tab === "targets" && <div className="board">
              {nMaint > 0 && <div className="board-h mt">Maintenance checks ({nMaint}) <span>Do these first, before teaching. No prompts, 3 probes.</span></div>}
              {blocks.filter(b => isMaint(b.entries[0])).map(boardCard)}
              {nMaint > 0 && blocks.some(b => !isMaint(b.entries[0])) && <div className="board-h">Teaching targets</div>}
              {blocks.filter(b => !isMaint(b.entries[0])).map(boardCard)}
              {!shown.length && <div className="card muted">No targets in this session yet. Choose Add target.</div>}
            </div>}
            {tab === "comments" && <div className="board-notes">
              <Field label="Session notes"><textarea className="long" style={{ minHeight: 120 }} value={note} disabled={ro} onChange={ev => changeNote(ev.target.value)} placeholder="The child's condition, things the next therapist should know" /></Field>
              {shown.map(en => { const tt = byId[en.target_id]; return (
                <Field key={en.id} label={tt.group_id && byId[tt.group_id] ? `${byId[tt.group_id].title}: ${tt.title}` : tt.title}>
                  <input value={en.comment || ""} disabled={ro} placeholder="Comment for this target" onChange={ev => patch(en.id, { comment: ev.target.value })} /></Field>); })}
            </div>}
          </>}
          {view === "focus" && <div className="sess-body">
            <nav className="rail" aria-label="Targets in this session">{shown.map((en, i) => {
              const tt = byId[en.target_id], mm = metric(tt, en.data);
              return (
                <button key={en.id} className={"rail-item" + (i === idx ? " on" : "") + (en.recorded ? "" : " skip") + (isMaint(en) ? " mt" : "")} onClick={() => setActive(i)}>
                  <span className={"mark" + (en.recorded && mm.hasData ? (mm.success ? " hit" : " has") : "")} />
                  <span><b>{tt.group_id && byId[tt.group_id] ? `${byId[tt.group_id].title}: ${tt.title}` : tt.title}</b><span className="res">{isMaint(en) ? "Maintenance. " : ""}{timers[en.id] ? "Timer running" : !en.recorded ? "Skipped" : mm.hasData ? mm.display : "No data yet"}</span></span>
                </button>);
            })}</nav>
            {e ? (
              <section className="focus" key={e.id}>
                <div>
                  <div className="row small muted" style={{ gap: 6 }}><span className="cdot" style={{ background: cur[t.curriculum_id]?.color || "#C3CCD8" }} />{cur[t.curriculum_id]?.name || "No curriculum"}, {METHODS[t.method]}{t.status === "mastered" && ", maintenance"}</div>
                  <h1>{t.title}</h1>
                  <div className="small muted">Criteria: {goalText(t)}</div>
                  {alertFor(t)}{probeTag(t, e)}{maintNote(t, e)}
                </div>
                {gate(t, e) || body(e, t, m)}
                <div className="focus-nav">
                  <button className="btn" disabled={idx === 0} onClick={() => setActive(idx - 1)}>Previous</button>
                  {!ro && <button className="btn" onClick={() => patch(e.id, { recorded: !e.recorded })}>{e.recorded ? "Skip this target" : "Record this target"}</button>}
                  <button className="btn primary" disabled={idx >= shown.length - 1} onClick={() => setActive(idx + 1)}>Next</button>
                </div>
              </section>
            ) : <section className="focus"><div className="card muted">No targets in this session yet. Choose Add target.</div></section>}
          </div>}
          {modal === "add" && <Modal title="Add target to session" onClose={() => setModal(null)}>
            {offBoard.length ? <div className="list">{offBoard.map(x => (
              <div key={x.id} className="item click" onClick={() => addTarget(x)}><div className="grow"><b>{x.group_id && byId[x.group_id] ? `${byId[x.group_id].title}: ${x.title}` : x.title}</b><div className="small muted">{METHODS[x.method]}</div></div><StatusPill status={x.status} /></div>))}</div>
              : <div className="muted">All of this client's targets are already in the session.</div>}
          </Modal>}
          {modal === "end" && <Modal title="Review before ending" onClose={() => setModal(null)}>
            {error && <div className="err">{error}</div>}
            <table className="t" style={{ marginBottom: 12 }}><tbody>{shown.map(en => { const tt = byId[en.target_id], mm = metric(tt, en.data); const saved = en.recorded && mm.hasData; return (
              <tr key={en.id}><td><b>{tt.group_id && byId[tt.group_id] ? `${byId[tt.group_id].title}: ${tt.title}` : tt.title}</b></td><td>{saved ? mm.display : <span className="muted">{en.recorded ? "No data, not saved" : "Skipped"}</span>}</td>
                <td>{isMaint(en) ? (saved ? <span style={{ color: mm.success ? "var(--ok)" : "#C53030", fontWeight: 600 }}>{maintenanceOutcome(tt.maintenance, mm.success, session.session_date)}</span>
                    : <select className="cellin" aria-label={`Why was ${tt.title} not checked`} value={en.data?.skip_reason || ""} onChange={ev => patch(en.id, { data: { ...en.data, skip_reason: ev.target.value } })}>
                        <option value="">Maintenance not done. Why?</option>{MAINT_SKIP_REASONS.map(r => <option key={r}>{r}</option>)}</select>)
                  : saved && (mm.success ? <span style={{ color: "var(--ok)", fontWeight: 600 }}>Met</span> : "Not yet")}</td></tr>); })}</tbody></table>
            {missed.length > 0 && <p className="small muted" style={{ marginTop: -4 }}>A maintenance check that is not done stays due for the next session.</p>}
            <Field label="Session notes"><textarea value={note} onChange={ev => changeNote(ev.target.value)} placeholder="The child's condition, things the next therapist should know" /></Field>
            <button className="btn green lg" disabled={busy} onClick={finish}>{busy ? "Saving" : "Save and end session"}</button>
          </Modal>}
          {modal === "activity" && <Modal title="Activity in this session" onClose={() => setModal(null)}>
            {log.length ? <table className="t"><tbody>{[...log].reverse().map((l, i) => (
              <tr key={i}><td className="muted" style={{ whiteSpace: "nowrap" }}>{new Date(l.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</td><td>{l.text}</td></tr>))}</tbody></table>
              : <div className="muted">No taps recorded on this device yet.</div>}
          </Modal>}
          {modal?.probeRun && <ProbeGoal single target={modal.probeRun} probe={probeFor(modal.probeRun)} ctx={{ client, me }} onClose={() => setModal(null)}
            onDone={async result => { if (result === "out") patch(modal.entry, { recorded: false }); else skipProbe(modal.probeRun); setModal(null); await flush(); await state.reload(); }} />}
          {modal?.probe && <ProbePassedPrompt target={modal.probe} onClose={() => setModal(null)} onDone={async () => { setModal(null); await flush(); await state.reload(); }} />}
          {modal?.detail && <Modal title={modal.group ? `${modal.group.title}: ${modal.detail.title}` : modal.detail.title} onClose={() => setModal(null)}>
            <div className="small muted">{cur[modal.detail.curriculum_id]?.name || "No curriculum"}, {METHODS[modal.detail.method]}</div>
            <p><b>Goal:</b> {goalText(modal.detail)}</p>
            {modal.detail.clinical_description && <p><span className="small muted">Clinical description</span><br />{modal.detail.clinical_description}</p>}
            {modal.detail.simplified_description && <p><span className="small muted">Simplified description</span><br />{modal.detail.simplified_description}</p>}
            {modal.detail.method === "prompting" && <div className="row">{(modal.detail.prompt_codes || []).map(pc => <span key={pc.code} className="pill" style={{ background: promptFill(pc.code, pc.color).bg, color: promptFill(pc.code, pc.color).ink }}>{pc.code} {pc.name}</span>)}</div>}
          </Modal>}
          {modal && typeof modal === "object" && !modal.detail && !modal.probe && !modal.probeRun && <Modal title="Record ABC data" onClose={() => setModal(null)}>
            <form onSubmit={ev => { ev.preventDefault(); act(async () => { await run(supabase.from("abc_records").insert({ ...modal, client_id: client.id, session_id: session.id, staff_id: me.id })); setModal(null); }); }}>
              <Field label="Antecedent (what happened before)"><textarea required value={modal.antecedent} onChange={ev => setModal({ ...modal, antecedent: ev.target.value })} /></Field>
              <Field label="Behavior"><textarea required value={modal.behavior} onChange={ev => setModal({ ...modal, behavior: ev.target.value })} /></Field>
              <Field label="Consequence"><textarea value={modal.consequence} onChange={ev => setModal({ ...modal, consequence: ev.target.value })} /></Field>
              <Field label="Possible function of the behavior"><input value={modal.reason} onChange={ev => setModal({ ...modal, reason: ev.target.value })} /></Field>
              <button className="btn primary" disabled={busy}>Save</button>
            </form></Modal>}
        </div>
      );
    }}</Loader>
  );
}
