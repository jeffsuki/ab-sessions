import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, Modal, Field, Avatar, go, useAction } from "../lib/ui.jsx";
import { CLIENT_STATUSES, ageText, todayStr } from "../lib/logic.js";

export function ClientForm({ initial, onSaved, onClose, intake }) {
  const [f, setF] = useState(initial || { full_name: "", nickname: "", date_of_birth: "", gender: "", status: "active", date_admitted: todayStr(), client_no: "", airtable_client_id: "", note: "" });
  const { busy, error, act } = useAction();
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const save = e => {
    e.preventDefault();
    act(async () => {
      const row = { ...f };
      ["date_of_birth", "date_admitted", "date_discharged"].forEach(k => { if (row[k] === "") row[k] = null; });
      delete row.id; delete row.created_at;
      const q = initial?.id ? supabase.from("clients").update(row).eq("id", initial.id) : supabase.from("clients").insert(row);
      const saved = await run(q.select().single());
      onSaved(saved);
    });
  };
  return (
    <Modal title={initial?.id ? "Ubah data klien" : intake ? "Daftarkan anak untuk asesmen" : "Klien baru"} onClose={onClose}>
      <form onSubmit={save}>
        {error && <div className="err">{error}</div>}
        <Field label="Nama lengkap"><input required value={f.full_name} onChange={set("full_name")} /></Field>
        <div className="grid2">
          <Field label="Nama panggilan"><input value={f.nickname || ""} onChange={set("nickname")} /></Field>
          <Field label="Tanggal lahir"><input type="date" value={f.date_of_birth || ""} onChange={set("date_of_birth")} /></Field>
          <Field label="Jenis kelamin"><select value={f.gender || ""} onChange={set("gender")}><option value="">Pilih…</option><option>Laki-laki</option><option>Perempuan</option></select></Field>
          <Field label="Status"><select value={f.status} onChange={set("status")}>{Object.entries(CLIENT_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Tanggal masuk"><input type="date" value={f.date_admitted || ""} onChange={set("date_admitted")} /></Field>
          <Field label="Tanggal selesai"><input type="date" value={f.date_discharged || ""} onChange={set("date_discharged")} /></Field>
          <Field label="No. klien"><input value={f.client_no || ""} onChange={set("client_no")} /></Field>
          <Field label="Airtable record ID (opsional)"><input value={f.airtable_client_id || ""} onChange={set("airtable_client_id")} placeholder="rec…" /></Field>
        </div>
        <Field label="Catatan"><textarea value={f.note || ""} onChange={set("note")} /></Field>
        <button className="btn primary" disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button>
      </form>
    </Modal>
  );
}

export default function Clients() {
  const state = useLoad(async () => {
    const [clients, targets, recs] = await Promise.all([
      run(supabase.from("clients").select("*").order("full_name")),
      run(supabase.from("targets").select("client_id,status").eq("status", "in_acquisition")),
      run(supabase.from("recommendations").select("client_id,status").eq("status", "new")),
    ]);
    const count = rows => rows.reduce((m, r) => ({ ...m, [r.client_id]: (m[r.client_id] || 0) + 1 }), {});
    return { clients, active: count(targets), waiting: count(recs) };
  }, []);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("open");
  const [adding, setAdding] = useState(false);
  const filters = [["open", "Sedang ditangani"], ["discharged", "Selesai"], ["all", "Semua"]];
  return (
    <>
      <div className="row spread" style={{ marginBottom: 16 }}>
        <h1>Klien</h1>
        <button className="btn primary" onClick={() => setAdding(true)}>Tambah klien</button>
      </div>
      <div className="row" style={{ marginBottom: 16 }}>
        <input className="input grow" style={{ margin: 0, maxWidth: 340 }} placeholder="Cari nama atau panggilan" value={q} onChange={e => setQ(e.target.value)} />
        <div className="chips">{filters.map(([k, v]) => <button key={k} className={"chip" + (status === k ? " on" : "")} onClick={() => setStatus(k)}>{v}</button>)}</div>
      </div>
      <Loader state={state}>{({ clients, active, waiting }) => {
        const rows = clients.filter(c =>
          (status === "all" || (status === "open" ? c.status !== "discharged" : c.status === status)) &&
          `${c.full_name} ${c.nickname || ""}`.toLowerCase().includes(q.toLowerCase()));
        return rows.length ? (
          <div className="people">{rows.map(c => (
            <div key={c.id} className="person" role="link" tabIndex={0} onClick={() => go(`/clients/${c.id}/overview`)} onKeyDown={e => { if (e.key === "Enter") go(`/clients/${c.id}/overview`); }}>
              <Avatar name={c.nickname || c.full_name} />
              <div className="grow">
                <b>{c.full_name}</b>
                <div className="small muted">{c.date_of_birth ? ageText(c.date_of_birth) : "Tanggal lahir belum diisi"}{c.status !== "active" && `, ${CLIENT_STATUSES[c.status].toLowerCase()}`}</div>
                <div className="row small" style={{ marginTop: 6, gap: 6 }}>
                  <span className="muted">{active[c.id] || 0} program berjalan</span>
                  {waiting[c.id] > 0 && <span className="pill flag">{waiting[c.id]} perlu keputusan</span>}
                </div>
              </div>
            </div>
          ))}</div>
        ) : <div className="card muted">{clients.length ? "Tidak ada klien yang cocok dengan pencarian ini." : "Belum ada klien. Tambahkan klien pertama untuk mulai mencatat sesi."}</div>;
      }}</Loader>
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={c => go(`/clients/${c.id}/program`)} />}
    </>
  );
}
