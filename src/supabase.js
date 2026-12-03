// Supabase connection. The publishable key is safe to ship: every table is
// locked by Row Level Security to signed-in, active staff (see supabase/schema.sql).
import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = "https://wqfqbkscsfgxqyvjggav.supabase.co";
export const SUPABASE_KEY = "sb_publishable_6siQyQB27omxNlDEdG-ZNg_AXFwbxrc";

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Await a query and throw on error, so callers can use try/catch.
export async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
