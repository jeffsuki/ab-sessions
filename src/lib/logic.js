// Pure clinical logic: data collection methods, per-session metrics, goal checks,
// recommendation rules and maintenance scheduling. No React, no network — this
// file is unit-tested in tests/logic.test.mjs.

export const METHODS = {
  prompting: "Prompting",
  trial: "Trial-by-Trial",
  percentage: "Percentage",
  frequency: "Frequency",
  duration: "Duration",
  latency: "Latency",
  interval: "Partial Interval Recording",
  probe: "Cold Probe",
};

export const STATUSES = {
  pending: { label: "Pending", color: "#55657A", bg: "#EAEFF5" },
  in_acquisition: { label: "In acquisition", color: "#1B5E97", bg: "#E6F1FA" },
  paused: { label: "Paused", color: "#A2540A", bg: "#FDEBD8" },
  mastered: { label: "Mastered", color: "#3F7613", bg: "#EDF7DF" },
  discontinued: { label: "Discontinued", color: "#9B2C2C", bg: "#FDECEC" },
};
export const STATUS_ORDER = ["in_acquisition", "pending", "paused", "mastered", "discontinued"];

// Blüm's four statuses plus Assessment only (assessed, no therapy). on_hold is kept only so older records still show a label.
export const CLIENT_STATUSES = { active: "Active", at_risk: "At risk of discharge", pending: "Pending", assessment_only: "Assessment only", discharged: "Discharged" };
// Left navigation of the client list, in the order the centre works through them.
export const CLIENT_SECTIONS = { active: "Active clients", at_risk: "At risk of discharge", pending: "Pending", assessment_only: "Assessment only", discharged: "Discharged clients" };
export const CLIENT_STATUS_LEGACY = { on_hold: "On hold" };
export const clientStatusLabel = s => CLIENT_STATUSES[s] || CLIENT_STATUS_LEGACY[s] || s;
export const CLIENT_STATUS_COLORS = { active: ["#3F7613", "#EDF7DF"], pending: ["#4A5A6E", "#E9EEF4"], at_risk: ["#B4530A", "#FDEBD8"], discharged: ["#B4234B", "#FCE4EC"], assessment_only: ["#1B6DB2", "#E3EEF9"], on_hold: ["#4A5A6E", "#E9EEF4"] };

export function defaultConfig(method) {
  switch (method) {
    case "prompting": return { goal_code: "Id", min_count: 5 };
    case "trial":
    case "percentage": return { goal_pct: 80, min_trials: 10 };
    case "frequency": return { direction: "decrease", goal_count: 0 };
    case "duration": return { direction: "increase", goal_seconds: 60 };
    case "latency": return { direction: "decrease", goal_seconds: 5 };
    case "interval": return { direction: "decrease", goal_pct: 20, interval_count: 10, interval_seconds: 30 };
    default: return {};
  }
}

export function emptyData(method, config = {}) {
  switch (method) {
    case "prompting": return { counts: {} };
    case "trial": return { trials: [] };
    case "percentage": return { correct: 0, incorrect: 0 };
    case "frequency": return { count: 0, touched: false };
    case "duration": return { episodes: [] };
    case "latency": return { latencies: [] };
    case "interval": return { intervals: Array(Number(config.interval_count) || 10).fill(null) };
    case "probe": return { result: null };
    default: return {};
  }
}

const sum = a => a.reduce((s, n) => s + (Number(n) || 0), 0);
const round1 = n => Math.round(n * 10) / 10;
const meets = (value, goal, direction) => (direction === "decrease" ? value <= goal : value >= goal);

export function fmtSeconds(s) {
  s = Math.round(Number(s) || 0);
  const m = Math.floor(s / 60), r = s % 60;
  return m ? `${m}m ${String(r).padStart(2, "0")}s` : `${r}s`;
}

