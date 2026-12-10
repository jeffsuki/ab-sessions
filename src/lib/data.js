// Data operations shared by several pages.
import { supabase, run } from "../supabase.js";
import { defaultConfig, emptyData, maintenanceDue, metric, recommendationFor, statusPatch, todayStr, REC_KINDS, advanceMaintenance, statusPatchFor, probePassed } from "./logic.js";

// Recorded entries of completed sessions for the given targets, oldest first:
// { [targetId]: [{ id, date, value, success, data, comment, staff_id, session_id }] }
export async function loadHistory(targetIds, { from, to } = {}) {
  if (!targetIds.length) return {};
  let q = supabase.from("session_entries")
    .select("id,target_id,value,success,data,comment,sessions!inner(id,session_date,status,staff_id)")
    .in("target_id", targetIds).eq("recorded", true).eq("sessions.status", "completed");
  if (from) q = q.gte("sessions.session_date", from);
  if (to) q = q.lte("sessions.session_date", to);
  const rows = await run(q);
  const out = {};
  rows.forEach(r => (out[r.target_id] ||= []).push({ id: r.id, date: r.sessions.session_date, value: r.value, success: r.success, data: r.data, comment: r.comment, staff_id: r.sessions.staff_id, session_id: r.sessions.id }));
  Object.values(out).forEach(a => a.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)));
  return out;
}

// Start a session (or resume the open one) and return its id. The board gets
// every in-acquisition target plus mastered targets whose maintenance is due.
export async function startSession(client, targets, me) {
  const open = await run(supabase.from("sessions").select("id").eq("client_id", client.id).eq("status", "in_progress").limit(1));
  if (open.length) return open[0].id;
  const today = todayStr();
  const maint = targets.filter(t => t.kind !== "group" && t.status === "mastered" && t.maintenance?.enabled);
  const hist = await loadHistory(maint.map(t => t.id));
  const picked = targets.filter(t => t.kind !== "group" && t.status === "in_acquisition")
    .concat(maint.filter(t => maintenanceDue(t, hist[t.id]?.at(-1)?.date, today)));
  if (!picked.length) throw new Error("No programs are being taught yet. Open the Program tab and mark In acquisition on the targets to include in the session.");
  // Two therapists pressing Start at the same moment: the database allows one open session per child, the other joins it.
  const made = await supabase.from("sessions").insert({ client_id: client.id, staff_id: me.id, session_date: today }).select().single();
  if (made.error?.code === "23505") { const now = await run(supabase.from("sessions").select("id").eq("client_id", client.id).eq("status", "in_progress").limit(1)); if (now.length) return now[0].id; }
  if (made.error) throw new Error(made.error.message);
  const session = made.data;
  // Mastered targets come in as a maintenance check: three yes/no probes, whatever their method.
  await run(supabase.from("session_entries").insert(picked.map(t => ({ session_id: session.id, target_id: t.id,
    data: t.status === "mastered" ? { mode: "maintenance", probes: [] } : emptyData(t.method, t.config) }))));
  return session.id;
}

// Close a session: score every entry, mark the session completed, then raise
// recommendations. Returns the number of new recommendations.
export async function endSession(session, entries, targetsById) {
  for (const e of entries) {
    const m = metric(targetsById[e.target_id], e.data);
    const recorded = e.recorded && m.hasData;
    await run(supabase.from("session_entries").update({ data: e.data, comment: e.comment || null, recorded, value: recorded ? m.value : null, success: recorded ? m.success : null, updated_at: new Date().toISOString() }).eq("id", e.id));
  }
  await run(supabase.from("sessions").update({ status: "completed", ended_at: new Date().toISOString(), note: session.note || null }).eq("id", session.id));

  // Maintenance checks move the target along the binder schedule; a miss is left for the
  // "re-open" recommendation raised below.
  for (const e of entries) {
    const t = targetsById[e.target_id], m = metric(t, e.data);
    if (e.data?.mode !== "maintenance" || !e.recorded || !m.hasData || t.status !== "mastered") continue;
    const r = advanceMaintenance(t.maintenance, m.success, session.session_date);
    await run(supabase.from("targets").update({ maintenance: r.maintenance, ...(r.maintained ? { maintained_at: session.session_date } : {}) }).eq("id", t.id));
  }

  const ids = entries.map(e => e.target_id);
  const hist = await loadHistory(ids);
  const openRecs = await run(supabase.from("recommendations").select("target_id").eq("client_id", session.client_id).eq("status", "new"));
  const hasOpen = new Set(openRecs.map(r => r.target_id));
  const recs = [];
  ids.forEach(id => {
    const t = targetsById[id], h = hist[id] || [];
    const mine = h.find(x => x.session_id === session.id);
    if (!mine || hasOpen.has(id)) return;
    const kind = recommendationFor(t, h, mine.success);
    if (kind) recs.push({ client_id: session.client_id, target_id: id, session_id: session.id, kind, from_status: REC_KINDS[kind].from, to_status: REC_KINDS[kind].to });
  });
  if (recs.length) await run(supabase.from("recommendations").insert(recs));
  return recs.length;
}

