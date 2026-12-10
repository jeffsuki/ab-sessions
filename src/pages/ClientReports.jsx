import { supabase, run } from "../supabase.js";
import { go, useLoad, Pill, useAction } from "../lib/ui.jsx";
import { fmtDate } from "../lib/logic.js";
import { draftKey, listDrafts, removeDraft, newId } from "../lib/localFirst.js";

// Report list for one client. Reports still waiting to be sent (written while the
// signal was bad) are listed from the device, so they are never invisible.
export default function ClientReports({ ctx }) {
  const clientId = ctx.client.id;
  const state = useLoad(async () => {
    let rows = [], offline = false;
    try { rows = await run(supabase.from("reports").select("*").eq("client_id", clientId).order("created_at", { ascending: false })); }
    catch { offline = true; }
    const unsent = Object.fromEntries(listDrafts("report").filter(d => d.client_id === clientId && d.dirty).map(d => [d.value.id, d]));
    const merged = rows.map(r => (unsent[r.id] ? { ...r, ...unsent[r.id].value, updated_at: unsent[r.id].saved_at, unsent: true } : r));
    Object.values(unsent).forEach(d => { if (!rows.some(r => r.id === d.value.id)) merged.unshift({ ...d.value, updated_at: d.saved_at, unsent: true }); });
    return { rows: merged, offline };
  }, [clientId]);
  const { error, act } = useAction();
  const staff = Object.fromEntries(ctx.staff.map(s => [s.id, s.full_name]));
  const remove = r => { if (window.confirm(`Delete the report "${r.title}"?`)) act(async () => { await run(supabase.from("reports").delete().eq("id", r.id)); removeDraft(draftKey("report", r.id)); await state.reload(); }); };
  return (
    <>
      {error && <div className="err">{error}</div>}
      <div className="row" style={{ marginBottom: 12 }}><button className="btn primary" onClick={() => go(`/report/${clientId}/${newId()}`)}>Write new report</button></div>
      {state.data?.offline && <div className="info">The list could not be loaded from the server because of the signal. Reports saved on this device can still be opened.</div>}
      {state.data && (state.data.rows.length ? (
        <div className="card"><table className="t">
          <thead><tr><th>Reports</th><th>Status</th><th>Period</th><th>Created by</th><th>Updated</th><th /></tr></thead>
          <tbody>{state.data.rows.map(r => (
            <tr key={r.id}><td><b>{r.title}</b></td>
              <td>{r.status === "published" ? <Pill color="#3F7613" bg="#EDF7DF">Published</Pill> : <Pill color="#55657A" bg="#EAEFF5">Draft</Pill>}
                {r.unsent && <> <Pill color="#A2540A" bg="#FDEBD8">Not sent</Pill></>}</td>
              <td>{fmtDate(r.date_from)} – {fmtDate(r.date_to)}</td><td>{staff[r.created_by] || "-"}</td><td>{fmtDate(r.updated_at)}</td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}><button className="btn sm" onClick={() => go(`/report/${clientId}/${r.id}/preview`)}>Preview PDF</button>{" "}
                <button className="btn sm" onClick={() => go(`/report/${clientId}/${r.id}`)}>Open</button>{" "}
                <button className="btn sm danger" onClick={() => remove(r)}>Delete</button></td></tr>))}</tbody>
        </table></div>
      ) : <div className="card muted">No reports for this client yet.</div>)}
    </>
  );
}
