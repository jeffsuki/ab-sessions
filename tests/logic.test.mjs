import assert from "node:assert/strict";
import { probeState, similarTitles, titleKey, recordCounts, recordColumns, dataFromCounts, probePassed, statusPatchFor, targetStatusLabel, PROMPT_STYLE, canOpenClient, advanceMaintenance, startMaintenance, MAINT_STEPS, probeStatus, quarterOf, quarterRange, inQuarter, personalize, caregiverDue } from "../src/lib/logic.js";
import { metric, meetsMasteryRule, recommendationFor, maintenanceDue, statusPatch, ageText, cumulativeMastered, emptyData, goalText, masteryProgress } from "../src/lib/logic.js";

import { LocalFirst, readDraft } from "../src/lib/localFirst.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };
const pending = [];
const ta = (name, fn) => pending.push(fn().then(() => { n++; console.log("ok -", name); }));

t("prompting: goal code count decides success", () => {
  const target = { method: "prompting", config: { goal_code: "Id", min_count: 5 } };
  assert.equal(metric(target, { counts: { Id: 4, VQ: 6 } }).success, false);
  const m = metric(target, { counts: { Id: 5, FV: 1 } });
  assert.equal(m.success, true); assert.equal(m.value, 5); assert.equal(m.hasData, true);
  assert.equal(metric(target, { counts: {} }).hasData, false);
});

t("trial-by-trial: needs both percentage and minimum trials", () => {
  const target = { method: "trial", config: { goal_pct: 80, min_trials: 10 } };
  assert.equal(metric(target, { trials: ["+", "+", "+", "+"] }).success, false); // 100% but only 4 trials
  const eight = Array(8).fill("+").concat(["-", "p"]);
  const m = metric(target, { trials: eight });
  assert.equal(m.value, 80); assert.equal(m.success, true);
  assert.equal(metric(target, { trials: Array(7).fill("+").concat(["-", "-", "p"]) }).success, false); // 70%
});

t("percentage: tallies", () => {
  const target = { method: "percentage", config: { goal_pct: 80, min_trials: 5 } };
  const m = metric(target, { correct: 9, incorrect: 1 });
  assert.equal(m.value, 90); assert.equal(m.success, true);
  assert.equal(metric(target, { correct: 0, incorrect: 0 }).hasData, false);
});

t("frequency: decrease direction, zero counts as data only when marked", () => {
  const target = { method: "frequency", config: { direction: "decrease", goal_count: 2 } };
  assert.equal(metric(target, { count: 0, touched: false }).hasData, false);
  const zero = metric(target, { count: 0, touched: true });
  assert.equal(zero.hasData, true); assert.equal(zero.success, true);
  assert.equal(metric(target, { count: 3, touched: true }).success, false);
  assert.equal(metric({ method: "frequency", config: { direction: "increase", goal_count: 5 } }, { count: 5 }).success, true);
});

t("duration and latency", () => {
  const dur = metric({ method: "duration", config: { direction: "increase", goal_seconds: 60 } }, { episodes: [30, 45] });
  assert.equal(dur.value, 75); assert.equal(dur.success, true);
  const lat = metric({ method: "latency", config: { direction: "decrease", goal_seconds: 5 } }, { latencies: [4, 8] });
  assert.equal(lat.value, 6); assert.equal(lat.success, false);
});

t("partial interval: unscored intervals are ignored", () => {
  const target = { method: "interval", config: { direction: "decrease", goal_pct: 20, interval_count: 10 } };
  const m = metric(target, { intervals: [true, false, false, false, false, null, null, null, null, null] });
  assert.equal(m.value, 20); assert.equal(m.success, true);
  assert.equal(metric(target, emptyData("interval", target.config)).hasData, false);
});

t("cold probe", () => {
  assert.equal(metric({ method: "probe" }, { result: "yes" }).success, true);
  assert.equal(metric({ method: "probe" }, { result: "no" }).success, false);
  assert.equal(metric({ method: "probe" }, { result: null }).hasData, false);
});

