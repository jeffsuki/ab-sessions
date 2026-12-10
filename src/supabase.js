// Supabase connection. The publishable key is safe to ship: every table is
// locked by Row Level Security to signed-in, active staff (see supabase/schema.sql).
import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = "https://wqfqbkscsfgxqyvjggav.supabase.co";
export const SUPABASE_KEY = "sb_publishable_6siQyQB27omxNlDEdG-ZNg_AXFwbxrc";

// Unstable connections: a read that fails in transit, or hangs, is tried again (up to three times, with a short wait).
// Writes are never repeated here, because a write may have reached the server before the connection dropped;
// the screens that record data keep it on the device and resend it themselves (see lib/localFirst.js).
const wait = ms => new Promise(r => setTimeout(r, ms));
async function steadyFetch(input, init = {}) {
  const method = (init.method || (typeof input !== "string" && input.method) || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return fetch(input, init);
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
    if (init.signal) init.signal.addEventListener("abort", () => ctl.abort(), { once: true });
    try {
      const res = await fetch(input, { ...init, signal: ctl.signal });
      if (attempt < 2 && [502, 503, 504].includes(res.status)) { await wait(500 * (attempt + 1)); continue; }
      return res;
    } catch (e) {
      if (attempt >= 2 || init.signal?.aborted) throw e;
      await wait(600 * (attempt + 1));
    } finally { clearTimeout(timer); }
  }
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { fetch: steadyFetch } });

// Await a query and throw on error, so callers can use try/catch.
export async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
