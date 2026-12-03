// Dev-server config for the UI smoke test only: swaps src/supabase.js for an
// in-memory fake so the whole app can be exercised without a database.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
const fake = path.resolve("tests/fakeSupabase.js");
export default defineConfig({
  plugins: [react(), { name: "fake-supabase", enforce: "pre", resolveId(src, importer) { if (/(^|\/)supabase\.js$/.test(src) && importer && !importer.includes("node_modules")) return fake; } }],
});