t("mastery rule: consecutive vs total", () => {
  const h = s => s.map((success, i) => ({ success, date: `2026-01-0${i + 1}` }));
  const cons = { rec_rule: "consecutive", rec_count: 2 };
  assert.equal(meetsMasteryRule(cons, h([true, false, true])), false);
  assert.equal(meetsMasteryRule(cons, h([false, true, true])), true);
  assert.equal(meetsMasteryRule(cons, h([true])), false);
  const tot = { rec_rule: "total", rec_count: 2 };
  assert.equal(meetsMasteryRule(tot, h([true, false, true])), true);
  assert.equal(meetsMasteryRule({ rec_rule: "off", rec_count: 1 }, h([true, true])), false);
});

t("mastery rule ignores sessions before reintroduction", () => {
  const target = { rec_rule: "total", rec_count: 2, introduced_at: "2026-01-01", reintroduced_at: "2026-03-01" };
  const history = [{ success: true, date: "2026-01-05" }, { success: true, date: "2026-01-06" }, { success: true, date: "2026-03-02" }];
  assert.equal(meetsMasteryRule(target, history), false);
});

t("recommendationFor", () => {
  const ok = [{ success: true, date: "2026-01-01" }, { success: true, date: "2026-01-02" }];
  assert.equal(recommendationFor({ status: "in_acquisition", rec_rule: "consecutive", rec_count: 2 }, ok, true), "mastered");
  assert.equal(recommendationFor({ status: "pending", rec_rule: "consecutive", rec_count: 2 }, ok, true), null);
  assert.equal(recommendationFor({ status: "mastered", maintenance: { enabled: true } }, ok, false), "maintenance_failed");
  assert.equal(recommendationFor({ status: "mastered", maintenance: { enabled: true } }, ok, true), null);
  assert.equal(recommendationFor({ status: "mastered", maintenance: { enabled: false } }, ok, false), null);
});

t("maintenance due", () => {
  const target = { status: "mastered", mastered_at: "2026-01-01", maintenance: { enabled: true, every: 1, unit: "week" } };
  assert.equal(maintenanceDue(target, null, "2026-01-07"), false);
  assert.equal(maintenanceDue(target, null, "2026-01-08"), true);
  assert.equal(maintenanceDue(target, "2026-01-08", "2026-01-10"), false);
  assert.equal(maintenanceDue({ ...target, maintenance: { enabled: false } }, null, "2027-01-01"), false);
  assert.equal(maintenanceDue({ ...target, status: "in_acquisition" }, null, "2027-01-01"), false);
});

t("status change stamps the right dates", () => {
  assert.deepEqual(statusPatch("pending", "in_acquisition", "2026-05-01"), { status: "in_acquisition", introduced_at: "2026-05-01" });
  assert.deepEqual(statusPatch("mastered", "in_acquisition", "2026-05-01"), { status: "in_acquisition", reintroduced_at: "2026-05-01" });
  assert.deepEqual(statusPatch("in_acquisition", "mastered", "2026-05-01"),
    { status: "mastered", mastered_at: "2026-05-01", maintained_at: null, maintenance: { enabled: true, step: 0, next_due: "2026-05-04" } });
});

t("age, cumulative graph, goal text", () => {
  assert.equal(ageText("2020-05-21", "2026-12-03"), "6y 6mo");
  assert.equal(ageText("2026-10-20", "2026-12-03"), "1 mo");
  assert.deepEqual(cumulativeMastered([{ mastered_at: "2026-02-10" }, { mastered_at: "2026-02-20" }, { mastered_at: "2026-04-01" }, { mastered_at: null }]),
    [{ x: "2026-02", y: 2 }, { x: "2026-04", y: 3 }]);
  assert.match(goalText({ method: "prompting", config: { goal_code: "Id", min_count: 5 } }), /5× prompt Id/);
});

t("mastery progress: streak for consecutive, count for total", () => {
  const h = s => s.map((success, i) => ({ success, date: `2026-01-0${i + 1}` }));
  assert.deepEqual(masteryProgress({ rec_rule: "consecutive", rec_count: 3 }, h([true, false, true, true])), { done: 2, need: 3, recent: [true, false, true, true] });
  assert.equal(masteryProgress({ rec_rule: "total", rec_count: 3 }, h([true, false, true, true, true])).done, 3);
  assert.deepEqual(masteryProgress({ rec_rule: "consecutive", rec_count: 2 }, []), { done: 0, need: 2, recent: [] });
});


