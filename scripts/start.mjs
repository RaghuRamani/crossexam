/*
 * Starts Crossexam on this computer and opens it in the browser.
 *   npm start
 * The first time, and after an update, it also fetches the packages and builds the pages.
 * Only this file runs before the packages are there, so it uses nothing but Node itself.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const made = join(root, "build/local");
const stop = (text) => {
  console.error(`\n${text}\n`);
  process.exit(1);
};
const run = (command, args, options) => spawnSync(command, args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
const attempt = (what, result) => {
  if (result.status !== 0) stop(`${what}\n\n${`${result.stdout ?? ""}${result.stderr ?? ""}${result.error ?? ""}`.trim().split("\n").slice(-15).join("\n")}`);
};

/** One short code for everything in these files and folders. It changes when any of them does. */
function codeOf(...paths) {
  const hash = createHash("sha256");
  const add = (path) => {
    if (!existsSync(join(root, path))) return;
    const inside = readdirSync(join(root, path), { withFileTypes: true, recursive: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort();
    for (const file of inside) hash.update(file.slice(root.length)).update(readFileSync(file));
  };
  for (const path of paths) /\.\w+$/.test(path) ? hash.update(readFileSync(join(root, path))) : add(path);
  return hash.digest("hex");
}
/** Does the work only when the files it depends on have changed since the last time. */
function whenChanged(note, code, work) {
  if (existsSync(note) && readFileSync(note, "utf8") === code) return;
  work();
  mkdirSync(join(note, ".."), { recursive: true });
  writeFileSync(note, code);
}

const [major] = process.versions.node.split(".").map(Number);
if (major < 22) stop(`Crossexam needs Node 22 or newer, and this is Node ${process.versions.node}. Get the newest one from https://nodejs.org and start again.`);

whenChanged(join(root, "node_modules/.crossexam"), codeOf("package-lock.json"), () => {
  console.log("Getting the packages Crossexam needs. This happens once and takes about a minute.");
  attempt("The packages could not be fetched. Check your internet connection and start again.",
    run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], { shell: process.platform === "win32" }));
});

const PARTS = ["src", "public", "shared", "engine", "worker", "migrations", "docs/guide.md", "index.html", "vite.config.ts", "wrangler.jsonc", "package-lock.json"];
if (PARTS.every((p) => existsSync(join(root, p)))) {
  const code = codeOf(...PARTS);
  const note = join(made, "made-from.txt");
  if (!existsSync(note) || readFileSync(note, "utf8") !== code) {
    console.log("Building the pages. This takes a few seconds.");
    rmSync(made, { recursive: true, force: true });
    mkdirSync(made, { recursive: true });
    const failed = "Crossexam could not be built.";
    attempt(failed, run(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--logLevel", "warn", "--outDir", join(made, "site"), "--emptyOutDir"]));
    attempt(failed, run(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "deploy", "--dry-run", "--assets", join(made, "site"), "--outdir", join(made, "worker")],
      { env: { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" } }));
    cpSync(join(made, "worker/index.js"), join(made, "worker.js"));
    rmSync(join(made, "worker"), { recursive: true });
    // The same settings and tables as on Cloudflare, read once here so that starting is quick.
    const { unstable_getMiniflareWorkerOptions: optionsOf, unstable_splitSqlQuery: split } = await import("wrangler");
    const { compatibilityDate, compatibilityFlags } = optionsOf(join(root, "wrangler.jsonc")).workerOptions;
    const migrations = readdirSync(join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort()
      .map((name) => ({ name, statements: split(readFileSync(join(root, "migrations", name), "utf8")) }));
    writeFileSync(join(made, "options.json"), JSON.stringify({ compatibilityDate, compatibilityFlags, migrations }));
    writeFileSync(note, code);
  }
} else stop("Some of Crossexam's files are missing. Download it again.");

await import("./local.mjs");
