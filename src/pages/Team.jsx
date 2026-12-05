import { supabase, run } from "../supabase.js";
import { useLoad, Loader, useAction } from "../lib/ui.jsx";

export default function Team({ me }) {
  const state = useLoad(() => run(supabase.from("staff").select("*").order("created_at")), []);
  const { error, act } = useAction();
  const isAdmin = me.role === "admin";
  const patch = (id, p) => act(async () => { await run(supabase.from("staff").update(p).eq("id", id)); await state.reload(); });

  return (
    <>
      <h1 style={{ marginBottom: 14 }}>Staff &amp; access</h1>
      <div className="card small muted">
        New staff create their own account on the sign-in page (Sign up). A new account cannot see any data until an admin activates it here.
      </div>
      {error && <div className="err">{error}</div>}
      <Loader state={state}>{staff => (
        <div className="card">
          <table className="t">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
            <tbody>{staff.map(s => (
              <tr key={s.id}>
                <td><b>{s.full_name}</b>{s.id === me.id && <span className="muted"> (Anda)</span>}</td>
                <td className="muted">{s.email}</td>
                <td>{isAdmin && s.id !== me.id
                  ? <select className="input" style={{ margin: 0 }} value={s.role} onChange={e => patch(s.id, { role: e.target.value })}>
                      <option value="therapist">therapist</option><option value="supervisor">supervisor</option><option value="admin">admin</option>
                    </select>
                  : s.role}</td>
                <td>{isAdmin && s.id !== me.id
                  ? <button className={"btn sm " + (s.active ? "danger" : "primary")} onClick={() => patch(s.id, { active: !s.active })}>{s.active ? "Deactivate" : "Activate"}</button>
                  : s.active ? "Active" : "Not active"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}</Loader>
    </>
  );
}
