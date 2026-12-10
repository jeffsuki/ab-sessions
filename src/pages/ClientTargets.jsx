import { useEffect, useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, StatusPill, Pill, go, useAction } from "../lib/ui.jsx";
import { METHODS, STATUSES, STATUS_ORDER, goalText, metric, statusPatch, todayStr, fmtDate, isItem, maintenanceLabel, monthName,
  probeItemPass, probeItemDone, probeStatus, probePassed, statusPatchFor, isProbeOut, probeState, PROBE_STATE, PROMPT_HIERARCHIES } from "../lib/logic.js";
import { syncPriorityTargets } from "../lib/data.js";
import TargetPanel, { ProbePassedPrompt } from "./TargetPanel.jsx";
import TargetEditor from "./TargetEditor.jsx";

export function FromDatabank({ ctx, onClose, onDone, onPick, title = "Add targets from databank", action = "Add" }) {
  const state = useLoad(() => run(supabase.from("databank_targets").select("*").order("title")), [], "databank");
  const [picked, setPicked] = useState(new Set());
  const [q, setQ] = useState("");
  const [cur, setCur] = useState(null);
  const [startNow, setStartNow] = useState(true);
  const { busy, error, act } = useAction();
  const setMany = (ids, on) => setPicked(p => { const n = new Set(p); ids.forEach(id => (on ? n.add(id) : n.delete(id))); return n; });
  const add = rows => act(async () => {
    if (onPick) return onPick(rows.filter(r => picked.has(r.id)));
    await run(supabase.from("targets").insert(rows.filter(r => picked.has(r.id)).map(r => ({
      client_id: ctx.client.id, title: r.title, curriculum_id: r.curriculum_id, method: r.method, config: r.config, prompt_codes: r.prompt_codes,
      clinical_description: r.clinical_description, simplified_description: r.simplified_description,
      ...(startNow ? { status: "in_acquisition", introduced_at: todayStr() } : { status: "pending" }) }))));
    onDone();
  });
  return (
    <Modal wide title={title} onClose={onClose}>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{rows => {
        if (!rows.length) return <div className="muted">The databank is empty. Fill it from Library, Databank.</div>;
        const have = new Set(ctx.targets.map(t => `${t.curriculum_id}|${t.title}`));
        const cats = ctx.curricula.map(c => ({ ...c, n: rows.filter(r => r.curriculum_id === c.id).length })).filter(c => c.n);
        const loose = rows.filter(r => !r.curriculum_id).length;
        if (loose) cats.push({ id: "", name: "No curriculum", color: "#C3CCD8", n: loose });
        const active = cur === null ? cats[0].id : cur;
        const text = q.trim().toLowerCase();
        const shown = text ? rows.filter(r => `${r.title} ${r.simplified_description || ""}`.toLowerCase().includes(text)) : rows.filter(r => (r.curriculum_id || "") === active);
        const name = Object.fromEntries(cats.map(c => [c.id, c.name]));
        const groups = {};
        shown.forEach(r => { const k = (text ? `${name[r.curriculum_id || ""] || "Other"}, ` : "") + (r.subcategory || "Other"); (groups[k] ||= []).push(r); });
        return (<>
          <input className="input" style={{ marginBottom: 12 }} placeholder="Search all curricula" value={q} onChange={e => setQ(e.target.value)} />
          <div className="bank">
            <nav className="bank-cats" aria-label="Curriculum">{cats.map(c => (
              <button key={c.id} className={!text && active === c.id ? "on" : ""} onClick={() => { setCur(c.id); setQ(""); }}>
                <span className="cdot" style={{ background: c.color }} /><span className="grow">{c.name}</span><span className="small muted">{c.n}</span></button>))}</nav>
            <div className="bank-list">
              {Object.entries(groups).map(([g, items]) => {
                const ids = items.map(r => r.id), all = ids.every(id => picked.has(id));
                return (<div key={g}>
                  <div className="bank-h"><span>{g}</span><a onClick={() => setMany(ids, !all)}>{all ? "Clear all" : "Select all"}</a></div>
                  {items.map(r => (
                    <label key={r.id} className="pick">
                      <input type="checkbox" checked={picked.has(r.id)} onChange={() => setMany([r.id], !picked.has(r.id))} />
                      <span><b>{r.title}</b><span className="small muted"> {METHODS[r.method]}</span>{have.has(`${r.curriculum_id}|${r.title}`) && <span className="small" style={{ color: "var(--ok)" }}> already on this client</span>}
                        {r.simplified_description && <span className="small muted" style={{ display: "block" }}>{r.simplified_description}</span>}</span></label>))}
                </div>);
              })}
              {!shown.length && <div className="muted">No matching targets.</div>}
            </div>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn primary" disabled={busy || !picked.size} onClick={() => add(rows)}>{action} {picked.size || ""} target</button>
            {!onPick && <><label className="switch"><input type="checkbox" checked={startNow} onChange={e => setStartNow(e.target.checked)} />Teach right away (In acquisition)</label>
            <span className="small muted">{startNow ? "Targets go straight into the next session." : "Targets wait with the status Pending."}</span></>}
          </div>
        </>);
      }}</Loader>
    </Modal>
  );
}

