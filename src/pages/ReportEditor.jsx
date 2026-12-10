import { useEffect, useRef, useState } from "react";
import { supabase, run } from "../supabase.js";
import { go, useLoad, Loader, Field, StatusPill, useAction } from "../lib/ui.jsx";
import { fmtDate, todayStr, addDays, goalText, metric, METHODS } from "../lib/logic.js";
import { loadHistory, downloadBlob } from "../lib/data.js";
import { chartSvg, targetChart } from "../lib/chart.js";
import { LocalFirst, draftKey, readDraft, writeDraft } from "../lib/localFirst.js";
import logoUrl from "../assets/logo.png";
import ReportPreview from "./ReportPreview.jsx";

const FIELDS = ["id", "client_id", "title", "date_from", "date_to", "status", "body", "created_by", "published_at"];
const pick = row => Object.fromEntries(FIELDS.map(k => [k, row[k] ?? null]));

function blankReport(id, client, targets, me) {
  const name = client.nickname || client.full_name;
  return {
    id, client_id: client.id, created_by: me.id, status: "draft", published_at: null,
    title: `Laporan Perkembangan ${name}`, date_from: addDays(todayStr(), -90), date_to: todayStr(),
    body: {
      intro: `Kepada Orang Tua ${client.full_name},\n\nBerikut adalah laporan perkembangan ${name} selama mengikuti terapi di Above and Beyond. Setiap target dan kemajuannya pada periode ini dijelaskan pada halaman berikutnya, dilengkapi grafik data sesi.`,
      closing: "Untuk pertanyaan lebih lanjut mengenai laporan ini, silakan menghubungi admin Above and Beyond.",
      signer: me.full_name, signer_title: "", notes: {},
      target_ids: targets.filter(t => t.kind !== "group" && ["in_acquisition", "mastered"].includes(t.status)).map(t => t.id),
    },
  };
}

// Server copy of a report, sent whole each time (idempotent: safe to retry).
const pushReport = v => run(supabase.from("reports").upsert({
  ...pick(v), title: (v.title || "").trim() || "Untitled report", updated_at: new Date().toISOString(),
}).select("id"));

const SYNC_TEXT = {
  synced: "Saved",
  pending: "Saved on this device, sending",
  sending: "Saved on this device, sending",
  offline: "Saved on this device, waiting for signal",
};

export default function ReportEditor({ clientId, reportId, me, startPreview }) {
  const key = draftKey("report", reportId);
  const state = useLoad(async () => {
    const local = readDraft(key);
    let snap, server = null, offlineOpen = false;
    try {
      const [client, targets, curricula, staff, links, rows] = await Promise.all([
        run(supabase.from("clients").select("*").eq("id", clientId).single()),
        run(supabase.from("targets").select("*").eq("client_id", clientId)),
        run(supabase.from("curricula").select("*").order("name")),
        run(supabase.from("staff").select("id,full_name").order("full_name")),
        run(supabase.from("client_staff").select("staff_id").eq("client_id", clientId)),
        run(supabase.from("reports").select("*").eq("id", reportId)),
      ]);
      snap = { client, targets, curricula, therapists: staff.filter(s => links.some(l => l.staff_id === s.id)).map(s => s.full_name) };
      server = rows[0] || null;
    } catch (e) {
      if (!local?.snap) throw new Error("No signal, and this report has never been opened on this device.");
      snap = local.snap; offlineOpen = true;
    }
    const unsent = !!local?.dirty;
    const value = unsent ? local.value : server ? pick(server) : local ? local.value : blankReport(reportId, snap.client, snap.targets, me);
    const dirty = unsent || !server;
    writeDraft(key, { snap, client_id: clientId, value, dirty, saved_at: local?.saved_at || new Date().toISOString() });
    return { snap, value, dirty, recovered: unsent && !!server, offlineOpen };
  }, [clientId, reportId]);

  return <Loader state={state}>{d => <Editor key={reportId} d={d} draftKeyName={key} clientId={clientId} startPreview={startPreview} />}</Loader>;
}