// Headline metric for one target in one session.
// Returns { hasData, value, display, success }.
export function metric(target, data) {
  const c = { ...defaultConfig(target.method), ...(target.config || {}) };
  const d = data || {};
  if (d.mode === "maintenance") {
    const p = (d.probes || []).filter(v => v === true || v === false), yes = p.filter(Boolean).length;
    return { hasData: p.length > 0, value: p.length ? round1((yes / MAINT_PROBES) * 100) : 0, display: `${yes} of ${MAINT_PROBES} probes correct`, success: p.length >= MAINT_PROBES && yes === p.length };
  }
  switch (target.method) {
    case "prompting": {
      const counts = d.counts || {};
      const total = sum(Object.values(counts));
      const value = Number(counts[c.goal_code]) || 0;
      return { hasData: total > 0, value, display: `${value}× ${c.goal_code} (of ${total})`, success: value >= Number(c.min_count) };
    }
    case "trial":
    case "percentage": {
      const correct = target.method === "trial" ? (d.trials || []).filter(t => t === "+").length : Number(d.correct) || 0;
      const total = target.method === "trial" ? (d.trials || []).length : correct + (Number(d.incorrect) || 0);
      const value = total ? round1((correct / total) * 100) : 0;
      return { hasData: total > 0, value, display: `${value}% (${correct}/${total})`, success: total >= Number(c.min_trials) && value >= Number(c.goal_pct) };
    }
    case "frequency": {
      const value = Number(d.count) || 0;
      return { hasData: !!d.touched || value > 0, value, display: `${value}×`, success: meets(value, Number(c.goal_count), c.direction) };
    }
    case "duration": {
      const eps = d.episodes || [];
      const value = sum(eps);
      return { hasData: eps.length > 0, value, display: `${fmtSeconds(value)} (${eps.length} episode)`, success: meets(value, Number(c.goal_seconds), c.direction) };
    }
    case "latency": {
      const l = d.latencies || [];
      const value = l.length ? round1(sum(l) / l.length) : 0;
      return { hasData: l.length > 0, value, display: `average ${fmtSeconds(value)} (${l.length} trials)`, success: meets(value, Number(c.goal_seconds), c.direction) };
    }
    case "interval": {
      const scored = (d.intervals || []).filter(v => v !== null && v !== undefined);
      const hits = scored.filter(Boolean).length;
      const value = scored.length ? round1((hits / scored.length) * 100) : 0;
      return { hasData: scored.length > 0, value, display: `${value}% interval (${hits}/${scored.length})`, success: meets(value, Number(c.goal_pct), c.direction) };
    }
    case "probe": {
      const yes = d.result === "yes";
      return { hasData: d.result === "yes" || d.result === "no", value: yes ? 1 : 0, display: yes ? "Yes" : "No", success: yes };
    }
    default:
      return { hasData: false, value: 0, display: "-", success: false };
  }
}

function goalTextRaw(target) {
  const c = { ...defaultConfig(target.method), ...(target.config || {}) };
  const dir = c.direction === "decrease" ? "at most" : "at least";
  switch (target.method) {
    case "prompting": return `At least ${c.min_count}× prompt ${c.goal_code} per session`;
    case "trial":
    case "percentage": return `At least ${c.goal_pct}% correct, from at least ${c.min_trials} trials`;
    case "frequency": return `${dir} ${c.goal_count}× per session`;
    case "duration": return `Total ${dir} ${fmtSeconds(c.goal_seconds)} per session`;
    case "latency": return `Average ${dir} ${fmtSeconds(c.goal_seconds)}`;
    case "interval": return `${dir} ${c.goal_pct}% of intervals (${c.interval_count} × ${c.interval_seconds} sec)`;
    case "probe": return "Correct response on the first trial";
    default: return "-";
  }
}