// Probe one program before teaching it. All correct on all three trials: the program is complete, with no teaching
// and no maintenance. Anything else: it goes In acquisition (several items: only the ones the child could not do).
export function ProbeGoal({ target, probe, ctx, onClose, onDone, single }) {
  const name = target.title;
  const [items, setItems] = useState(() => probe?.items?.length ? probe.items : [{ label: name, trials: [null, null, null], note: "" }]);
  const [more, setMore] = useState("");
  const { busy, error, act } = useAction();
  const cycle = (i, k) => setItems(items.map((it, j) => (j !== i ? it : { ...it, trials: it.trials.map((v, x) => (x !== k ? v : v === null ? true : v === true ? false : null)) })));
  const addItems = () => { const names = [...new Set(more.split("\n").map(x => x.trim()).filter(Boolean))].filter(n => !items.some(it => it.label === n));
    if (names.length) setItems([...items, ...names.map(label => ({ label, trials: [null, null, null], note: "" }))]); setMore(""); };
  const done = items.every(probeItemDone), failing = items.filter(it => probeItemDone(it) && !probeItemPass(it)), st = probeStatus(items);
  const store = () => {
    const row = { items, updated_at: new Date().toISOString() };
    return probe?.id ? run(supabase.from("probes").update(row).eq("id", probe.id))
      : run(supabase.from("probes").insert({ client_id: ctx.client.id, created_by: ctx.me.id, title: name, curriculum_id: target.curriculum_id || null,
          probe_date: todayStr(), target_id: target.id, priority_item_id: target.priority_item_id || null, ...row }));
  };
  const patch = row => run(supabase.from("targets").update(row).eq("id", target.id));
  const save = () => act(async () => { await store(); await onDone(); });
  // Probe out: the target is mastered straight away, with no teaching and no maintenance.
  const pass = () => act(async () => { await store(); await patch(statusPatchFor(target, "mastered", todayStr(), true)); await onDone("out"); });
  const teach = () => act(async () => {
    await store();
    if (items.length === 1) { if (target.status !== "in_acquisition") await patch(statusPatch(target.status, "in_acquisition", todayStr())); }
    else {
      await patch({ kind: "group", status: "in_acquisition", introduced_at: todayStr() });
      const { client_id, curriculum_id, method, config, prompt_codes, clinical_description, simplified_description, priority_item_id, prompt_hierarchy } = target;
      await run(supabase.from("targets").insert(failing.map(it => ({ client_id, curriculum_id, method, config, prompt_codes, clinical_description, simplified_description,
        priority_item_id, prompt_hierarchy, title: it.label, group_id: target.id, status: "in_acquisition", introduced_at: todayStr() }))));
    }
    await onDone("in");
  });
  return (
    <Modal wide title={`Probe: ${name}`} onClose={onClose}>
      {target.simplified_description && <p className="muted" style={{ marginTop: 0 }}>{target.simplified_description}</p>}
      {error && <div className="err">{error}</div>}
      <div style={{ overflowX: "auto" }}><table className="t binder">
        <thead><tr><th>Item</th><th>Trial 1</th><th>Trial 2</th><th>Trial 3</th><th>Result</th><th /></tr></thead>
        <tbody>{items.map((it, i) => (
          <tr key={it.label}><td><b>{it.label}</b></td>
            {it.trials.map((v, k) => <td key={k}><button type="button" className={"pcell" + (v === true ? " y" : v === false ? " n" : "")}
              aria-label={`${it.label}, trial ${k + 1}: ${v === true ? "Yes" : v === false ? "No" : "empty"}`} onClick={() => cycle(i, k)}>{v === true ? "Yes" : v === false ? "No" : ""}</button></td>)}
            <td>{!probeItemDone(it) ? <span className="muted">-</span> : probeItemPass(it) ? <span style={{ color: "var(--ok)", fontWeight: 600 }}>Can already do</span> : <span style={{ color: "#A2540A", fontWeight: 600 }}>Needs teaching</span>}</td>
            <td>{items.length > 1 && <button type="button" className="btn sm" aria-label={`Remove ${it.label}`} onClick={() => setItems(items.filter((_, j) => j !== i))}>Delete</button>}</td></tr>))}</tbody>
      </table></div>
      <p className="small muted">Tap a box for Yes, tap again for No. A program with several items (for example a list of objects to tact) can be probed per item.</p>
      {!single && <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="grow"><Field label="Add items, one per line"><textarea rows={2} value={more} onChange={e => setMore(e.target.value)} /></Field></div>
        <button type="button" className="btn" style={{ marginBottom: 12 }} onClick={addItems}>Add</button>
      </div>}
      <div className="row" style={{ marginTop: 6 }}>
        {st === "probe_out" && <button className="btn primary" disabled={busy} onClick={pass}>Probe out: mark mastered</button>}
        {done && failing.length > 0 && <button className="btn primary" disabled={busy} onClick={teach}>{target.status === "in_acquisition" && items.length === 1 ? "Probe in: keep teaching" : "Probe in: start teaching"}{items.length > 1 ? ` (${failing.length} item)` : ""}</button>}
        {st !== "probe_out" && <button className="btn" disabled={busy} onClick={save}>Save, continue later</button>}
        <span className="small muted">{st === "probe_out" ? "All correct: Probe out. The target becomes mastered, with no teaching and no maintenance." : done ? "Items already mastered are skipped; the rest go straight to In acquisition." : "Fill in all three trials for each item."}</span>
      </div>
    </Modal>
  );
}

