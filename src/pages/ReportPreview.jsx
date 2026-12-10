// On-screen preview of the progress report as A4 pages, the same content and order as the Word file.
// "Save as PDF" prints exactly these pages (the rest of the app is hidden while printing).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { supabase, run } from "../supabase.js";
import { METHODS, STATUSES, goalText, metric, fmtDate, ageText } from "../lib/logic.js";
import { chartSvg, targetChart } from "../lib/chart.js";
import logoUrl from "../assets/logo.png";

const paras = text => String(text || "").split(/\n+/).filter(Boolean).map((t, i) => <p key={i}>{t}</p>);

function Page({ caption, n, children }) {
  return (
    <div className="rpage">
      <div className="rp-head"><img src={logoUrl} alt="Above & Beyond" /><span>{caption}</span></div>
      <div className="rp-body">{children}</div>
      <div className="rp-foot"><span>Above &amp; Beyond, Child Development Center</span><span>{n}</span></div>
    </div>
  );
}
const Bar = () => <div className="rp-bar"><i /><i /></div>;

export default function ReportPreview({ client, report, targets, history, curricula, therapists, onClose }) {
  const [lines, setLines] = useState({});
  const [zoom, setZoom] = useState(1);
  const ids = targets.map(t => t.id).join(",");
  useEffect(() => {
    if (!ids) return;
    run(supabase.from("phase_lines").select("*").in("target_id", ids.split(","))).then(rows => { const m = {}; rows.forEach(l => (m[l.target_id] ||= []).push(l)); setLines(m); }).catch(() => {});
  }, [ids]);
  useEffect(() => {
    const fit = () => setZoom(Math.min(1, (window.innerWidth - 24) / 794));
    fit(); window.addEventListener("resize", fit);
    document.body.classList.add("rp-open");
    const esc = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("resize", fit); window.removeEventListener("keydown", esc); document.body.classList.remove("rp-open"); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const body = report.body || {}, period = `${fmtDate(report.date_from)} – ${fmtDate(report.date_to)}`, caption = `Laporan ${period}`;
  const cur = Object.fromEntries(curricula.map(c => [c.id, c]));
  const info = [["Nama anak", client.full_name],
    ["Tanggal lahir", client.date_of_birth ? `${fmtDate(client.date_of_birth)} (${ageText(client.date_of_birth, report.date_to)})` : "-"],
    ["Orang tua", [client.profile?.father, client.profile?.mother].filter(Boolean).join(" & ") || "-"], ["Terapis", therapists.join(", ") || "-"], ["Periode laporan", period]];
  let n = 0;
  return createPortal(
    <div className="rpv" role="dialog" aria-label="Report preview">
      <div className="rpv-bar">
        <b className="grow">Preview: {report.title || "Untitled report"} <span className="small muted">{targets.length + 2} pages, A4</span></b>
        <button className="btn primary" onClick={() => window.print()}>Save as PDF</button>
        <button className="btn" onClick={onClose}>Close preview</button>
      </div>
      <p className="rpv-tip small">Save as PDF opens the print window. Choose "Save as PDF" as the printer.</p>
      <div className="rpv-pages" style={{ zoom }}>
        <Page caption={caption} n={++n}>
          <div className="rp-eyebrow">Laporan perkembangan</div>
          <h1>{report.title}</h1><Bar />
          <table className="rp-info"><tbody>{info.map(([k, val]) => <tr key={k}><th>{k}</th><td>{val}</td></tr>)}</tbody></table>
          {paras(body.intro)}
        </Page>
        {targets.map(t => { const entries = history?.[t.id] || [], hits = entries.filter(e => e.success).length, last = entries.at(-1), note = (body.notes || {})[t.id];
          const pl = (lines[t.id] || []).filter(l => l.line_date >= report.date_from && l.line_date <= report.date_to);
          return (
            <Page key={t.id} caption={caption} n={++n}>
              <div className="rp-eyebrow">{cur[t.curriculum_id]?.name || METHODS[t.method]}</div>
              <h2>{t.title}</h2><Bar />
              {(t.simplified_description || t.clinical_description) && <p>{t.simplified_description || t.clinical_description}</p>}
              <p><b>Kriteria keberhasilan: </b>{goalText(t)}</p>
              <p><b>Status saat ini: </b><b className="rp-blue">{STATUSES[t.status]?.label}</b></p>
              {entries.length ? <>
                <div className="rp-chart" dangerouslySetInnerHTML={{ __html: chartSvg(targetChart(t, entries, pl)) }} />
                <p className="rp-small">Selama periode ini target dicatat pada {entries.length} sesi dan kriteria tercapai pada {hits} sesi. Hasil sesi terakhir ({fmtDate(last.date)}): {metric(t, last.data).display}.</p>
              </> : <p className="rp-small"><i>Belum ada data sesi untuk target ini pada periode laporan.</i></p>}
              {note && note.trim() && <><p style={{ marginTop: 18 }}><b>Catatan terapis</b></p>{paras(note)}</>}
            </Page>); })}
        <Page caption={caption} n={++n}>
          {paras(body.closing)}
          <p style={{ marginTop: 28 }}>Hormat saya,</p>
          <p style={{ marginTop: 44, marginBottom: 0 }}><b>{body.signer || ""}</b></p><p className="rp-small">{body.signer_title || ""}</p>
        </Page>
      </div>
    </div>, document.body);
}
