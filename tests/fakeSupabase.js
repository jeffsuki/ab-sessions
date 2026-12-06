// In-memory stand-in for src/supabase.js, used only by the UI smoke test
// (vite.smoke.config.js swaps it in). Implements just the query surface the app uses.
const now = () => new Date().toISOString();
let n = 0;
const uid = () => `id-${++n}`;
let db = {
  staff: [{ id: "me", full_name: "Admin Uji", email: "admin@test", role: "admin", active: true, created_at: now() }],
  curricula: [{ id: "c1", name: "Manding", color: "#8DC63F" }, { id: "c2", name: "Tacting", color: "#1E75BC" }],
  prompts: [
    { id: "p1", code: "FP", name: "Full Physical", color: "#E53E3E", kind: "prompt", sort_order: 1 },
    { id: "p2", code: "Ic", name: "Incorrect", color: "#A0AEC0", kind: "incorrect", sort_order: 7 },
    { id: "p3", code: "Id", name: "Independent", color: "#805AD5", kind: "independent", sort_order: 8 }],
  behavior_codes: [{ id: "b1", code: "AG", name: "Agresi" }],
  priority_programs: [], priority_items: [], probes: [], caregiver_trainings: [], client_documents: [],
  assessments: [{ id: "a1", type: "VBMAPP", client_name: "Klien Uji", client_no: "K-001", asesor: "Supervisor Uji", assessment_date: "2026-11-21", test_round: 1, total_score: 96.5, max_score: 170, kesimpulan: "Level 2", file_path: null, report_docx_path: null, client_id: null, created_at: now() },
    { id: "a2", type: "OT", client_name: "Klien Uji", assessment_date: "2026-11-20", total_score: 10, max_score: 20, client_id: null, created_at: now() }],
  databank_targets: [
    { id: "d1", title: "Mand for help", curriculum_id: "c1", subcategory: "Requesting actions", method: "trial", simplified_description: "Meminta bantuan", config: { goal_pct: 80, min_trials: 10 }, prompt_codes: [] },
    { id: "d2", title: "Mand for more", curriculum_id: "c1", subcategory: "Requesting actions", method: "trial", simplified_description: "Meminta tambah", config: { goal_pct: 80, min_trials: 10 }, prompt_codes: [] },
    { id: "d3", title: "Tact color: red", curriculum_id: "c2", subcategory: "Colors, shapes, sizes", method: "trial", simplified_description: "Menyebut warna merah", config: { goal_pct: 80, min_trials: 10 }, prompt_codes: [] }], clients: [], client_staff: [], targets: [], phase_lines: [], sessions: [], session_entries: [], abc_records: [], recommendations: [], reports: [],
};
// Survive a page reload (like a real server would) so reload scenarios can be tested.
const SS = typeof sessionStorage !== "undefined" ? sessionStorage : null;
if (SS && SS.getItem("__fakedb")) { const saved = JSON.parse(SS.getItem("__fakedb")); db = saved.db; n = saved.n; }
const persist = () => { if (SS) SS.setItem("__fakedb", JSON.stringify({ db, n })); };
const offline = () => !!(SS && SS.getItem("__offline"));
const defaults = {
  clients: () => ({ status: "active", profile: {} }),
  targets: () => ({ status: "pending", config: {}, prompt_codes: [], track_behaviors: false, rec_rule: "consecutive", rec_count: 2, maintenance: { enabled: false, every: 7, unit: "day" }, next_target_id: null }),
  sessions: () => ({ status: "in_progress", started_at: now(), ended_at: null, note: null }),
  session_entries: () => ({ recorded: true, data: {}, value: null, success: null, comment: null }),
  recommendations: () => ({ status: "new" }),
  reports: () => ({ status: "draft", body: {} }),
  abc_records: () => ({ occurred_at: now(), session_id: null }),
};
const get = (row, key) => key.split(".").reduce((o, k) => (o == null ? o : o[k]), row);

