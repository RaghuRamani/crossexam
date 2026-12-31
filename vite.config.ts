import react from "@vitejs/plugin-react";
import { marked } from "marked";
import { defineConfig, type Plugin } from "vite";

/** The guide is written once, in docs/guide.md. GitHub shows the file, and the app shows the page made from it here. */
const guide: Plugin = {
  name: "guide",
  transform(text, id) {
    if (!id.endsWith(".md")) return;
    const titles: { id: string; name: string }[] = [];
    const html = marked.parse(text.replace(/^# .*\n/, ""), { async: false }).replace(/<h2>(.*?)<\/h2>/g, (_, name: string) => {
      const at = name.toLowerCase().replace(/&.*?;|[^a-z0-9 ]/g, "").trim().replaceAll(" ", "-");
      titles.push({ id: at, name });
      return `<h2 id="${at}">${name}</h2>`;
    });
    return { code: `export const html = ${JSON.stringify(html)}; export const titles = ${JSON.stringify(titles)};`, moduleType: "js", map: null };
  },
};

/* Vite builds the site. Wrangler runs the API beside it, so in development /api is passed along. */
export default defineConfig({
  plugins: [react(), guide],
  server: { port: 5173, proxy: { "/api": { target: "http://localhost:8787", ws: true } } },
});
