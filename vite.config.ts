import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/* Vite builds the site. Wrangler runs the API beside it, so in development /api is passed along. */
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": { target: "http://localhost:8787", ws: true } } },
});