// A grouped target: one teaching goal split into items that are recorded and mastered one by one.
function GroupDetail({ group, ctx, plan }) {
  const [item, setItem] = useState("");
  const { error, act } = useAction();
  const cur = ctx.curricula.find(c => c.id === group.curriculum_id);
  const kids = ctx.targets.filter(t => t.group_id === group.id).sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.title.localeCompare(b.title));
  const { id, created_at, kind, group_id, title, status, introduced_at, paused_at, reintroduced_at, mastered_at, discontinued_at, ...shared } = group;
  const add = e => { e.preventDefault(); const names = [...new Set(item.split(",").map(x => x.trim()).filter(Boolean))]; if (!names.length) return;
    act(async () => { await run(supabase.from("targets").insert(names.map(n => ({ ...shared, title: n, group_id: group.id, status: "pending" })))); setItem(""); await ctx.reload(); }); };
  const setAll = (from, to) => act(async () => { for (const k of kids.filter(x => x.status === from)) await run(supabase.from("targets").update(statusPatch(from, to, todayStr())).eq("id", k.id)); await ctx.reload(); });
  const remove = () => { if (window.confirm(`Delete the group "${group.title}" with its ${kids.length} items and all their data?`)) act(async () => { await run(supabase.from("targets").delete().eq("id", group.id)); await ctx.reload(); }); };
  const count = s => kids.filter(k => k.status === s).length;
  return (
    <div className="tpanel" onClick={e => e.stopPropagation()}>
      <section>
        <div className="row spread"><h3>Group, {METHODS[group.method]}</h3><button className="btn sm danger" onClick={remove}>Delete group</button></div>
        {error && <div className="err" style={{ marginTop: 10 }}>{error}</div>}
        <p className="small muted">Criteria for each item: {goalText(group)}. {group.simplified_description}</p>
        {plan && <div className="planbox"><div className="small muted">Plan: prompt hierarchy, expected completion, notes</div>{plan}</div>}
        <div className="row small muted"><span>{kids.length} item</span><span>{count("in_acquisition")} in acquisition</span><span>{count("pending")} pending</span><span>{count("mastered")} mastered</span></div>
        {count("pending") > 0 && <div className="row" style={{ marginTop: 12 }}><button className="btn sm" onClick={() => setAll("pending", "in_acquisition")}>Start teaching all pending</button></div>}
        <form className="row" style={{ marginTop: 12 }} onSubmit={add}>
          <input className="input grow" style={{ margin: 0 }} placeholder="Add items, separated by commas" value={item} onChange={e => setItem(e.target.value)} />
          <button className="btn primary">Add item</button>
        </form>
        <p className="small muted" style={{ marginBottom: 0 }}>Click an item in the list to open its details, graph and session records.</p>
      </section>
    </div>
  );
}

