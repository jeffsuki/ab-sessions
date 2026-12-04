import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { Modal, Field, useAction } from "../lib/ui.jsx";
import { METHODS, STATUSES, defaultConfig, statusPatch, todayStr, PROMPT_HIERARCHIES } from "../lib/logic.js";

const blank = { title: "", curriculum_id: "", method: "prompting", status: "pending", clinical_description: "", simplified_description: "",
  config: defaultConfig("prompting"), prompt_codes: [], track_behaviors: false, rec_rule: "consecutive", rec_count: 2,
  next_target_id: "", prompt_hierarchy: "", expected_month: "", binder_note: "", priority_item_id: null };

// mode "client": a target for one client.  mode "template": a databank entry.
export default function TargetEditor({ mode, initial, clientId, curricula, prompts, siblings = [], onSaved, onClose }) {
  const [f, setF] = useState(() => {
    const base = { ...blank, ...(initial || {}) };
    if (!initial?.prompt_codes?.length && base.method === "prompting") base.prompt_codes = prompts;
    base.curriculum_id = base.curriculum_id || ""; base.next_target_id = base.next_target_id || "";
    return base;
  });
  const { busy, error, act } = useAction();
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const cfg = (k, v) => setF(p => ({ ...p, config: { ...p.config, [k]: v } }));
  const num = v => (v === "" ? "" : Number(v));
  const selected = new Set((f.prompt_codes || []).map(p => p.code));

  const changeMethod = method => setF(p => ({ ...p, method, config: defaultConfig(method), prompt_codes: method === "prompting" ? (p.prompt_codes.length ? p.prompt_codes : prompts) : [] }));
  const togglePrompt = pr => set("prompt_codes", selected.has(pr.code) ? f.prompt_codes.filter(p => p.code !== pr.code) : prompts.filter(p => selected.has(p.code) || p.code === pr.code));

  const save = e => {
    e.preventDefault();
    act(async () => {
      if (f.method === "prompting") {
        if (!f.prompt_codes.length) throw new Error("Pilih minimal satu prompt.");
        if (!selected.has(f.config.goal_code)) throw new Error("Prompt tujuan harus salah satu dari prompt yang dipilih.");
      }
      const common = { title: f.title.trim(), curriculum_id: f.curriculum_id || null, method: f.method,
        clinical_description: f.clinical_description || null, simplified_description: f.simplified_description || null,
        config: f.config, prompt_codes: f.prompt_codes.map(({ code, name, color, kind }) => ({ code, name, color, kind })) };
      if (mode === "template") {
        const row = { ...common, subcategory: (f.subcategory || "").trim() || null };
        const q = initial?.id ? supabase.from("databank_targets").update(row).eq("id", initial.id) : supabase.from("databank_targets").insert(row);
        return onSaved(await run(q.select().single()));
      }
      let row = { ...common, track_behaviors: f.track_behaviors, rec_rule: f.rec_rule, rec_count: Number(f.rec_count) || 1,
        next_target_id: f.next_target_id || null, prompt_hierarchy: f.prompt_hierarchy || null, expected_month: f.expected_month || null,
        binder_note: (f.binder_note || "").trim() || null, priority_item_id: f.priority_item_id || null };
      if (initial?.id) {
        if (f.status !== initial.status) row = { ...row, ...statusPatch(initial.status, f.status, todayStr()) };
        onSaved(await run(supabase.from("targets").update(row).eq("id", initial.id).select().single()));
      } else {
        row = { ...row, client_id: clientId, ...statusPatch("pending", f.status, todayStr()) };
        const items = f.group ? [...new Set((f.items || "").split("\n").map(x => x.trim()).filter(Boolean))] : [];
        if (f.group && !items.length) throw new Error("Tulis minimal satu item untuk grup ini, satu per baris.");
        const made = await run(supabase.from("targets").insert(f.group ? { ...row, kind: "group", next_target_id: null } : row).select().single());
        if (f.group) await run(supabase.from("targets").insert(items.map(title => ({ ...row, title, group_id: made.id, next_target_id: null }))));
        onSaved(made);
      }
    });
  };

  const Direction = () => (
    <Field label="Arah tujuan"><select value={f.config.direction} onChange={e => cfg("direction", e.target.value)}>
      <option value="increase">Meningkat (minimal)</option><option value="decrease">Menurun (paling banyak)</option></select></Field>
  );

  return (
    <Modal wide title={(initial?.id ? "Ubah " : "Baru: ") + (mode === "template" ? "target databank" : "target")} onClose={onClose}>
      <form onSubmit={save}>
        {error && <div className="err">{error}</div>}
        <Field label="Judul"><input required value={f.title} onChange={e => set("title", e.target.value)} /></Field>
        <div className="grid3">
          <Field label="Data collection method"><select value={f.method} onChange={e => changeMethod(e.target.value)} disabled={!!initial?.id && mode === "client"}>
            {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Curriculum"><select value={f.curriculum_id} onChange={e => set("curriculum_id", e.target.value)}>
            <option value="">—</option>{curricula.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          {mode === "template" && <Field label="Subkategori"><input value={f.subcategory || ""} onChange={e => set("subcategory", e.target.value)} placeholder="mis. Requesting items" /></Field>}
          {mode === "client" && <Field label="Status"><select value={f.status} onChange={e => set("status", e.target.value)}>
            {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>}
        </div>
        {mode === "client" && !initial?.id && <>
          <label className="switch" style={{ marginBottom: 10 }}><input type="checkbox" checked={!!f.group} onChange={e => set("group", e.target.checked)} />Grup target: beberapa item dengan cara pencatatan yang sama, dicatat dan dikuasai satu per satu</label>
          {f.group && <Field label="Item dalam grup, satu per baris"><textarea className="long" style={{ minHeight: 140 }} value={f.items || ""} onChange={e => set("items", e.target.value)} placeholder={"tidur\nberdiri\nduduk"} /></Field>}
        </>}
        <Field label="Clinical description (untuk terapis & supervisor)"><textarea value={f.clinical_description || ""} onChange={e => set("clinical_description", e.target.value)} /></Field>
        <Field label="Simplified description (untuk orang tua, dipakai di laporan)"><textarea value={f.simplified_description || ""} onChange={e => set("simplified_description", e.target.value)} /></Field>

        <h3 style={{ marginTop: 6 }}>Goal &amp; success metric</h3>
        {f.method === "prompting" && (<>
          <div className="row" style={{ marginBottom: 10 }}>{prompts.map(p => (
            <label key={p.code} className="switch"><input type="checkbox" checked={selected.has(p.code)} onChange={() => togglePrompt(p)} />
              <span className="pill" style={{ background: p.color, color: "#fff" }}>{p.code}</span>{p.name}</label>
          ))}</div>
          <div className="grid2">
            <Field label="Prompt tujuan"><select value={f.config.goal_code} onChange={e => cfg("goal_code", e.target.value)}>
              {!selected.has(f.config.goal_code) && <option value={f.config.goal_code}>{f.config.goal_code} (tidak dipilih)</option>}
              {f.prompt_codes.map(p => <option key={p.code} value={p.code}>{p.code} — {p.name}</option>)}</select></Field>
            <Field label="Minimal berhasil per sesi"><input type="number" min="1" required value={f.config.min_count} onChange={e => cfg("min_count", num(e.target.value))} /></Field>
          </div>
        </>)}
        {(f.method === "trial" || f.method === "percentage") && <div className="grid2">
          <Field label="Goal (% benar)"><input type="number" min="1" max="100" required value={f.config.goal_pct} onChange={e => cfg("goal_pct", num(e.target.value))} /></Field>
          <Field label="Minimal jumlah percobaan"><input type="number" min="1" required value={f.config.min_trials} onChange={e => cfg("min_trials", num(e.target.value))} /></Field>
        </div>}
        {f.method === "frequency" && <div className="grid2"><Direction />
          <Field label="Goal (jumlah per sesi)"><input type="number" min="0" required value={f.config.goal_count} onChange={e => cfg("goal_count", num(e.target.value))} /></Field></div>}
        {(f.method === "duration" || f.method === "latency") && <div className="grid2"><Direction />
          <Field label={f.method === "duration" ? "Goal (total detik per sesi)" : "Goal (rata-rata detik)"}><input type="number" min="0" required value={f.config.goal_seconds} onChange={e => cfg("goal_seconds", num(e.target.value))} /></Field></div>}
        {f.method === "interval" && <div className="grid2"><Direction />
          <Field label="Goal (% interval)"><input type="number" min="0" max="100" required value={f.config.goal_pct} onChange={e => cfg("goal_pct", num(e.target.value))} /></Field>
          <Field label="Jumlah interval"><input type="number" min="1" max="60" required value={f.config.interval_count} onChange={e => cfg("interval_count", num(e.target.value))} /></Field>
          <Field label="Durasi tiap interval (detik)"><input type="number" min="1" required value={f.config.interval_seconds} onChange={e => cfg("interval_seconds", num(e.target.value))} /></Field></div>}
        {f.method === "probe" && <p className="muted small">Cold probe: satu percobaan pertama per sesi, dicatat Ya atau Tidak.</p>}

        {mode === "client" && (<>
          <h3 style={{ marginTop: 6 }}>Rekomendasi mastery</h3>
          <div className="grid2">
            <Field label="Aturan"><select value={f.rec_rule} onChange={e => set("rec_rule", e.target.value)}>
              <option value="consecutive">Berhasil berturut-turut</option><option value="total">Total sesi berhasil</option><option value="off">Tanpa rekomendasi</option></select></Field>
            <Field label="Jumlah sesi"><input type="number" min="1" value={f.rec_count} disabled={f.rec_rule === "off"} onChange={e => set("rec_count", num(e.target.value))} /></Field>
          </div>
          <Field label="Target berikutnya setelah mastered (progression)"><select value={f.next_target_id} onChange={e => set("next_target_id", e.target.value)}>
            <option value="">—</option>{siblings.filter(s => s.id !== initial?.id).map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></Field>
          <h3 style={{ marginTop: 6 }}>Binder</h3>
          <div className="grid2">
            <Field label="Prompt hierarchy"><select value={f.prompt_hierarchy || ""} onChange={e => set("prompt_hierarchy", e.target.value)}>
              <option value="">—</option>{PROMPT_HIERARCHIES.map(h => <option key={h}>{h}</option>)}</select></Field>
            <Field label="Expected target completion"><input type="month" value={(f.expected_month || "").slice(0, 7)} onChange={e => set("expected_month", e.target.value ? `${e.target.value}-01` : "")} /></Field>
          </div>
          <Field label="Catatan binder (alasan bila mastery melewati perkiraan)"><input value={f.binder_note || ""} onChange={e => set("binder_note", e.target.value)} /></Field>
          <p className="small muted" style={{ marginTop: 0 }}>Setelah mastered, target masuk jadwal maintenance binder secara otomatis: 3 probe harus 100%, lalu 2x seminggu, 1x seminggu, 1x per 2 minggu, dan 1x sebulan tiga kali.</p>
          <label className="switch" style={{ marginBottom: 14 }}><input type="checkbox" checked={f.track_behaviors} onChange={e => set("track_behaviors", e.target.checked)} />Catat problem behavior pada kartu target ini</label>
        </>)}
        <button className="btn primary" disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button>
      </form>
    </Modal>
  );
}