export function goalText(target) {
  const t = goalTextRaw(target);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function unitLabel(method) {
  return { prompting: "Count", trial: "% correct", percentage: "% correct", frequency: "Frequency", duration: "Seconds", latency: "Seconds", interval: "% interval", probe: "Ya = 1" }[method] || "";
}

// history: recorded entries for one target, oldest first, each { success, date }.
// Only sessions on/after the target's (re)introduction count toward mastery.
export function meetsMasteryRule(target, history) {
  if (target.rec_rule === "off") return false;
  const n = Math.max(1, Number(target.rec_count) || 1);
  const since = target.reintroduced_at || target.introduced_at || null;
  const h = history.filter(e => !since || e.date >= since);
  if (target.rec_rule === "total") return h.filter(e => e.success).length >= n;
  return h.length >= n && h.slice(-n).every(e => e.success);
}

// What to recommend after a session for one recorded entry. Returns a kind or null.
export function recommendationFor(target, history, entrySuccess) {
  if (target.status === "in_acquisition" && meetsMasteryRule(target, history)) return "mastered";
  if (target.status === "mastered" && target.maintenance?.enabled && entrySuccess === false) return "maintenance_failed";
  return null;
}

export const REC_KINDS = {
  mastered: { from: "in_acquisition", to: "mastered", label: "Mastery reached" },
  maintenance_failed: { from: "mastered", to: "in_acquisition", label: "Maintenance failed" },
  next_target: { from: "pending", to: "in_acquisition", label: "Next target" },
};

export function addDays(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// A mastered target is due for a maintenance check when the interval has passed
// since it was last recorded (or since mastery, if never re-checked).
export function maintenanceDue(target, lastRecordedDate, today) {
  const m = target.maintenance || {};
  if (target.status !== "mastered" || !m.enabled) return false;
  if (m.done) return false;
  if (m.next_due) return m.next_due <= today;
  const base = [lastRecordedDate, target.mastered_at].filter(Boolean).sort().pop();
  if (!base) return true;
  const days = (Number(m.every) || 1) * ({ day: 1, week: 7, month: 30 }[m.unit] || 1);
  return addDays(base, days) <= today;
}

// Dates a status change should stamp on the target.
export function statusPatch(from, to, today) {
  const p = { status: to };
  if (to === "in_acquisition") {
    if (from === "pending") p.introduced_at = today;
    else p.reintroduced_at = today;
  }
  if (to === "paused") p.paused_at = today;
  if (to === "mastered") { p.mastered_at = today; p.maintenance = startMaintenance(today); p.maintained_at = null; }
  if (to === "discontinued") p.discontinued_at = today;
  return p;
}

export const todayStr = () => new Date().toLocaleDateString("en-CA");

export function ageText(dob, today = todayStr()) {
  if (!dob) return "";
  const [y1, m1, d1] = dob.split("-").map(Number), [y2, m2, d2] = today.split("-").map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  if (months < 0) return "";
  const y = Math.floor(months / 12), m = months % 12;
  return y ? `${y}y ${m}mo` : `${m} mo`;
}

export function fmtDate(s) {
  if (!s) return "-";
  const d = new Date(s.length <= 10 ? s + "T00:00:00" : s);
  return isNaN(d) ? s : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

// Cumulative count of mastered targets per month: [{ x: 'YYYY-MM', y }]
export function cumulativeMastered(targets) {
  const months = targets.map(t => t.mastered_at).filter(Boolean).map(d => d.slice(0, 7)).sort();
  const out = [];
  months.forEach(m => {
    const last = out[out.length - 1];
    if (last && last.x === m) last.y += 1;
    else out.push({ x: m, y: (last ? last.y : 0) + 1 });
  });
  return out;
}

// Progress toward the mastery rule: { done, need, recent } where `recent` is the
// last five sessions (true = goal met) since the target was (re)introduced.
export function masteryProgress(target, history) {
  const need = Math.max(1, Number(target.rec_count) || 1);
  const since = target.reintroduced_at || target.introduced_at || null;
  const h = history.filter(e => !since || e.date >= since);
  let done = 0;
  if (target.rec_rule === "total") done = h.filter(e => e.success).length;
  else for (let i = h.length - 1; i >= 0 && h[i].success; i--) done++;
  return { done: Math.min(done, need), need, recent: h.slice(-5).map(e => !!e.success) };
}

// Supervisors and admins manage the clinical library and priority programs.
// Who may open a client: assessment-only children are for supervisors and admins; a discharged child's file is also open to
// therapists who ran at least one session with that child (everyone can still see the discharged list).
export const canOpenClient = (me, client, myClientIds = []) => {
  if (isSpv(me)) return true;
  if (client.status === "assessment_only") return false;
  if (client.status === "discharged") return myClientIds.includes(client.id);
  return true;
};
export const ROLES = { therapist: "Therapist", assessor: "Assessor", supervisor: "Supervisor", admin: "Admin" };
// Assessors have the same access as supervisors.
export const isSpv = me => !!me && ["assessor", "supervisor", "admin"].includes(me.role);
// Targets that take data (a group row is only a container for its items).
export const isItem = t => t.kind !== "group";

// ── Binder rules ────────────────────────────────────────────────────────────
// Maintenance (binder Part 3): each check is three probes and must be 100%. A pass
// moves the target down the schedule; three monthly passes make it "maintained".
// A miss re-opens the target.
export const MAINT_PROBES = 3;
export const MAINT_STEPS = [
  { label: "Twice a week", days: 3 }, { label: "Once a week", days: 7 }, { label: "Every 2 weeks", days: 14 },
  { label: "Monthly (1/3)", days: 30 }, { label: "Monthly (2/3)", days: 30 }, { label: "Monthly (3/3)", days: 30 },
];
export const startMaintenance = today => ({ enabled: true, step: 0, next_due: addDays(today, MAINT_STEPS[0].days) });
export const maintenanceLabel = m => (!m?.enabled ? "Inactive" : m.done ? "Maintained" : MAINT_STEPS[m.step ?? 0]?.label || MAINT_STEPS[0].label);
// Result of one maintenance check: { maintenance, maintained, reopen, next }.
export function advanceMaintenance(m, pass, today) {
  const step = m?.step ?? 0;
  if (!pass) return { maintenance: { ...m, enabled: true, step, last_result: "fail", last_date: today }, maintained: false, reopen: true, next: "Re-open target" };
  if (step >= MAINT_STEPS.length - 1) return { maintenance: { enabled: true, step, done: true, next_due: null, last_result: "pass", last_date: today }, maintained: true, reopen: false, next: "Maintained" };
  const to = step + 1;
  return { maintenance: { enabled: true, step: to, next_due: addDays(today, MAINT_STEPS[to].days), last_result: "pass", last_date: today }, maintained: false, reopen: false, next: `Move to ${MAINT_STEPS[to].label}` };
}

// Probe (binder Part 5): an item is known only if all three trials are Yes.
export const probeItemPass = it => (it.trials || []).length >= 3 && (it.trials || []).slice(0, 3).every(v => v === true);
export const probeItemDone = it => (it.trials || []).slice(0, 3).filter(v => v === true || v === false).length >= 3;
// "open" until every item has three trials; then PROBE-OUT if all known, else PROBE-IN.
export function probeStatus(items) {
  if (!items?.length || !items.every(probeItemDone)) return items?.some(it => (it.trials || []).some(v => v === false)) ? "probe_in" : "open";
  return items.every(probeItemPass) ? "probe_out" : "probe_in";
}
export const PROBE_STATUS = { open: { label: "Not finished", color: "#55657A", bg: "#EAEFF5" }, probe_in: { label: "PROBE-IN", color: "#A2540A", bg: "#FDEBD8" }, probe_out: { label: "PROBE-OUT", color: "#3F7613", bg: "#EDF7DF" } };

// Quarters (binder Part 1 is made per quarter).
export const quarterOf = d => ({ year: Number(d.slice(0, 4)), q: Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1 });
export function quarterRange(year, q) {
  const m = (q - 1) * 3 + 1, pad = x => String(x).padStart(2, "0");
  const end = new Date(Date.UTC(year, m + 2, 0)).toISOString().slice(0, 10);
  return { from: `${year}-${pad(m)}-01`, to: end };
}
// A target belongs in a quarter's program if it was worked on or planned during it.
export function inQuarter(t, { from, to }) {
  const start = t.introduced_at || (t.expected_month ? t.expected_month : null);
  const end = t.mastered_at || t.discontinued_at || null;
  if (!start) return !end || end >= from;          // not started yet: still on the plan
  return start <= to && (!end || end >= from);
}
export const monthName = d => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : "");
export const PROMPT_HIERARCHIES = ["Most to least", "Least to most", "Time delay", "Errorless", "Graduated guidance"];

// "Menunjuk benda ..." -> "Jojo akan menunjuk benda ..."
export function personalize(name, text) {
  const t = String(text || "").trim();
  return t ? `${name} akan ${t.charAt(0).toLowerCase()}${t.slice(1)}` : "";
}
// Caregiver training (binder Part 4): every 2 weeks in the first month of therapy, then once a quarter.
export function caregiverDue(dateAdmitted, lastTraining, today) {
  const isNew = dateAdmitted && addDays(dateAdmitted, 30) >= today;
  const every = isNew ? 14 : 91;
  const base = lastTraining || dateAdmitted;
  if (!base) return { due: true, every, isNew: false };
  return { due: addDays(base, every) <= today, every, isNew: !!isNew, next: addDays(base, every) };
}

// ── Prompt symbols, the same colours and shapes Blüm uses ──────────────────────
// light = pale fill with a coloured outline (Gesture, Verbal, Visual).
export const PROMPT_STYLE = {
  FP: { color: "#FF4447", shape: "square" }, PP: { color: "#F4D430", shape: "triangle" }, M: { color: "#2AB1A8", shape: "circle" },
  G: { color: "#FF4447", shape: "square", light: true }, Ve: { color: "#F4D430", shape: "triangle", light: true }, Vi: { color: "#2AB1A8", shape: "circle", light: true },
  Ic: { color: "#E4E4E4", shape: "square", ink: "#4A5568" }, Id: { color: "#6750A4", shape: "diamond" },
  "+": { color: "#2AB1A8", shape: "circle" }, "-": { color: "#E4E4E4", shape: "square", ink: "#4A5568" }, P: { color: "#F4D430", shape: "triangle" },
};
export const promptStyle = (code, fallback) => PROMPT_STYLE[code] || { color: fallback || "#8896A8", shape: "circle" };
// Colour of a filled cell or button for a code, and the text colour that reads on it.
export const promptFill = (code, fallback) => { const p = promptStyle(code, fallback); return { bg: p.light ? p.color + "55" : p.color, ink: p.ink || (p.light || p.shape === "triangle" ? "#3A3320" : "#fff"), line: p.color }; };

// One session record as countable columns, so every method can be shown as a frequency or a percentage.
// Returns [{ code, name, n }] or null for methods that are a single measurement (frequency, duration, latency).
export function recordColumns(target) {
  switch (target.method) {
    case "prompting": return (target.prompt_codes || []).map(p => ({ code: p.code, name: p.name, color: p.color }));
    case "trial": return [{ code: "+", name: "Correct" }, { code: "P", name: "With prompt" }, { code: "-", name: "Incorrect" }];
    case "percentage": case "probe": return [{ code: "+", name: "Correct" }, { code: "-", name: "Incorrect" }];
    case "interval": return [{ code: "+", name: "Occurred" }, { code: "-", name: "Did not occur" }];
    default: return null;
  }
}
export function recordCounts(target, data) {
  const d = data || {};
  if (d.mode === "maintenance") { const p = (d.probes || []); return { "+": p.filter(v => v === true).length, "-": p.filter(v => v === false).length }; }
  switch (target.method) {
    case "prompting": return Object.fromEntries((target.prompt_codes || []).map(p => [p.code, Number(d.counts?.[p.code]) || 0]));
    case "trial": { const t = d.trials || []; return { "+": t.filter(x => x === "+").length, P: t.filter(x => x === "p").length, "-": t.filter(x => x === "-").length }; }
    case "percentage": return { "+": Number(d.correct) || 0, "-": Number(d.incorrect) || 0 };
    case "probe": return { "+": d.result === "yes" ? 1 : 0, "-": d.result === "no" ? 1 : 0 };
    case "interval": { const iv = (d.intervals || []).filter(v => v !== null && v !== undefined); return { "+": iv.filter(Boolean).length, "-": iv.filter(v => !v).length }; }
    default: return null;
  }
}
// The reverse: rebuild an entry's data from edited counts (used when a session record is corrected afterwards).
export function dataFromCounts(target, data, counts) {
  const d = data || {}, n = k => Math.max(0, Math.round(Number(counts[k]) || 0));
  if (d.mode === "maintenance") return { ...d, probes: [...Array(n("+")).fill(true), ...Array(n("-")).fill(false)].slice(0, MAINT_PROBES) };
  switch (target.method) {
    case "prompting": { const c = Object.fromEntries((target.prompt_codes || []).map(p => [p.code, n(p.code)])); return { ...d, counts: c, seq: Object.entries(c).flatMap(([k, v]) => Array(v).fill(k)) }; }
    case "trial": return { ...d, trials: [...Array(n("+")).fill("+"), ...Array(n("P")).fill("p"), ...Array(n("-")).fill("-")] };
    case "percentage": return { ...d, correct: n("+"), incorrect: n("-"), seq: [...Array(n("+")).fill("correct"), ...Array(n("-")).fill("incorrect")] };
    case "probe": return { ...d, result: n("+") ? "yes" : n("-") ? "no" : null };
    case "interval": return { ...d, intervals: [...Array(n("+")).fill(true), ...Array(n("-")).fill(false)] };
    default: return d;
  }
}

// ── Maintenance checks in a session ─────────────────────────────────────────────
export const MAINT_SKIP_REASONS = ["No time left", "Child unwell or not cooperating", "Materials not available", "Other"];
const dayGap = (a, b) => Math.round((new Date(a + "T00:00:00Z") - new Date(b + "T00:00:00Z")) / 86400000);
// "Due today", "3 days overdue", or "Extra check" when it was added before its date.
export function maintenanceDueText(m, today) {
  if (!m?.next_due) return "Due";
  const d = dayGap(today, m.next_due);
  return d === 0 ? "Due today" : d > 0 ? `${d} day${d === 1 ? "" : "s"} overdue` : `Extra check, due ${fmtDate(m.next_due)}`;
}
// What ending the session will do with a maintenance check, in plain words.
export function maintenanceOutcome(m, pass, today) {
  const r = advanceMaintenance(m, pass, today);
  if (!pass) return "Failed: the supervisor is asked whether to re-open the target";
  if (r.maintained) return "Passed: maintained, no more checks";
  return `Passed: next check ${fmtDate(r.maintenance.next_due)} (${MAINT_STEPS[r.maintenance.step].label.toLowerCase()})`;
}

// ── Probe passed ───────────────────────────────────────────────────────────────
// A target whose probe was all correct can be closed as "[PROBE OUT] Mastered": no teaching, no maintenance checks.
export const probePassed = probe => !!probe && probeStatus(probe.items) === "probe_out";
export const isProbeOut = t => t?.status === "mastered" && !!t.maintenance?.probe_out;
export const targetStatusLabel = t => STATUSES[t.status]?.label || t.status;
// The probe status is separate from the target status:
//   pending = not tested yet, in = the probe failed (needs teaching), out = the probe passed (mastered, no maintenance).
export const PROBE_STATE = { pending: { label: "Probe pending", color: "#55657A", bg: "#EAEFF5" }, in: { label: "Probe in", color: "#A2540A", bg: "#FDEBD8" }, out: { label: "Probe out", color: "#3F7613", bg: "#EDF7DF" } };
// probe = the target's own probe; groupProbe = the probe of the group it belongs to (its items were probed there by name).
export function probeState(target, probe, groupProbe) {
  if (target?.maintenance?.probe_out) return "out";
  if (probe) { const st = probeStatus(probe.items); return st === "probe_out" ? "out" : st === "probe_in" ? "in" : "pending"; }
  const item = groupProbe?.items?.find(it => it.label === target?.title);
  if (item && probeItemDone(item)) return probeItemPass(item) ? "out" : "in";
  return "pending";
}
// statusPatch, aware of a passed probe.
export function statusPatchFor(target, to, today, passed) {
  const p = statusPatch(target.status, to, today);
  if (to === "mastered" && passed) { p.maintenance = { enabled: false, probe_out: true }; }
  return p;
}

// ── Near-duplicate titles in the databank ──────────────────────────────────────
// Compared without [TAGS], capitals, punctuation, word order and common word endings, and forgiving one typo per word.
const stem = w => (w.length > 5 && w.endsWith("ing") ? w.slice(0, -3) : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
export const titleWords = t => [...new Set(String(t || "").toLowerCase().replace(/\[[^\]]*\]/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean).map(stem))].sort();
export const titleKey = t => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");     // same rule as the unique index in the database
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }   // two letters swapped = one typo
  return d[a.length][b.length];
}
const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && editDistance(a, b) <= 1);
// 0 to 1. Small filler words do not count against a match.
const FILLER = new Set(["for", "the", "a", "an", "of", "to", "and", "untuk", "dan", "yang", "di", "ke"]);
export function titleSimilarity(a, b) {
  const A = titleWords(a), B = titleWords(b);
  if (!A.length || !B.length) return 0;
  if (A.join(" ") === B.join(" ")) return 1;
  const a2 = A.filter(w => !FILLER.has(w)), b2 = B.filter(w => !FILLER.has(w));
  if (!a2.length || !b2.length) return 0;
  const hit = a2.filter(w => b2.some(x => sameWord(w, x))).length;
  const words = hit / (a2.length + b2.length - hit);
  const sa = a2.join(" "), sb = b2.join(" "), chars = 1 - editDistance(sa, sb) / Math.max(sa.length, sb.length);
  return Math.max(words, chars);
}
// Existing entries that look like the title being typed, best first. score >= 0.8 is "very likely the same".
export function similarTitles(title, rows, { exceptId, min = 0.5, limit = 5 } = {}) {
  if (titleWords(title).join("").length < 3) return [];
  return rows.filter(r => r.id !== exceptId).map(r => ({ ...r, score: titleSimilarity(title, r.title) })).filter(r => r.score >= min).sort((x, y) => y.score - x.score).slice(0, limit);
}
