import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, StatusPill, Pill, go, useAction } from "../lib/ui.jsx";
import { METHODS, STATUSES, STATUS_ORDER, goalText, metric, statusPatch, todayStr, fmtDate, isItem, maintenanceLabel, monthName,
  probeItemPass, probeItemDone, probeStatus, defaultConfig } from "../lib/logic.js";
import { loadHistory } from "../lib/data.js";
import { chartSvg, targetChart } from "../lib/chart.js";
import TargetEditor from "./TargetEditor.jsx";

export function FromDatabank({ ctx, onClose, onDone, onPick, title = "Ambil target dari databank", action = "Tambahkan" }) {
  const state = useLoad(() => run(supabase.from("databank_targets").select("*").order("title")), []);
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
        if (!rows.length) return <div className="muted">Databank masih kosong. Isi lewat Pustaka, Databank.</div>;
        const have = new Set(ctx.targets.map(t => `${t.curriculum_id}|${t.title}`));
        const cats = ctx.curricula.map(c => ({ ...c, n: rows.filter(r => r.curriculum_id === c.id).length })).filter(c => c.n);
        const loose = rows.filter(r => !r.curriculum_id).length;
        if (loose) cats.push({ id: "", name: "Tanpa curriculum", color: "#C3CCD8", n: loose });
        const active = cur === null ? cats[0].id : cur;
        const text = q.trim().toLowerCase();
        const shown = text ? rows.filter(r => `${r.title} ${r.simplified_description || ""}`.toLowerCase().includes(text)) : rows.filter(r => (r.curriculum_id || "") === active);
        const name = Object.fromEntries(cats.map(c => [c.id, c.name]));
        const groups = {};
        shown.forEach(r => { const k = (text ? `${name[r.curriculum_id || ""] || "Lainnya"}, ` : "") + (r.subcategory || "Lainnya"); (groups[k] ||= []).push(r); });
        return (<>
          <input className="input" style={{ marginBottom: 12 }} placeholder="Cari di semua curriculum" value={q} onChange={e => setQ(e.target.value)} />
          <div className="bank">
            <nav className="bank-cats" aria-label="Curriculum">{cats.map(c => (
              <button key={c.id} className={!text && active === c.id ? "on" : ""} onClick={() => { setCur(c.id); setQ(""); }}>
                <span className="cdot" style={{ background: c.color }} /><span className="grow">{c.name}</span><span className="small muted">{c.n}</span></button>))}</nav>
            <div className="bank-list">
              {Object.entries(groups).map(([g, items]) => {
                const ids = items.map(r => r.id), all = ids.every(id => picked.has(id));
                return (<div key={g}>
                  <div className="bank-h"><span>{g}</span><a onClick={() => setMany(ids, !all)}>{all ? "Batalkan semua" : "Pilih semua"}</a></div>
                  {items.map(r => (
                    <label key={r.id} className="pick">
                      <input type="checkbox" checked={picked.has(r.id)} onChange={() => setMany([r.id], !picked.has(r.id))} />
                      <span><b>{r.title}</b><span className="small muted"> {METHODS[r.method]}</span>{have.has(`${r.curriculum_id}|${r.title}`) && <span className="small" style={{ color: "var(--ok)" }}> sudah ada di klien ini</span>}
                        {r.simplified_description && <span className="small muted" style={{ display: "block" }}>{r.simplified_description}</span>}</span></label>))}
                </div>);
              })}
              {!shown.length && <div className="muted">Tidak ada target yang cocok.</div>}
            </div>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn primary" disabled={busy || !picked.size} onClick={() => add(rows)}>{action} {picked.size || ""} target</button>
            {!onPick && <><label className="switch"><input type="checkbox" checked={startNow} onChange={e => setStartNow(e.target.checked)} />Langsung diajarkan (In acquisition)</label>
            <span className="small muted">{startNow ? "Target langsung masuk ke sesi berikutnya." : "Target menunggu dengan status Pending."}</span></>}
          </div>
        </>);
      }}</Loader>
    </Modal>
  );
}