t("maintenance check: three probes, all must be yes", () => {
  const tg = { method: "trial", config: {} };
  assert.equal(metric(tg, { mode: "maintenance", probes: [] }).hasData, false);
  assert.equal(metric(tg, { mode: "maintenance", probes: [true, true] }).success, false);          // only two done
  assert.equal(metric(tg, { mode: "maintenance", probes: [true, true, true] }).success, true);
  assert.equal(metric(tg, { mode: "maintenance", probes: [true, false, true] }).success, false);
});

t("maintenance schedule follows the binder: 2x/week, weekly, fortnightly, monthly x3, then maintained", () => {
  let m = startMaintenance("2026-01-01"), day = "2026-01-04", labels = [];
  assert.deepEqual(m, { enabled: true, step: 0, next_due: "2026-01-04" });
  assert.equal(maintenanceDue({ status: "mastered", maintenance: m }, null, "2026-01-03"), false);
  assert.equal(maintenanceDue({ status: "mastered", maintenance: m }, null, "2026-01-04"), true);
  for (let i = 0; i < MAINT_STEPS.length; i++) {
    const r = advanceMaintenance(m, true, day);
    labels.push(r.next); m = r.maintenance;
    if (i < MAINT_STEPS.length - 1) { assert.equal(r.maintained, false); day = m.next_due; }
    else { assert.equal(r.maintained, true); assert.equal(m.done, true); }
  }
  assert.deepEqual(labels, ["Move to Once a week", "Move to Every 2 weeks", "Move to Monthly (1/3)", "Move to Monthly (2/3)", "Move to Monthly (3/3)", "Maintained"]);
  assert.equal(maintenanceDue({ status: "mastered", maintenance: m }, null, "2030-01-01"), false);   // maintained targets stop coming back
  const fail = advanceMaintenance({ enabled: true, step: 2, next_due: "2026-02-01" }, false, "2026-02-01");
  assert.equal(fail.reopen, true); assert.equal(fail.maintenance.step, 2);
});

t("probe status: known only when every item is yes three times", () => {
  const it = (...trials) => ({ label: "x", trials });
  assert.equal(probeStatus([]), "open");
  assert.equal(probeStatus([it(true, true)]), "open");
  assert.equal(probeStatus([it(true, true, true), it(true, true, true)]), "probe_out");
  assert.equal(probeStatus([it(true, true, true), it(true, false, true)]), "probe_in");
  assert.equal(probeStatus([it(false), it()]), "probe_in");                                         // a miss already decides it
});

t("quarters, personalised goals, caregiver training due", () => {
  assert.deepEqual(quarterOf("2026-12-04"), { year: 2026, q: 4 });
  assert.deepEqual(quarterRange(2026, 4), { from: "2026-10-01", to: "2026-12-31" });
  assert.deepEqual(quarterRange(2026, 1), { from: "2026-01-01", to: "2026-03-31" });
  const q4 = quarterRange(2026, 4);
  assert.equal(inQuarter({ introduced_at: "2026-08-01" }, q4), true);                               // still running
  assert.equal(inQuarter({ introduced_at: "2026-08-01", mastered_at: "2026-09-20" }, q4), false);   // finished before
  assert.equal(inQuarter({ introduced_at: "2027-01-05" }, q4), false);                              // starts after
  assert.equal(inQuarter({ expected_month: "2026-11-01" }, q4), true);                              // planned for it
  assert.equal(inQuarter({}, q4), true);                                                            // on the plan, no dates yet
  assert.equal(personalize("Jojo", "Menunjuk benda berdasarkan kegunaannya"), "Jojo akan menunjuk benda berdasarkan kegunaannya");
  assert.equal(caregiverDue("2026-11-20", null, "2026-12-04").due, true);                            // new client: every 2 weeks
  assert.equal(caregiverDue("2026-11-20", "2026-11-28", "2026-12-04").due, false);
  assert.equal(caregiverDue("2026-01-10", "2026-08-01", "2026-12-04").due, true);                    // old client: once a quarter
  assert.equal(caregiverDue("2026-01-10", "2026-10-15", "2026-12-04").due, false);
});