// Accept or ignore a recommendation. Accepting changes the target's status and,
// after a mastery, proposes the next target in the progression chain.
export async function decideRecommendation(rec, accept, targetsById, me) {
  const target = targetsById[rec.target_id];
  if (accept && target && target.status === rec.from_status) {
    // A target whose probe was all correct closes as [PROBE OUT] Mastered, without maintenance checks.
    const probes = rec.to_status === "mastered" ? await run(supabase.from("probes").select("items").eq("target_id", target.id)) : [];
    await run(supabase.from("targets").update(statusPatchFor(target, rec.to_status, todayStr(), probes.some(probePassed))).eq("id", target.id));
    // Binder rule: a failed maintenance check re-opens the target with a marked phase line.
    if (rec.kind === "maintenance_failed") await run(supabase.from("phase_lines").insert({ target_id: target.id, line_date: todayStr(), label: "RE-OPEN TARGET" }));
    const next = rec.kind === "mastered" && target.next_target_id ? targetsById[target.next_target_id] : null;
    if (next && next.status === "pending") {
      await run(supabase.from("recommendations").insert({ client_id: rec.client_id, target_id: next.id, session_id: rec.session_id, kind: "next_target", from_status: "pending", to_status: "in_acquisition" }));
    }
  }
  await run(supabase.from("recommendations").update({ status: accept ? "accepted" : "ignored", decided_by: me.id, decided_at: new Date().toISOString() }).eq("id", rec.id));
}

// The binder program is generated from the priority program: each published goal gets one target,
// waiting as Pending until the therapist probes it or marks it In acquisition.
const syncing = {};
export function syncPriorityTargets(clientId) {
  return (syncing[clientId] ||= doSync(clientId).finally(() => { delete syncing[clientId]; }));
}
async function doSync(clientId) {
  const programs = await run(supabase.from("priority_programs").select("id").eq("client_id", clientId).eq("status", "published"));
  if (!programs.length) return 0;
  const items = await run(supabase.from("priority_items").select("*").in("program_id", programs.map(p => p.id)).order("sort"));
  const have = new Set((await run(supabase.from("targets").select("priority_item_id").eq("client_id", clientId))).map(t => t.priority_item_id).filter(Boolean));
  const missing = items.filter(it => !have.has(it.id));
  if (!missing.length) return 0;
  const ids = [...new Set(missing.map(it => it.databank_target_id).filter(Boolean))];
  const bank = Object.fromEntries((ids.length ? await run(supabase.from("databank_targets").select("*").in("id", ids)) : []).map(b => [b.id, b]));
  const rows = missing.map(it => {
    const b = bank[it.databank_target_id], method = b?.method || "trial";
    return { client_id: clientId, title: b?.title || it.title, curriculum_id: it.curriculum_id || b?.curriculum_id || null, method,
      config: b?.config || defaultConfig(method), prompt_codes: b?.prompt_codes || [], clinical_description: b?.clinical_description || null,
      simplified_description: it.goal, binder_note: it.note || null, priority_item_id: it.id, status: "pending" };
  });
  // Another user opening the same binder at the same moment may have created some already (one target per goal is enforced
  // by the database), so on a clash they are added one by one and the ones that exist are skipped.
  const all = await supabase.from("targets").insert(rows);
  if (all.error?.code === "23505") { for (const r of rows) { const one = await supabase.from("targets").insert(r); if (one.error && one.error.code !== "23505") throw new Error(one.error.message); } }
  else if (all.error) throw new Error(all.error.message);
  return missing.length;
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}
