// Admin-only: create a staff account that is active straight away.
// The caller's own sign-in token is checked here, then the account is made with the service key (never sent to the browser).
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const ROLES = ["therapist", "assessor", "supervisor", "admin"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: who, error: whoErr } = await admin.auth.getUser(token);
  if (whoErr || !who?.user) return json({ error: "Not signed in" }, 401);
  const { data: caller } = await admin.from("staff").select("role, active").eq("id", who.user.id).maybeSingle();
  if (!caller || !caller.active || caller.role !== "admin") return json({ error: "Only an admin can add users" }, 403);

  let b: Record<string, string>;
  try { b = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const full_name = (b.full_name || "").trim(), email = (b.email || "").trim().toLowerCase(), password = b.password || "", role = b.role || "therapist";
  if (!full_name || !/^\S+@\S+\.\S+$/.test(email)) return json({ error: "Name and a valid email are required" }, 400);
  if (password.length < 8) return json({ error: "Password must be at least 8 characters" }, 400);
  if (!ROLES.includes(role)) return json({ error: "Unknown role" }, 400);

  const { data: made, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } });
  if (error || !made?.user) return json({ error: error?.message || "Could not create the account" }, 400);
  // the sign-up trigger has already made the staff row (therapist, not active); set what the admin chose
  const { error: upErr } = await admin.from("staff").update({ full_name, role, active: true }).eq("id", made.user.id);
  if (upErr) return json({ error: `Account created but not activated: ${upErr.message}` }, 500);
  return json({ id: made.user.id });
});