// ── local-first saving ──────────────────────────────────────────────────────
const memStore = () => { const m = new Map(); return { m, get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); return true; }, remove: k => m.delete(k), keys: () => [...m.keys()] }; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

ta("local-first: text is on the device before any network call", async () => {
  const store = memStore(); const sent = [];
  const lf = new LocalFirst({ key: "k", value: "", store, delay: 5, push: async v => { sent.push(v); } });
  lf.set("halo");
  assert.equal(sent.length, 0);
  assert.deepEqual([readDraft("k", store).value, readDraft("k", store).dirty], ["halo", true]);
  await sleep(30);
  assert.deepEqual(sent, ["halo"]); assert.equal(lf.status, "synced"); assert.equal(readDraft("k", store).dirty, false);
  lf.destroy();
});

ta("local-first: slow network never reorders or drops typing", async () => {
  const store = memStore(); const sent = []; let active = 0, maxActive = 0;
  const lf = new LocalFirst({ key: "k", value: "", store, delay: 1, push: async v => { active++; maxActive = Math.max(maxActive, active); await sleep(40); sent.push(v); active--; } });
  lf.set("a"); await sleep(10);
  lf.set("ab"); lf.set("abc"); lf.set("abcd");      // typed while the first request is still out
  await sleep(200);
  assert.equal(maxActive, 1, "only one request at a time");
  assert.deepEqual(sent, ["a", "abcd"], "one follow-up with the newest text");
  assert.equal(lf.value, "abcd"); assert.equal(lf.status, "synced");
  lf.destroy();
});

ta("local-first: offline keeps the text, retries, then syncs", async () => {
  const store = memStore(); const sent = []; let online = false;
  const lf = new LocalFirst({ key: "k", value: "", store, delay: 1, maxRetry: 20, push: async v => { if (!online) throw new Error("Failed to fetch"); sent.push(v); } });
  lf.set("catatan panjang");
  await sleep(30);
  assert.equal(lf.status, "offline"); assert.equal(readDraft("k", store).value, "catatan panjang"); assert.equal(readDraft("k", store).dirty, true);
  lf.set("catatan panjang, lanjut");                 // keep typing while offline
  assert.equal(readDraft("k", store).value, "catatan panjang, lanjut");
  online = true;
  assert.equal(await lf.flush(), true);
  assert.deepEqual(sent, ["catatan panjang, lanjut"]); assert.equal(lf.status, "synced");
  lf.destroy();
});

ta("local-first: a recovered unsent draft is sent again after reopening", async () => {
  const store = memStore(); const sent = [];
  const lf = new LocalFirst({ key: "k", value: "belum terkirim", dirty: true, store, delay: 1, push: async v => { sent.push(v); } });
  assert.equal(lf.status, "pending");
  await sleep(30);
  assert.deepEqual(sent, ["belum terkirim"]);
  lf.destroy();
});

t("client access: assessment-only is supervisor-only; discharged needs a session", () => {
  const th = { id: "t1", role: "therapist" }, sp = { id: "s1", role: "supervisor" }, ad = { id: "a1", role: "admin" };
  const ao = { id: "c1", status: "assessment_only" }, dc = { id: "c2", status: "discharged" }, ac = { id: "c3", status: "active" };
  assert.equal(canOpenClient(th, ao, ["c1"]), false);
  assert.equal(canOpenClient(sp, ao), true); assert.equal(canOpenClient(ad, ao), true);
  assert.equal(canOpenClient(th, dc, []), false); assert.equal(canOpenClient(th, dc, ["c2"]), true);
  assert.equal(canOpenClient(sp, dc, []), true); assert.equal(canOpenClient(ad, dc, []), true);
  assert.equal(canOpenClient(th, ac, []), true);
  const as = { id: "x1", role: "assessor" };      // assessor = supervisor access
  assert.equal(canOpenClient(as, ao), true); assert.equal(canOpenClient(as, dc, []), true);
});

