import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// __BUILD__ marks data cached on the device, so a new version of the app never reads an older version's cache.
// The libraries (React, Supabase) go in their own file: it rarely changes, so after an update only the small app file is downloaded again.
export default defineConfig({
  plugins: [react()], base: "./", define: { __BUILD__: JSON.stringify(String(Date.now())) },
  build: { rollupOptions: { output: { manualChunks: id => (/node_modules\/(react|react-dom|scheduler|@supabase)\//.test(id) ? "vendor" : undefined) } } },
});
