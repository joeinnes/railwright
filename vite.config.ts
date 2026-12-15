import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { railwayServer } from "./jazz.server.js";
export default defineConfig({
  plugins: [react(), railwayServer(true)],
  optimizeDeps: { exclude: ["jazz-wasm"] },
});