// Probe one priority goal. All items correct on all three trials closes the goal; anything else becomes the target to teach.
function ProbeGoal({ item, template, probe, ctx, onClose, onDone }) {
  const name = template?.title || item.title;
  const [items, setItems] = useState(() => probe?.items?.length ? probe.items : [{ label: name, trials: [null, null, null], note: "" }]);
  const [more, setMore] = useState("");
  const { busy, error, act } = useAction();
  const cycle = (i, k) => setItems(items.map((it, j) => (j !== i ? it : { ...it, trials: it.trials.map((v, x) => (x !== k ? v : v === null ? true : v === true ? false : null)) })));
  const addItems = () => { const names = [...new Set(more.split("\n").map(x => x.trim()).filter(Boolean))].filter(n => !items.some(it => it.label === n));
    if (names.length) setItems([...items, ...names.map(label => ({ label, trials: [null, null, null], note: "" }))]); setMore(""); };
  const done = items.every(probeItemDone), failing = items.filter(it => probeItemDone(it) && !probeItemPass(it)), st = probeStatus(items);
  const store = async extra => {
    const row = { items, updated_at: new Date().toISOString(), ...extra };
    return probe?.id ? run(supabase.from("probes").update(row).eq("id", probe.id).select().single())
      : run(supabase.from("probes").insert({ client_id: ctx.client.id, created_by: ctx.me.id, title: name, curriculum_id: item.curriculum_id || template?.curriculum_id || null,
          probe_date: todayStr(), priority_item_id: item.id, ...row }).select().single());
  };
  const save = () => act(async () => { await store(); await onDone(); });
  const teach = () => act(async () => {
    const saved = await store();
    const method = template?.method || "trial";
    const base = { client_id: ctx.client.id, curriculum_id: item.curriculum_id || template?.curriculum_id || null, method, config: template?.config || defaultConfig(method),
      prompt_codes: template?.prompt_codes || [], clinical_description: template?.clinical_description || item.note || null, simplified_description: item.goal,
      priority_item_id: item.id, status: "in_acquisition", introduced_at: todayStr() };
    const made = await run(supabase.from("targets").insert(items.length > 1 ? { ...base, title: name, kind: "group" } : { ...base, title: name }).select().single());
    if (items.length > 1) await run(supabase.from("targets").insert(failing.map(it => ({ ...base, title: it.label, group_id: made.id }))));
    await run(supabase.from("probes").update({ target_id: made.id }).eq("id", saved.id));
    await onDone();
  });
  return (
    <Modal wide title={`Probe: ${name}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>{item.goal}</p>
      {error && <div className="err">{error}</div>}
      <table className="t binder">
        <thead><tr><th>Item</th><th>Trial 1</th><th>Trial 2</th><th>Trial 3</th><th>Hasil</th><th /></tr></thead>
        <tbody>{items.map((it, i) => (
          <tr key={it.label}><td><b>{it.label}</b></td>
            {it.trials.map((v, k) => <td key={k}><button type="button" className={"pcell" + (v === true ? " y" : v === false ? " n" : "")}
              aria-label={`${it.label}, trial ${k + 1}: ${v === true ? "Ya" : v === false ? "Tidak" : "kosong"}`} onClick={() => cycle(i, k)}>{v === true ? "Ya" : v === false ? "Tidak" : ""}</button></td>)}
            <td>{!probeItemDone(it) ? <span className="muted">-</span> : probeItemPass(it) ? <span style={{ color: "var(--ok)", fontWeight: 600 }}>Sudah bisa</span> : <span style={{ color: "#A2540A", fontWeight: 600 }}>Perlu diajarkan</span>}</td>
            <td>{items.length > 1 && <button type="button" className="btn sm" aria-label={`Hapus ${it.label}`} onClick={() => setItems(items.filter((_, j) => j !== i))}>Hapus</button>}</td></tr>))}</tbody>
      </table>
      <p className="small muted">Ketuk kotak untuk Ya, ketuk lagi untuk Tidak. Tujuan dengan beberapa item (misalnya daftar benda untuk tact) bisa diprobe per item.</p>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="grow"><Field label="Tambah item, satu per baris"><textarea rows={2} value={more} onChange={e => setMore(e.target.value)} /></Field></div>
        <button type="button" className="btn" style={{ marginBottom: 12 }} onClick={addItems}>Tambah</button>
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        {st === "probe_out" && <button className="btn primary" disabled={busy} onClick={save}>Selesai: sudah dikuasai</button>}
        {done && failing.length > 0 && <button className="btn primary" disabled={busy} onClick={teach}>Mulai ajarkan{items.length > 1 ? ` (${failing.length} item)` : ""}</button>}
        {st !== "probe_out" && <button className="btn" disabled={busy} onClick={save}>Simpan, lanjutkan nanti</button>}
        <span className="small muted">{st === "probe_out" ? "Semua benar: tujuan ditutup, tidak diajarkan dan tanpa maintenance." : done ? "Yang sudah bisa dilewati; yang belum langsung jadi target In acquisition." : "Isi ketiga trial untuk setiap item."}</span>
      </div>
    </Modal>
  );
}

function TargetDetail({ target, ctx }) {
  const state = useLoad(async () => {
    const [hist, lines] = await Promise.all([loadHistory([target.id]), run(supabase.from("phase_lines").select("*").eq("target_id", target.id).order("line_date"))]);
    return { entries: hist[target.id] || [], lines };
  }, [target.id]);
  const [editing, setEditing] = useState(false);
  const [phase, setPhase] = useState(null);
  const { error, act } = useAction();
  const cur = ctx.curricula.find(c => c.id === target.curriculum_id);
  const staff = Object.fromEntries(ctx.staff.map(s => [s.id, s.full_name]));
  const setStatus = to => act(async () => { await run(supabase.from("targets").update(statusPatch(target.status, to, todayStr())).eq("id", target.id)); await ctx.reload(); });
  const remove = () => { if (window.confirm(`Hapus target "${target.title}" beserta seluruh datanya?`)) act(async () => { await run(supabase.from("targets").delete().eq("id", target.id)); go(`/clients/${ctx.client.id}/program`); await ctx.reload(); }); };
  const next = ctx.targets.find(t => t.id === target.next_target_id);

  return (
    <>
      <a className="small" onClick={() => go(`/clients/${ctx.client.id}/program`)}>Kembali ke semua program</a>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row spread">
          <div><div className="row small muted" style={{ gap: 6 }}><span className="cdot" style={{ background: cur?.color || "#C3CCD8" }} />{cur?.name || "Tanpa curriculum"}, {METHODS[target.method]}</div><h1>{target.title}</h1></div>
          <div className="row"><StatusPill status={target.status} /><button className="btn sm" onClick={() => setEditing(true)}>Ubah</button><button className="btn sm danger" onClick={remove}>Hapus</button></div>
        </div>
        <div className="bar" />
        {error && <div className="err">{error}</div>}
        <div className="grid2">
          <div><div className="small muted">Clinical description</div>{target.clinical_description || "-"}</div>
          <div><div className="small muted">Simplified description</div>{target.simplified_description || "-"}</div>
          <div><div className="small muted">Goal &amp; success metric</div><b>{goalText(target)}</b></div>
          <div><div className="small muted">Rekomendasi mastery</div>{target.rec_rule === "off" ? "Tidak aktif" : `${target.rec_count} sesi berhasil ${target.rec_rule === "consecutive" ? "berturut-turut" : "(total)"}`}</div>
          <div><div className="small muted">Maintenance</div>{target.status !== "mastered" ? "Mulai setelah mastered" : `${maintenanceLabel(target.maintenance)}${target.maintenance?.next_due ? `, cek berikutnya ${fmtDate(target.maintenance.next_due)}` : ""}`}</div>
          <div><div className="small muted">Prompt hierarchy</div>{target.prompt_hierarchy || "-"}</div>
          <div><div className="small muted">Expected completion</div>{monthName(target.expected_month) || "-"}</div>
          <div><div className="small muted">Target berikutnya</div>{next ? next.title : "-"}</div>
        </div>
        <div className="row small muted" style={{ marginTop: 12 }}>
          <span>Introduced: {fmtDate(target.introduced_at)}</span><span>Paused: {fmtDate(target.paused_at)}</span><span>Reintroduced: {fmtDate(target.reintroduced_at)}</span>
          <span>Mastered: {fmtDate(target.mastered_at)}</span><span>Discontinued: {fmtDate(target.discontinued_at)}</span>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <span className="small muted">Ubah status:</span>
          {Object.keys(STATUSES).filter(s => s !== target.status).map(s => <button key={s} className="btn sm" onClick={() => setStatus(s)}>{STATUSES[s].label}</button>)}
        </div>
      </div>

      <Loader state={state}>{({ entries, lines }) => (<>
        <div className="card">
          <div className="row spread"><h2>Progress</h2><button className="btn sm" onClick={() => setPhase({ line_date: todayStr(), label: "" })}>+ Phase line</button></div>
          <div className="chart" dangerouslySetInnerHTML={{ __html: chartSvg(targetChart(target, entries, lines)) }} />
          {lines.length > 0 && <div className="row small" style={{ marginTop: 8 }}>{lines.map(l => (
            <Pill key={l.id}>{fmtDate(l.line_date)} · {l.label} <a onClick={() => act(async () => { await run(supabase.from("phase_lines").delete().eq("id", l.id)); await state.reload(); })}>×</a></Pill>))}</div>}
        </div>
        <div className="card">
          <h2>Session records ({entries.length})</h2>
          {entries.length ? <table className="t">
            <thead><tr><th>Tanggal</th><th>Hasil</th><th>Goal</th><th>Dicatat oleh</th><th>Komentar</th></tr></thead>
            <tbody>{[...entries].reverse().map(e => (
              <tr key={e.id}><td>{fmtDate(e.date)}</td><td>{metric(target, e.data).display}</td>
                <td>{e.success ? <Pill color="#3F7613" bg="#EDF7DF">Tercapai</Pill> : <Pill color="#A2540A" bg="#FDEBD8">Belum</Pill>}</td>
                <td>{staff[e.staff_id] || "-"}</td><td className="muted">{e.comment || "-"}</td></tr>
            ))}</tbody></table> : <div className="muted">Belum ada sesi yang mencatat target ini.</div>}
        </div>
        {phase && <Modal title="Phase line" onClose={() => setPhase(null)}>
          <form onSubmit={e => { e.preventDefault(); act(async () => { await run(supabase.from("phase_lines").insert({ target_id: target.id, ...phase })); setPhase(null); await state.reload(); }); }}>
            <Field label="Tanggal"><input type="date" required value={phase.line_date} onChange={e => setPhase({ ...phase, line_date: e.target.value })} /></Field>
            <Field label="Label (mis. Ganti prompt, Ganti terapis)"><input required value={phase.label} onChange={e => setPhase({ ...phase, label: e.target.value })} /></Field>
            <button className="btn primary">Simpan</button>
          </form></Modal>}
      </>)}</Loader>
      {editing && <TargetEditor mode="client" initial={target} clientId={ctx.client.id} curricula={ctx.curricula} prompts={ctx.prompts} siblings={ctx.targets}
        onClose={() => setEditing(false)} onSaved={() => { setEditing(false); ctx.reload(); }} />}
    </>
  );
}

// A grouped target: one teaching goal split into items that are recorded and mastered one by one.
function GroupDetail({ group, ctx }) {
  const [item, setItem] = useState("");
  const { error, act } = useAction();
  const cur = ctx.curricula.find(c => c.id === group.curriculum_id);
  const kids = ctx.targets.filter(t => t.group_id === group.id).sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.title.localeCompare(b.title));
  const { id, created_at, kind, group_id, title, status, introduced_at, paused_at, reintroduced_at, mastered_at, discontinued_at, ...shared } = group;
  const add = e => { e.preventDefault(); const names = [...new Set(item.split(",").map(x => x.trim()).filter(Boolean))]; if (!names.length) return;
    act(async () => { await run(supabase.from("targets").insert(names.map(n => ({ ...shared, title: n, group_id: group.id, status: "pending" })))); setItem(""); await ctx.reload(); }); };
  const setAll = (from, to) => act(async () => { for (const k of kids.filter(x => x.status === from)) await run(supabase.from("targets").update(statusPatch(from, to, todayStr())).eq("id", k.id)); await ctx.reload(); });
  const remove = () => { if (window.confirm(`Hapus grup "${group.title}" beserta ${kids.length} item dan seluruh datanya?`)) act(async () => { await run(supabase.from("targets").delete().eq("id", group.id)); go(`/clients/${ctx.client.id}/program`); await ctx.reload(); }); };
  const count = s => kids.filter(k => k.status === s).length;
  return (
    <>
      <a className="small" onClick={() => go(`/clients/${ctx.client.id}/program`)}>Kembali ke semua program</a>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row spread">
          <div><div className="row small muted" style={{ gap: 6 }}><span className="cdot" style={{ background: cur?.color || "#C3CCD8" }} />{cur?.name || "Tanpa curriculum"}, grup target, {METHODS[group.method]}</div><h1>{group.title}</h1></div>
          <button className="btn sm danger" onClick={remove}>Hapus grup</button>
        </div>
        {error && <div className="err" style={{ marginTop: 10 }}>{error}</div>}
        <p className="small muted">Kriteria tiap item: {goalText(group)}. {group.simplified_description}</p>
        <div className="row small muted"><span>{kids.length} item</span><span>{count("in_acquisition")} sedang diajarkan</span><span>{count("pending")} menunggu</span><span>{count("mastered")} mastered</span></div>
        <div className="row" style={{ marginTop: 12 }}>
          {count("pending") > 0 && <button className="btn sm" onClick={() => setAll("pending", "in_acquisition")}>Mulai ajarkan semua yang menunggu</button>}
        </div>
      </div>
      <div className="card">
        <h2>Item</h2>
        <div className="list">{kids.map(k => (
          <div key={k.id} className="item click" onClick={() => go(`/clients/${ctx.client.id}/program/${k.id}`)}>
            <div className="grow"><b>{k.title}</b><div className="small muted">{k.mastered_at ? `Mastered ${fmtDate(k.mastered_at)}` : k.introduced_at ? `Diajarkan sejak ${fmtDate(k.introduced_at)}` : "Belum diajarkan"}</div></div>
            <StatusPill status={k.status} />
          </div>))}</div>
        <form className="row" style={{ marginTop: 12 }} onSubmit={add}>
          <input className="input grow" style={{ margin: 0 }} placeholder="Tambah item, pisahkan dengan koma" value={item} onChange={e => setItem(e.target.value)} />
          <button className="btn primary">Tambah item</button>
        </form>
      </div>
    </>
  );
}

export default function ClientTargets({ ctx, sub }) {
  const [adding, setAdding] = useState(false);
  const [bank, setBank] = useState(false);
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [fromGoal, setFromGoal] = useState(null);
  // Goals the supervisor has published for this client, with the databank template behind each.
  const pri = useLoad(async () => {
    const programs = await run(supabase.from("priority_programs").select("id,status").eq("client_id", ctx.client.id).eq("status", "published"));
    if (!programs.length) return { items: [], bank: {}, probes: [] };
    const items = await run(supabase.from("priority_items").select("*").in("program_id", programs.map(x => x.id)).order("sort"));
    const ids = [...new Set(items.map(i => i.databank_target_id).filter(Boolean))];
    const bank = ids.length ? await run(supabase.from("databank_targets").select("*").in("id", ids)) : [];
    const probes = await run(supabase.from("probes").select("*").eq("client_id", ctx.client.id).order("created_at", { ascending: false }));
    return { items, bank: Object.fromEntries(bank.map(b => [b.id, b])), probes: probes.filter(p => p.priority_item_id) };
  }, [ctx.client.id]);
  const [probing, setProbing] = useState(null);
  const { error: beginError, act: beginAct } = useAction();
  const begin = t => beginAct(async () => { await run(supabase.from("targets").update(statusPatch(t.status, "in_acquisition", todayStr())).eq("id", t.id)); await ctx.reload(); });
  const beginAll = list => beginAct(async () => { for (const t of list) await run(supabase.from("targets").update(statusPatch(t.status, "in_acquisition", todayStr())).eq("id", t.id)); await ctx.reload(); });
  const target = sub && ctx.targets.find(t => t.id === sub);
  if (target) return target.kind === "group" ? <GroupDetail key={target.id} group={target} ctx={ctx} /> : <TargetDetail key={target.id} target={target} ctx={ctx} />;
  const cur = Object.fromEntries(ctx.curricula.map(c => [c.id, c]));
  const made = new Set(ctx.targets.map(t => t.priority_item_id).filter(Boolean));
  // A goal moves: perlu probe -> (probe passed: closed, no target, no maintenance) or (probe failed: target in acquisition).
  const probeOf = it => (pri.data?.probes || []).find(p => p.priority_item_id === it.id);
  const known = it => !made.has(it.id) && probeOf(it) && probeStatus(probeOf(it).items) === "probe_out";
  const todo = (pri.data?.items || []).filter(it => !made.has(it.id) && !known(it));
  const closed = (pri.data?.items || []).filter(known);
  const hasPriority = (pri.data?.items || []).length > 0;
  const startFromGoal = it => { const b = pri.data.bank[it.databank_target_id];
    setFromGoal({ title: b?.title || it.title, curriculum_id: it.curriculum_id || b?.curriculum_id || "", simplified_description: it.goal, clinical_description: it.note || "",
      priority_item_id: it.id, status: "in_acquisition", ...(b ? { method: b.method, config: b.config, prompt_codes: b.prompt_codes } : {}) }); };
  const real = ctx.targets.filter(isItem);                       // a group is only a container
  const text = q.toLowerCase();
  const match = t => (filter === "all" || t.status === filter) && t.title.toLowerCase().includes(text);
  const kids = g => real.filter(t => t.group_id === g.id);
  const byStatus = (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.title.localeCompare(b.title);
  const rows = ctx.targets.filter(t => !t.group_id && (t.kind === "group"
    ? kids(t).some(match) || (filter === "all" && t.title.toLowerCase().includes(text))
    : match(t))).sort(byStatus);
  const groups = [];
  rows.forEach(t => {
    const name = cur[t.curriculum_id]?.name || "Tanpa curriculum";
    let g = groups.find(x => x.name === name);
    if (!g) groups.push(g = { name, color: cur[t.curriculum_id]?.color || "#C3CCD8", items: [] });
    g.items.push(t);
  });
  groups.sort((x, y) => x.name.localeCompare(y.name));
  return (
    <>
      {beginError && <div className="err">{beginError}</div>}
      <div className="row" style={{ marginBottom: 10 }}>
        <input className="input grow" style={{ margin: 0, maxWidth: 320 }} placeholder="Cari program" value={q} onChange={e => setQ(e.target.value)} />
        <span className="grow" />
        <button className="btn" onClick={() => setBank(true)}>Ambil dari databank</button>
        <button className="btn primary" onClick={() => setAdding(true)}>Tambah target</button>
      </div>
      {todo.length > 0 && <div className="decide">
        <h2>Dari prioritas program ({todo.length} tujuan perlu probe)</h2>
        <p className="small muted" style={{ marginTop: 0 }}>Probe dulu tiap tujuan. Kalau anak sudah bisa, tujuan ditutup tanpa maintenance. Kalau belum, target langsung dibuat dan mulai diajarkan.</p>
        <div className="list">{todo.map(it => (
          <div key={it.id} className="item">
            <div className="grow"><div className="small muted">{it.heading || cur[it.curriculum_id]?.name || "Tanpa kategori"}</div><b>{it.goal}</b>{it.note && <div className="small muted">*{it.note}</div>}</div>
            {probeOf(it) && <Pill color="#A2540A" bg="#FDEBD8">Probe berjalan</Pill>}
            <button className="btn sm" onClick={() => startFromGoal(it)}>Tanpa probe</button>
            <button className="btn sm primary" onClick={() => setProbing(it)}>{probeOf(it) ? "Lanjutkan probe" : "Probe"}</button>
          </div>))}</div>
      </div>}
      {closed.length > 0 && <details className="card known"><summary><b>Sudah dikuasai saat probe ({closed.length})</b> <span className="small muted">tujuan selesai, tidak diajarkan dan tanpa maintenance</span></summary>
        <div className="list" style={{ marginTop: 10 }}>{closed.map(it => (
          <div key={it.id} className="item"><div className="grow"><div className="small muted">{it.heading || cur[it.curriculum_id]?.name || "Tanpa kategori"}</div><b>{it.goal}</b></div>
            <span className="small muted">{fmtDate(probeOf(it).probe_date)}</span><Pill color="#3F7613" bg="#EDF7DF">PROBE-OUT</Pill>
            <button className="btn sm" onClick={() => setProbing(it)}>Lihat probe</button></div>))}</div>
      </details>}
      {probing && <ProbeGoal item={probing} template={pri.data.bank[probing.databank_target_id]} probe={probeOf(probing)} ctx={ctx}
        onClose={() => setProbing(null)} onDone={async () => { setProbing(null); await pri.reload(); await ctx.reload(); }} />}
      <div className="chips">
        <button className={"chip" + (filter === "all" ? " on" : "")} onClick={() => setFilter("all")}>Semua ({real.length})</button>
        {STATUS_ORDER.map(k => { const n = real.filter(t => t.status === k).length; return n ? <button key={k} className={"chip" + (filter === k ? " on" : "")} onClick={() => setFilter(k)}>{STATUSES[k].label} ({n})</button> : null; })}
      </div>
      {groups.length ? groups.map(g => (
        <div key={g.name}>
          <div className="group-h"><span className="cdot" style={{ background: g.color }} />{g.name}</div>
          <div className="list">{g.items.map(t => t.kind === "group" ? (() => {
            const all = kids(t), shown = all.filter(k => match(k) || t.title.toLowerCase().includes(text)).sort(byStatus), waiting = all.filter(k => k.status === "pending");
            return (
              <div key={t.id} className="tgroup">
                <div className="item click" onClick={() => go(`/clients/${ctx.client.id}/program/${t.id}`)}>
                  <div className="grow"><b>{t.title}</b>{hasPriority && !t.priority_item_id && <> <Pill color="#A2540A" bg="#FDEBD8">Di luar prioritas</Pill></>}<div className="small muted">Grup, {all.length} item, {all.filter(k => k.status === "mastered").length} mastered. {METHODS[t.method]}. {goalText(t)}</div></div>
                  {waiting.length > 0 && <button className="btn sm" onClick={e => { e.stopPropagation(); beginAll(waiting); }}>Mulai ajarkan semua</button>}
                </div>
                {shown.map(k => (
                  <div key={k.id} className="item click sub" onClick={() => go(`/clients/${ctx.client.id}/program/${k.id}`)}>
                    <div className="grow"><b>{k.title}</b></div>
                    {k.status === "pending" && <button className="btn sm" onClick={e => { e.stopPropagation(); begin(k); }}>Mulai ajarkan</button>}
                    <StatusPill status={k.status} />
                  </div>))}
              </div>);
          })() : (
            <div key={t.id} className="item click" onClick={() => go(`/clients/${ctx.client.id}/program/${t.id}`)}>
              <div className="grow"><b>{t.title}</b>{hasPriority && !t.priority_item_id && <> <Pill color="#A2540A" bg="#FDEBD8">Di luar prioritas</Pill></>}<div className="small muted">{METHODS[t.method]}. {goalText(t)}</div></div>
              {t.status === "pending" && <button className="btn sm" onClick={e => { e.stopPropagation(); begin(t); }}>Mulai ajarkan</button>}
              <StatusPill status={t.status} />
            </div>))}</div>
        </div>
      )) : <div className="card muted" style={{ marginTop: 14 }}>{ctx.targets.length ? "Tidak ada program yang cocok." : "Belum ada program. Tambah target baru atau ambil dari databank."}</div>}
      {adding && <TargetEditor mode="client" clientId={ctx.client.id} curricula={ctx.curricula} prompts={ctx.prompts} siblings={ctx.targets}
        onClose={() => setAdding(false)} onSaved={() => { setAdding(false); ctx.reload(); }} />}
      {bank && <FromDatabank ctx={ctx} onClose={() => setBank(false)} onDone={() => { setBank(false); ctx.reload(); }} />}
      {fromGoal && <TargetEditor mode="client" initial={fromGoal} clientId={ctx.client.id} curricula={ctx.curricula} prompts={ctx.prompts} siblings={ctx.targets}
        onClose={() => setFromGoal(null)} onSaved={() => { setFromGoal(null); ctx.reload(); }} />}
    </>
  );
}