t("session records: counts per column, rebuilt from edited counts, for every countable method", () => {
  const pr = { method: "prompting", prompt_codes: [{ code: "FP" }, { code: "Id" }], config: { goal_code: "Id", min_count: 5 } };
  assert.deepEqual(recordCounts(pr, { counts: { Id: 5, FP: 1 } }), { FP: 1, Id: 5 });
  const d = dataFromCounts(pr, { counts: { Id: 5, FP: 1 }, seq: [] }, { Id: "6", FP: 0 });
  assert.deepEqual(d.counts, { FP: 0, Id: 6 }); assert.equal(d.seq.length, 6); assert.equal(metric(pr, d).value, 6);
  const tr = { method: "trial", config: { goal_pct: 80, min_trials: 10 } };
  assert.deepEqual(recordCounts(tr, { trials: ["+", "+", "p", "-"] }), { "+": 2, P: 1, "-": 1 });
  assert.equal(metric(tr, dataFromCounts(tr, {}, { "+": 9, "-": 1 })).value, 90);
  assert.deepEqual(recordCounts({ method: "interval" }, { intervals: [true, false, null, true] }), { "+": 2, "-": 1 });
  assert.equal(recordColumns({ method: "duration" }), null);
});

t("probe passed: mastering closes as [PROBE OUT] Mastered with no maintenance", () => {
  const pass = { items: [{ label: "a", trials: [true, true, true] }] }, fail = { items: [{ label: "a", trials: [true, false, true] }] };
  assert.equal(probePassed(pass), true); assert.equal(probePassed(fail), false); assert.equal(probePassed(null), false);
  const p = statusPatchFor({ status: "in_acquisition" }, "mastered", "2026-12-08", true);
  assert.deepEqual(p.maintenance, { enabled: false, probe_out: true });
  assert.equal(targetStatusLabel({ status: "mastered", maintenance: p.maintenance }), "Mastered");       // the probe status is shown separately
  assert.equal(probeState({ status: "mastered", maintenance: p.maintenance }, null), "out");
  assert.equal(probeState({ status: "in_acquisition" }, fail), "in"); assert.equal(probeState({ status: "pending" }, pass), "out");
  assert.equal(probeState({ status: "in_acquisition" }, null), "pending");
  assert.equal(probeState({ status: "in_acquisition" }, { items: [{ label: "a", trials: [true, null, null] }] }), "pending");   // not finished
  assert.equal(probeState({ title: "duduk" }, null, { items: [{ label: "duduk", trials: [true, false, true] }] }), "in");       // item of a probed group
  const q = statusPatchFor({ status: "in_acquisition" }, "mastered", "2026-12-08", false);
  assert.equal(q.maintenance.enabled, true); assert.equal(targetStatusLabel({ status: "mastered", maintenance: q.maintenance }), "Mastered");
  assert.equal(PROMPT_STYLE.Id.color, "#6750A4"); assert.equal(PROMPT_STYLE.PP.shape, "triangle");
});

t("databank: near-duplicate titles are found, different skills are not", () => {
  const bank = [{ id: "1", title: "Mand for more" }, { id: "2", title: "Tact colour: red" }, { id: "3", title: "[DTT] Mengikuti instruksi preposisi" }, { id: "4", title: "Imitate gross motor" }];
  const top = q => similarTitles(q, bank)[0];
  for (const q of ["mand - more", "Manding for more", "More, mand for", "Mand for mroe"]) { assert.equal(top(q)?.id, "1", q); assert.ok(top(q).score >= 0.8, q + " " + top(q).score); }
  assert.equal(top("Mengikuti instruksi preposisi").score, 1);
  assert.ok(top("Tact colour: blue").score < 0.8);                      // listed, but not blocked as the same
  assert.equal(similarTitles("Requests help", bank).length, 0);
  assert.equal(similarTitles("Mand for more", bank, { exceptId: "1" }).length, 0);   // editing an entry does not match itself
  assert.equal(titleKey("Mand  for-More"), titleKey("mand for more"));
});

await Promise.all(pending);
console.log(`\n${n} tests passed`);