function Editor({ d, draftKeyName, clientId, startPreview }) {
  const [preview, setPreview] = useState(!!startPreview);
  const { client, targets, curricula, therapists } = d.snap;
  const [v, setV] = useState(d.value);
  const [sync, setSync] = useState(d.dirty ? "pending" : "synced");
  const [active, setActive] = useState("cover");
  const [hist, setHist] = useState({ data: null, error: "" });
  const lf = useRef(null);
  const { busy, error, act } = useAction();

  useEffect(() => {
    const q = new LocalFirst({ key: draftKeyName, value: d.value, dirty: d.dirty, extra: { snap: d.snap, client_id: clientId }, push: pushReport, onStatus: setSync });
    lf.current = q;
    const retry = () => { if (q.status !== "synced") q.flush(); };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => { q.flush(); q.destroy(); window.removeEventListener("online", retry); document.removeEventListener("visibilitychange", retry); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Every edit goes to the device first; the screen never waits for the server.
  const edit = fn => setV(prev => { const next = fn(prev); lf.current?.set(next); return next; });
  const set = (k, val) => edit(p => ({ ...p, [k]: val }));
  const body = (k, val) => edit(p => ({ ...p, body: { ...p.body, [k]: val } }));

  const ids = v.body.target_ids || [];
  const byId = Object.fromEntries(targets.map(t => [t.id, t]));
  const cur = Object.fromEntries(curricula.map(c => [c.id, c]));
  const included = ids.map(id => byId[id]).filter(Boolean);
  const excluded = targets.filter(t => t.kind !== "group" && !ids.includes(t.id) && t.status !== "discontinued");
  const notes = v.body.notes || {};
  const badDates = v.date_from > v.date_to;

  const allIds = targets.map(t => t.id).join(",");
  useEffect(() => {
    if (badDates || !allIds) { setHist({ data: {}, error: "" }); return; }
    let live = true;
    setHist(h => ({ ...h, error: "" }));
    loadHistory(allIds.split(","), { from: v.date_from, to: v.date_to }).then(
      data => live && setHist({ data, error: "" }),
      () => live && setHist(h => ({ data: h.data, error: "Session data could not be loaded because of the signal. You can still write notes." })));
    return () => { live = false; };
  }, [v.date_from, v.date_to, allIds, badDates]);

  const toggle = id => body("target_ids", ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
  const move = (id, by) => { const i = ids.indexOf(id), j = i + by; if (i < 0 || j < 0 || j >= ids.length) return; const a = [...ids]; [a[i], a[j]] = [a[j], a[i]]; body("target_ids", a); };

  const sections = [{ k: "cover", label: "Title and period" }, { k: "intro", label: "Opening", filled: !!(v.body.intro || "").trim() },
    ...included.map(t => ({ k: t.id, label: t.title, target: t, filled: !!(notes[t.id] || "").trim() })),
    ...excluded.map(t => ({ k: t.id, label: t.title, target: t, off: true })),
    { k: "closing", label: "Closing and signature", filled: !!(v.body.closing || "").trim() }];
  const idx = Math.max(0, sections.findIndex(s => s.k === active));
  const sec = sections[idx];
  const t = sec.target;

  const download = () => act(async () => {
    const chosen = included, tids = chosen.map(x => x.id);
    const [history, lineRows, logoBuf, { buildReportBlob }] = await Promise.all([
      loadHistory(tids, { from: v.date_from, to: v.date_to }),
      tids.length ? run(supabase.from("phase_lines").select("*").in("target_id", tids)) : [],
      fetch(logoUrl).then(r => r.arrayBuffer()),
      import("../lib/reportDocx.js"),
    ]).catch(() => { throw new Error("The Word file needs a signal to fetch session data. Your writing is safe on this device; try again when the signal is back."); });
    const lines = {};
    lineRows.forEach(l => (lines[l.target_id] ||= []).push(l));
    const blob = await buildReportBlob({ client, report: v, targets: chosen, history, lines, curricula, therapistNames: therapists, logo: new Uint8Array(logoBuf) });
    downloadBlob(blob, `${(v.title || "Reports").replace(/[^\w\-]+/g, "_")}.docx`);
  });
  const publish = () => edit(p => (p.status === "published" ? { ...p, status: "draft", published_at: null } : { ...p, status: "published", published_at: new Date().toISOString() }));

  const entries = t ? hist.data?.[t.id] || [] : [];
  const last = entries.at(-1);

  return (
    <div className="sess">
      <div className="sess-top">
        <button className="btn sm" onClick={() => go(`/clients/${clientId}/reports`)}>Back to client</button>
        <div className="grow"><b>{v.title || "Untitled report"}</b>
          <div className="sub" role="status">{client.full_name}, {v.status === "published" ? "Published" : "Draft"}, <span className={"sync " + sync}>{SYNC_TEXT[sync]}</span></div></div>
        <button className="btn sm" onClick={() => setPreview(true)}>Preview PDF</button>
        <button className="btn sm" disabled={busy} onClick={download}>{busy ? "Processing" : "Download Word"}</button>
        <button className="btn gold" onClick={publish}>{v.status === "published" ? "Return to draft" : "Publish"}</button>
      </div>
      {preview && <ReportPreview client={client} report={v} targets={included} history={hist.data} curricula={curricula} therapists={therapists}
        onClose={() => { setPreview(false); if (startPreview) go(`/clients/${clientId}/reports`); }} />}
      {error && <div className="err" style={{ margin: 12 }}>{error}</div>}
      {d.recovered && <div className="info" style={{ margin: 12 }}>Unsent writing was restored from this device.</div>}
      {d.offlineOpen && <div className="info" style={{ margin: 12 }}>No signal right now. You can keep writing, and the report is sent automatically when the signal is back.</div>}
      {lf.current && !lf.current.stored && <div className="err" style={{ margin: 12 }}>This device's storage is full or blocked, so your writing is only safe while this page stays open and there is a signal.</div>}
      <div className="sess-body">
        <nav className="rail" aria-label="Report sections">{sections.map((s, i) => (
          <button key={s.k} className={"rail-item" + (i === idx ? " on" : "") + (s.off ? " out" : "")} onClick={() => setActive(s.k)}>
            <span className={"mark" + (s.filled ? " hit" : "")} />
            <span><b>{s.label}</b><span className="res">{s.off ? "Not included" : s.target ? (s.filled ? "Notes filled in" : "No notes yet") : s.k === "cover" ? `${fmtDate(v.date_from)} to ${fmtDate(v.date_to)}` : s.filled ? "Filled in" : "Empty"}</span></span>
          </button>))}</nav>
        <section className="focus report" key={sec.k}>
          {sec.k === "cover" && <>
            <h1>Title and period</h1>
            <Field label="Report title"><input value={v.title || ""} onChange={e => set("title", e.target.value)} /></Field>
            <div className="grid2">
              <Field label="Period start"><input type="date" value={v.date_from || ""} onChange={e => set("date_from", e.target.value)} /></Field>
              <Field label="Period end"><input type="date" value={v.date_to || ""} onChange={e => set("date_to", e.target.value)} /></Field>
            </div>
            {badDates && <div className="err">The start date must be before the end date.</div>}
            <div className="small muted">The report contains {included.length} targets, one page per target with a chart of session data for this period. Choose a target from the section list to write a note or leave it out of the report.</div>
          </>}
          {sec.k === "intro" && <>
            <h1>Opening</h1>
            <textarea className="input long" aria-label="Opening" value={v.body.intro || ""} onChange={e => body("intro", e.target.value)} />
          </>}
          {t && <>
            <div>
              <div className="row small muted" style={{ gap: 6 }}><span className="cdot" style={{ background: cur[t.curriculum_id]?.color || "#C3CCD8" }} />{cur[t.curriculum_id]?.name || "No curriculum"}, {METHODS[t.method]}</div>
              <h1>{t.title}</h1>
              <div className="row small muted" style={{ gap: 8 }}><StatusPill status={t.status} />Criteria: {goalText(t)}</div>
            </div>
            <div className="row">
              <label className="switch"><input type="checkbox" checked={!sec.off} onChange={() => toggle(t.id)} />Include in report</label>
              {!sec.off && <>
                <button className="btn sm" disabled={ids.indexOf(t.id) === 0} onClick={() => move(t.id, -1)}>Move up</button>
                <button className="btn sm" disabled={ids.indexOf(t.id) === ids.length - 1} onClick={() => move(t.id, 1)}>Move down</button>
              </>}
            </div>
            {!sec.off && <>
              {hist.error && <div className="info">{hist.error}</div>}
              {entries.length > 0 && <>
                <div className="chart" dangerouslySetInnerHTML={{ __html: chartSvg(targetChart(t, entries, [])) }} />
                <div className="small muted">Recorded in {entries.length} sessions, criteria met in {entries.filter(e => e.success).length} sessions. Last session ({fmtDate(last.date)}): {metric(t, last.data).display}.</div>
              </>}
              {hist.data && !entries.length && <div className="small muted">No session data for this target in the report period.</div>}
              <Field label="Notes for parents">
                <textarea className="long" value={notes[t.id] || ""} onChange={e => body("notes", { ...notes, [t.id]: e.target.value })}
                  placeholder="Progress in this period, examples seen in sessions, and suggestions for practice at home" /></Field>
            </>}
          </>}
          {sec.k === "closing" && <>
            <h1>Closing and signature</h1>
            <textarea className="input long" aria-label="Closing" value={v.body.closing || ""} onChange={e => body("closing", e.target.value)} />
            <div className="grid2">
              <Field label="Signed by"><input value={v.body.signer || ""} onChange={e => body("signer", e.target.value)} /></Field>
              <Field label="Degree or position"><input value={v.body.signer_title || ""} onChange={e => body("signer_title", e.target.value)} placeholder="e.g. S.Psi., Psychologist" /></Field>
            </div>
          </>}
          <div className="focus-nav">
            <button className="btn" disabled={idx === 0} onClick={() => setActive(sections[idx - 1].k)}>Previous</button>
            <button className="btn primary" disabled={idx >= sections.length - 1} onClick={() => setActive(sections[idx + 1].k)}>Next</button>
          </div>
        </section>
      </div>
    </div>
  );
}