const Caret = ({ on }) => <span className={"caret" + (on ? " on" : "")} aria-hidden="true">›</span>;

export default function ClientTargets({ ctx, sub }) {
  const [adding, setAdding] = useState(false);
  const [bank, setBank] = useState(false);
  const [stF, setStF] = useState("");               // status filter; empty = every status
  const [curF, setCurF] = useState("");             // curriculum filter
  const [q, setQ] = useState("");
  // Rows come from the published priority program; nothing is typed twice.
  const pri = useLoad(async () => {
    if (await syncPriorityTargets(ctx.client.id)) await ctx.reload();
    const [probes, recs] = await Promise.all([run(supabase.from("probes").select("*").eq("client_id", ctx.client.id).order("created_at", { ascending: false })),
      run(supabase.from("recommendations").select("target_id,kind").eq("client_id", ctx.client.id).eq("status", "new"))]);
    return { probes, failed: recs.filter(r => r.kind === "maintenance_failed").map(r => r.target_id) };
  }, [ctx.client.id]);
  const [probing, setProbing] = useState(null);
  const { error: beginError, act: beginAct } = useAction();
  const beginAll = list => beginAct(async () => { for (const t of list) await run(supabase.from("targets").update(statusPatch(t.status, "in_acquisition", todayStr())).eq("id", t.id)); await ctx.reload(); });
  // A row opens in place: details, graph, then session records. A link to one target arrives with that row already open.
  const linked = sub && ctx.targets.find(t => t.id === sub);
  const [open, setOpen] = useState(linked ? sub : null);
  const [asking, setAsking] = useState(null);
  const toggle = id => setOpen(open === id ? null : id);
  useEffect(() => { if (linked) document.getElementById(`t-${sub}`)?.scrollIntoView({ block: "start" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = Object.fromEntries(ctx.curricula.map(c => [c.id, c]));
  const hasPriority = ctx.targets.some(t => t.priority_item_id);
  const probeOf = t => (pri.data?.probes || []).find(p => p.target_id === t.id);
  const OPEN = ["in_acquisition", "pending", "paused"];
  const save = (t, patch) => beginAct(async () => { await run(supabase.from("targets").update(patch).eq("id", t.id)); await ctx.reload(); });
  const stop = e => e.stopPropagation();
  // The mark that decides whether a program runs in the next session.
  const passed = t => probePassed(probeOf(t));
  const pState = t => probeState(t, probeOf(t), t.group_id ? (pri.data?.probes || []).find(p => p.target_id === t.group_id) : null);
  const ProbeTag = ({ t }) => { const st = PROBE_STATE[pState(t)]; return <Pill color={st.color} bg={st.bg}>{st.label}</Pill>; };
  // Small red reminder: the probe was all correct but the target has not been closed as mastered.
  const Alert = ({ t }) => passed(t) && t.status !== "mastered" ? <button className="palert" title="The probe was successful. Click to change the status to mastered." onClick={e => { e.stopPropagation(); setAsking(t); }}>Probe passed</button> : null;
  // Red reminder: a maintenance check failed and the supervisor has not yet decided whether to re-open the target.
  const MFail = ({ t }) => (pri.data?.failed || []).includes(t.id) ? <button className="palert" title="A maintenance check failed. Open the Overview to decide whether to re-open this target." onClick={e => { e.stopPropagation(); go(`/clients/${ctx.client.id}/overview`); }}>Maintenance failed, needs decision</button> : null;
  const Mark = ({ t }) => !["pending", "in_acquisition"].includes(t.status)
    ? <StatusPill status={t.status} target={t} />
    : <select className={"cellin mark " + t.status} aria-label={`Status ${t.title}`} value={t.status} onClick={stop}
        onChange={e => save(t, statusPatchFor(t, e.target.value, todayStr(), passed(t)))}><option value="pending">Pending</option><option value="in_acquisition">In acquisition</option><option value="mastered">Mastered</option></select>;
  // Binder columns, filled in by the therapist.
  const Plan = ({ t }) => { const late = t.expected_month && !t.mastered_at && t.expected_month.slice(0, 7) < todayStr().slice(0, 7); return (
    <div className="plan" onClick={stop}>
      <select className="cellin" aria-label={`Prompt hierarchy ${t.title}`} value={t.prompt_hierarchy || ""} onChange={e => save(t, { prompt_hierarchy: e.target.value || null })}>
        <option value="">Prompt hierarchy</option>{PROMPT_HIERARCHIES.map(h => <option key={h}>{h}</option>)}</select>
      <input className="cellin" type="month" aria-label={`Expected completion ${t.title}`} title="Expected completion" value={(t.expected_month || "").slice(0, 7)} style={late ? { color: "#C96A0B", fontWeight: 600 } : null}
        onChange={e => save(t, { expected_month: e.target.value ? `${e.target.value}-01` : null })} />
      <input className="cellin note" aria-label={`Notes ${t.title}`} defaultValue={t.binder_note || ""} placeholder={late ? "Reason for passing the expected date" : "Notes"}
        onBlur={e => { const v = e.target.value.trim() || null; if (v !== (t.binder_note || null)) save(t, { binder_note: v }); }} />
    </div>); };
  const late = t => t.expected_month && !t.mastered_at && t.expected_month.slice(0, 7) < todayStr().slice(0, 7);
  const activeFor = t => { const from = t.reintroduced_at || t.introduced_at; if (t.status !== "in_acquisition" || !from) return "";
    const d = Math.max(0, Math.round((new Date(todayStr()) - new Date(from)) / 86400000)); return `, active for ${d} day${d === 1 ? "" : "s"}`; };
  const real = ctx.targets.filter(isItem);                       // a group is only a container
  const text = q.toLowerCase();
  // Order of the list: In acquisition, Pending, (Paused), Mastered, [PROBE OUT] Mastered, (Discontinued); newest taught first inside each.
  const RANK = ["in_acquisition", "pending", "paused", "mastered", "probe_out", "discontinued"];
  const sKey = t => (isProbeOut(t) ? "probe_out" : t.status);
  const kids = g => real.filter(t => t.group_id === g.id);
  const rank = t => (t.kind === "group" && kids(t).length ? Math.min(...kids(t).map(k => RANK.indexOf(sKey(k)))) : RANK.indexOf(sKey(t)));
  const since = t => (t.kind === "group" && kids(t).length ? kids(t).map(since).sort().at(-1) : t.reintroduced_at || t.introduced_at || (t.created_at || "").slice(0, 10));
  const byStatus = (a, b) => rank(a) - rank(b) || (since(a) < since(b) ? 1 : since(a) > since(b) ? -1 : 0) || a.title.localeCompare(b.title);
  const inCur = t => !curF || (curF === "none" ? !t.curriculum_id : t.curriculum_id === curF);
  const match = t => (!stF || sKey(t) === stF) && inCur(t) && t.title.toLowerCase().includes(text);
  const rows = ctx.targets.filter(t => !t.group_id && (t.kind === "group"
    ? kids(t).some(match) || (!stF && inCur(t) && t.title.toLowerCase().includes(text))
    : match(t))).sort(byStatus);
  const groups = rows.length ? [{ name: "all", items: rows }] : [];
  const SLABEL = { ...Object.fromEntries(Object.entries(STATUSES).map(([k, v]) => [k, v.label])), probe_out: "Mastered, probe out" };
  const barOf = t => cur[t.curriculum_id]?.color || "#C3CCD8", curName = t => cur[t.curriculum_id]?.name || "No curriculum";
  return (
    <>
      {beginError && <div className="err">{beginError}</div>}
      <div className="row" style={{ marginBottom: 10 }}>
        <input className="input grow" style={{ margin: 0, maxWidth: 320 }} placeholder="Search targets" value={q} onChange={e => setQ(e.target.value)} />
        <span className="grow" />
        <button className="btn" onClick={() => setBank(true)}>Add from databank</button>
        <button className="btn primary" onClick={() => setAdding(true)}>Add target</button>
      </div>
      {asking && <ProbePassedPrompt target={asking} onClose={() => setAsking(null)} onDone={async () => { setAsking(null); await ctx.reload(); }} />}
      {probing && <ProbeGoal target={probing} probe={probeOf(probing)} ctx={ctx} onClose={() => setProbing(null)}
        onDone={async () => { setProbing(null); await pri.reload(); await ctx.reload(); }} />}
      <p className="small muted" style={{ marginTop: 0 }}>Targets from the priority program arrive automatically as Pending. Probe first; mark In acquisition to include a target in the next session. Click a row to open its plan, details, graph and session records.</p>
      <div className="row tfilters">
        <select className="input" aria-label="Filter by curriculum" value={curF} onChange={e => setCurF(e.target.value)}>
          <option value="">All curricula</option>
          {ctx.curricula.filter(c => real.some(t => t.curriculum_id === c.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          {real.some(t => !t.curriculum_id) && <option value="none">No curriculum</option>}
        </select>
        <select className="input" aria-label="Filter by status" value={stF} onChange={e => setStF(e.target.value)}>
          <option value="">All statuses ({real.length})</option>
          {RANK.map(k => { const n = real.filter(t => sKey(t) === k).length; return n ? <option key={k} value={k}>{SLABEL[k]} ({n})</option> : null; })}
        </select>
      </div>
      {groups.length ? groups.map(g => (
        <div key={g.name}>
          <div className="list">{g.items.map(t => t.kind === "group" ? (() => {
            const all = kids(t), shown = all.filter(k => (!stF || sKey(k) === stF) && (k.title.toLowerCase().includes(text) || t.title.toLowerCase().includes(text))).sort(byStatus), waiting = all.filter(k => k.status === "pending");
            return (
              <div key={t.id} className="tgroup">
                <div id={`t-${t.id}`} className={"item click prow" + (open === t.id ? " open" : "")} style={{ "--bar": barOf(t) }} aria-expanded={open === t.id} onClick={() => toggle(t.id)}>
                  <div className="grow"><b><Caret on={open === t.id} />{t.title}</b>{hasPriority && !t.priority_item_id && <> <Pill color="#A2540A" bg="#FDEBD8">Outside priority</Pill></>}<div className="small muted">{curName(t)}, group, {all.length} item, {all.filter(k => k.status === "mastered").length} mastered. {METHODS[t.method]}. {goalText(t)}</div></div>
                  {waiting.length > 0 && <button className="btn sm" onClick={e => { e.stopPropagation(); beginAll(waiting); }}>Start teaching all</button>}
                </div>
                {open === t.id && <GroupDetail group={t} ctx={ctx} plan={<Plan t={t} />} />}
                {shown.map(k => (<div key={k.id}>
                  <div id={`t-${k.id}`} className={"item click sub" + (open === k.id ? " open" : "")} aria-expanded={open === k.id} onClick={() => toggle(k.id)}>
                    <div className="grow"><b><Caret on={open === k.id} />{k.title}</b></div>
                    <ProbeTag t={k} /><Alert t={k} /><MFail t={k} /><Mark t={k} />
                  </div>
                  {open === k.id && <TargetPanel target={k} ctx={ctx} passed={passed(k)} pstate={pState(k)} />}</div>))}
              </div>);
          })() : (
            <div key={t.id} className="trow">
            <div id={`t-${t.id}`} className={"item click prow" + (open === t.id ? " open" : "")} style={{ "--bar": barOf(t) }} aria-expanded={open === t.id} onClick={() => toggle(t.id)}>
              <div className="grow"><b><Caret on={open === t.id} />{t.title}</b>{hasPriority && !t.priority_item_id && <> <Pill color="#A2540A" bg="#FDEBD8">Outside priority</Pill></>}
                <div className="small muted">{curName(t)}, {METHODS[t.method]}{activeFor(t)}{t.prompt_hierarchy ? `, ${t.prompt_hierarchy}` : ""}{late(t) ? <b style={{ color: "#C96A0B" }}>, past expected completion</b> : ""}</div></div>
              {t.status === "pending" && !passed(t) && <button className="btn sm" onClick={e => { e.stopPropagation(); setProbing(t); }}>{probeOf(t) ? "Continue probe" : "Probe"}</button>}
              <ProbeTag t={t} /><Alert t={t} /><MFail t={t} /><Mark t={t} />
            </div>
            {open === t.id && <TargetPanel target={t} ctx={ctx} passed={passed(t)} pstate={pState(t)} plan={<Plan t={t} />} />}</div>))}</div>
        </div>
      )) : <div className="card muted" style={{ marginTop: 14 }}>{ctx.targets.length ? "No matching targets." : "No targets yet. Add a new target or take one from the databank."}</div>}
      {adding && <TargetEditor mode="client" clientId={ctx.client.id} curricula={ctx.curricula} prompts={ctx.prompts} siblings={ctx.targets}
        onClose={() => setAdding(false)} onSaved={() => { setAdding(false); ctx.reload(); }} />}
      {bank && <FromDatabank ctx={ctx} onClose={() => setBank(false)} onDone={() => { setBank(false); ctx.reload(); }} />}
    </>
  );
}
