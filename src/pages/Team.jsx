import { useState } from "react";
import { supabase, run } from "../supabase.js";
import { useLoad, Loader, useAction, Modal, Field } from "../lib/ui.jsx";
import { ROLES } from "../lib/logic.js";

// Admin only. The account is made by the add-staff function on the server, which checks again that the caller is an admin.
function AddUser({ onClose, onSaved }) {
  const [f, setF] = useState({ full_name: "", email: "", role: "therapist", password: "" });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const { busy, error, act } = useAction();
  const submit = e => { e.preventDefault(); act(async () => {
    const { data, error: err } = await supabase.functions.invoke("add-staff", { body: f });
    if (err) { let m = err.message; try { m = (await err.context.json()).error || m; } catch { /* no body */ } throw new Error(m); }
    if (data?.error) throw new Error(data.error);
    onSaved();
  }); };
  return (
    <Modal title="Add user" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <div className="err">{error}</div>}
        <Field label="Full name"><input required value={f.full_name} onChange={set("full_name")} /></Field>
        <Field label="Email"><input type="email" required value={f.email} onChange={set("email")} /></Field>
        <Field label="Role"><select value={f.role} onChange={set("role")}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Temporary password"><input type="text" required minLength={8} autoComplete="off" value={f.password} onChange={set("password")} /></Field>
        <p className="small muted" style={{ marginTop: 0 }}>The account is active straight away, with no email confirmation. Give the person their email and this password.</p>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? "Creating..." : "Create user"}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Team({ me }) {
  const state = useLoad(() => run(supabase.from("staff").select("*").order("created_at")), [], "staff");
  const { error, act } = useAction();
  const [adding, setAdding] = useState(false);
  const isAdmin = me.role === "admin";
  const patch = (id, p) => act(async () => { await run(supabase.from("staff").update(p).eq("id", id)); await state.reload(); });

  return (
    <>
      <div className="row spread" style={{ marginBottom: 14 }}>
        <h1 style={{ margin: 0 }}>Staff &amp; access</h1>
        {isAdmin && <button className="btn primary" onClick={() => setAdding(true)}>Add user</button>}
      </div>
      <div className="card small muted">
        {isAdmin ? "Add users here, or let staff create their own account on the sign-in page. A self-made account cannot see any data until you activate it." : "Only an admin can add users or change roles."} Assessors have the same access as supervisors.
      </div>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{staff => (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="t">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
            <tbody>{staff.map(s => (
              <tr key={s.id}>
                <td><b>{s.full_name}</b>{s.id === me.id && <span className="muted"> (you)</span>}</td>
                <td className="muted">{s.email}</td>
                <td>{isAdmin && s.id !== me.id
                  ? <select className="input" style={{ margin: 0 }} aria-label={`Role of ${s.full_name}`} value={s.role} onChange={e => patch(s.id, { role: e.target.value })}>
                      {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  : ROLES[s.role] || s.role}</td>
                <td>{isAdmin && s.id !== me.id
                  ? <button className={"btn sm " + (s.active ? "danger" : "primary")} onClick={() => patch(s.id, { active: !s.active })}>{s.active ? "Deactivate" : "Activate"}</button>
                  : s.active ? "Active" : "Not active"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}</Loader>
      {adding && <AddUser onClose={() => setAdding(false)} onSaved={() => { setAdding(false); state.reload(); }} />}
    </>
  );
}