class Q {
  constructor(table) { this.table = table; this.op = "select"; this.filters = []; this.cols = "*"; }
  select(cols) { if (cols) this.cols = cols; return this; }
  insert(rows) { this.op = "insert"; this.rows = Array.isArray(rows) ? rows : [rows]; return this; }
  upsert(rows) { this.op = "upsert"; this.rows = Array.isArray(rows) ? rows : [rows]; return this; }
  update(patch) { this.op = "update"; this.patch = patch; return this; }
  delete() { this.op = "delete"; return this; }
  eq(k, v) { this.filters.push(r => get(r, k) === v); return this; }
  in(k, vs) { this.filters.push(r => vs.includes(get(r, k))); return this; }
  gte(k, v) { this.filters.push(r => get(r, k) >= v); return this; }
  lte(k, v) { this.filters.push(r => get(r, k) <= v); return this; }
  order(k, o = {}) { this.sort = [k, o.ascending === false ? -1 : 1]; return this; }
  limit(k) { this.max = k; return this; }
  single() { this.one = "single"; return this; }
  maybeSingle() { this.one = "maybe"; return this; }
  exec() {
    if (offline()) return { data: null, error: { message: "TypeError: Failed to fetch" } };
    const t = db[this.table];
    if (!t) return { data: null, error: { message: `no table ${this.table}` } };
    const join = r => (this.table === "session_entries" ? { ...r, sessions: db.sessions.find(s => s.id === r.session_id) } : r);
    const match = r => this.filters.every(f => f(join(r)));
    let out;
    if (this.op === "insert") {
      out = this.rows.map(r => ({ id: uid(), created_at: now(), ...(defaults[this.table]?.() || {}), ...r }));
      t.push(...out);
    } else if (this.op === "upsert") {
      out = this.rows.map(r => {
        const hit = t.find(x => x.id === r.id);
        if (hit) return Object.assign(hit, r);
        const row = { created_at: now(), ...(defaults[this.table]?.() || {}), ...r, id: r.id || uid() };
        t.push(row); return row;
      });
    } else if (this.op === "update") {
      out = t.filter(match); out.forEach(r => Object.assign(r, this.patch));
    } else if (this.op === "delete") {
      out = t.filter(match); db[this.table] = t.filter(r => !match(r));
    } else {
      out = t.filter(match);
    }
    if (this.op !== "select") persist();
    out = out.map(r => JSON.parse(JSON.stringify(join(r))));
    if (this.sort) out.sort((a, b) => (a[this.sort[0]] < b[this.sort[0]] ? -1 : a[this.sort[0]] > b[this.sort[0]] ? 1 : 0) * this.sort[1]);
    if (this.max) out = out.slice(0, this.max);
    if (this.one) return out.length ? { data: out[0], error: null } : this.one === "maybe" ? { data: null, error: null } : { data: null, error: { message: "no rows" } };
    return { data: out, error: null };
  }
  then(res, rej) { return Promise.resolve(this.exec()).then(res, rej); }
}

// ?as=therapist signs in as a therapist and seeds one child per status rule (used by the access-rule check in smoke.py)
if (typeof location !== "undefined" && /[?&]as=therapist/.test(location.search)) {
  db.staff[0] = { ...db.staff[0], full_name: "Terapis Uji", role: "therapist" };
  const c = (id, full_name, status) => ({ id, full_name, nickname: null, date_of_birth: "2020-01-01", gender: null, status, created_at: now(), profile: {} });
  db.clients = [c("k1", "Aktif Anak", "active"), c("k2", "Asesmen Anak", "assessment_only"), c("k3", "Lulus Dengan Sesi", "discharged"), c("k4", "Lulus Tanpa Sesi", "discharged")];
  db.sessions = [{ id: "s1", client_id: "k3", staff_id: "me", session_date: "2026-01-01", status: "completed", started_at: now(), ended_at: now(), note: null }];
}
export const SUPABASE_URL = "fake"; export const SUPABASE_KEY = "fake";
export const supabase = {
  from: table => new Q(table),
  storage: { from: () => ({
    upload: async path => (offline() ? { data: null, error: { message: "Failed to fetch" } } : { data: { path }, error: null }),
    createSignedUrl: async path => ({ data: { signedUrl: `about:blank#${path}` }, error: null }),
    remove: async () => ({ data: [], error: null }),
  }) },
  functions: { invoke: async (name, { body }) => {      // stands in for the add-staff edge function
    if (db.staff[0].role !== "admin") return { data: { error: "Only an admin can add users" }, error: null };
    db.staff.push({ id: uid(), full_name: body.full_name, email: body.email, role: body.role, active: true, created_at: now() });
    return { data: { id: "new" }, error: null };
  } },
  auth: {
    getSession: async () => ({ data: { session: { user: { id: "me" } } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({}),
  },
};
export async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
if (typeof window !== "undefined") Object.defineProperty(window, "__db", { get: () => db });
