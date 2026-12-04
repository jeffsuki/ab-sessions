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

export const CLIENT_STATUSES = { pending: "Pending", active: "Aktif", on_hold: "Ditunda", discharged: "Selesai" };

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
  switch (target.method) {
    case "prompting": {
      const counts = d.counts || {};
      const total = sum(Object.values(counts));
      const value = Number(counts[c.goal_code]) || 0;
      return { hasData: total > 0, value, display: `${value}× ${c.goal_code} (dari ${total})`, success: value >= Number(c.min_count) };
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
      return { hasData: l.length > 0, value, display: `rata-rata ${fmtSeconds(value)} (${l.length} percobaan)`, success: meets(value, Number(c.goal_seconds), c.direction) };
    }
    case "interval": {
      const scored = (d.intervals || []).filter(v => v !== null && v !== undefined);
      const hits = scored.filter(Boolean).length;
      const value = scored.length ? round1((hits / scored.length) * 100) : 0;
      return { hasData: scored.length > 0, value, display: `${value}% interval (${hits}/${scored.length})`, success: meets(value, Number(c.goal_pct), c.direction) };
    }
    case "probe": {
      const yes = d.result === "yes";
      return { hasData: d.result === "yes" || d.result === "no", value: yes ? 1 : 0, display: yes ? "Ya" : "Tidak", success: yes };
    }
    default:
      return { hasData: false, value: 0, display: "-", success: false };
  }
}

function goalTextRaw(target) {
  const c = { ...defaultConfig(target.method), ...(target.config || {}) };
  const dir = c.direction === "decrease" ? "paling banyak" : "minimal";
  switch (target.method) {
    case "prompting": return `Minimal ${c.min_count}× prompt ${c.goal_code} per sesi`;
    case "trial":
    case "percentage": return `Minimal ${c.goal_pct}% benar, dari minimal ${c.min_trials} percobaan`;
    case "frequency": return `${dir} ${c.goal_count}× per sesi`;
    case "duration": return `Total ${dir} ${fmtSeconds(c.goal_seconds)} per sesi`;
    case "latency": return `Rata-rata ${dir} ${fmtSeconds(c.goal_seconds)}`;
    case "interval": return `${dir} ${c.goal_pct}% interval (${c.interval_count} × ${c.interval_seconds} dtk)`;
    case "probe": return "Respon benar pada percobaan pertama";
    default: return "-";
  }
}

export function goalText(target) {
  const t = goalTextRaw(target);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function unitLabel(method) {
  return { prompting: "Jumlah", trial: "% benar", percentage: "% benar", frequency: "Frekuensi", duration: "Detik", latency: "Detik", interval: "% interval", probe: "Ya = 1" }[method] || "";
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
  mastered: { from: "in_acquisition", to: "mastered", label: "Mastery tercapai" },
  maintenance_failed: { from: "mastered", to: "in_acquisition", label: "Maintenance gagal" },
  next_target: { from: "pending", to: "in_acquisition", label: "Target berikutnya" },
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
  if (to === "mastered") p.mastered_at = today;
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
  return y ? `${y} th ${m} bln` : `${m} bln`;
}

export function fmtDate(s) {
  if (!s) return "-";
  const d = new Date(s.length <= 10 ? s + "T00:00:00" : s);
  return isNaN(d) ? s : d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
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
export const isSpv = me => !!me && (me.role === "supervisor" || me.role === "admin");
// Targets that take data (a group row is only a container for its items).
export const isItem = t => t.kind !== "group";
