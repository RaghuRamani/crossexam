/*
 * Runs what start.mjs has built: the same worker, database and run rooms as on Cloudflare, but on this
 * computer only, with Cloudflare's own local engine. Then it opens the browser, already signed in.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { Log, LogLevel, Miniflare } from "miniflare";

/** Only this computer can reach it. */
const HOST = "127.0.0.1";
/** Always the same if it is free, because what the browser remembers belongs to the address. */
const PORT = Number(process.env.PORT) || 47823;
const made = join(import.meta.dirname, "../build/local");
/** Outside the program's folder, so a new download does not touch it. */
const home = process.env.CROSSEXAM_HOME || join(homedir(), ".crossexam");
const { compatibilityDate, compatibilityFlags, migrations } = JSON.parse(readFileSync(join(made, "options.json"), "utf8"));

/** What locks saved keys, and what signs this computer in. Made once. Only your account can read the file. */
function secrets() {
  const file = join(home, "keys.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const fresh = { appSecret: randomBytes(32).toString("base64"), passcode: randomBytes(24).toString("base64url") };
  writeFileSync(file, JSON.stringify(fresh), { mode: 0o600, flag: "wx" });
  return fresh;
}

const free = (port) => new Promise((yes) => {
  const probe = createServer().once("error", () => yes(false)).listen(port, HOST, () => probe.close(() => yes(true)));
});
const text = (value) => ({ type: "text", value });

/** The same settings as wrangler.jsonc, for the local engine. Its extras for developers are off. */
const setup = (port, { appSecret, passcode }, startCode) => ({
  host: HOST, port, resourcePersistencePath: join(home, "data"), log: new Log(LogLevel.ERROR),
  cf: false, telemetry: { enabled: false }, enableDevRegistry: false, unsafeLocalExplorer: false, logRequests: false,
  workers: [{
    config: {
      name: "crossexam", compatibilityDate, compatibilityFlags,
      manifest: { mainModule: "worker.js", modulesRoot: made, modules: { "worker.js": { type: "esm", contents: readFileSync(join(made, "worker.js"), "utf8") } } },
      env: {
        DB: { type: "d1", id: "crossexam" },
        RUNS: { type: "durable-object", worker: "crossexam", exportName: "RunRoom" },
        OWNER_PASSCODE: text(passcode), APP_SECRET: text(appSecret), START_CODE: text(startCode),
        ...(process.env.CROSSEXAM_MODEL_URL && { ANTHROPIC_BASE_URL: text(process.env.CROSSEXAM_MODEL_URL) }),
      },
      exports: { RunRoom: { type: "durable-object", storage: "sqlite" } },
      assets: { directory: join(made, "site"), hasUserWorker: true, notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*"] },
    },
  }],
});

/** The same tables, in the same order, as on Cloudflare. A step is either there whole or not at all. */
async function migrate(mf) {
  const db = await mf.getD1Database("DB");
  await db.prepare("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)").run();
  const { results } = await db.prepare("SELECT name FROM d1_migrations").all();
  const done = new Set(results.map((r) => r.name));
  for (const { name, statements } of migrations) {
    if (done.has(name)) continue;
    await db.batch([...statements.map((s) => db.prepare(s)), db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(name)]);
  }
}

/** Opens the browser. Without one, or when asked not to, it shows the link instead. */
function show(link) {
  const byHand = () => console.log(`Open this link: ${link}`);
  if (process.env.CROSSEXAM_NO_BROWSER) return byHand();
  const [command, ...args] = process.platform === "darwin" ? ["open", link] : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", link] : ["xdg-open", link];
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", byHand).unref();
}

/* While it runs, a note says where. Starting it twice then opens the one that is there, instead of a second one on the same data. */
const note = join(home, "running.json");
const other = existsSync(note) ? JSON.parse(readFileSync(note, "utf8")) : null;
if (other && (await fetch(`${other.url}/api/me`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => null))?.local) {
  console.log(`Crossexam is already running at ${other.url}`);
  show(other.link);
  process.exit(0);
}

let mf;
const end = async () => {
  await mf.dispose().catch(() => {});
  rmSync(note, { force: true });
  process.exit(0);
};

try {
  mkdirSync(join(home, "data"), { recursive: true, mode: 0o700 });
  // Good for one start only. It signs the browser in, so nobody has to type a passcode on their own computer.
  const startCode = randomBytes(24).toString("base64url");
  mf = new Miniflare(setup((await free(PORT)) ? PORT : 0, secrets(), startCode));
  const url = `http://localhost:${(await mf.ready).port}`;
  // The engine would stop at once. This lets it put everything away first.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.removeAllListeners(signal).once(signal, end);
  await migrate(mf);
  const link = `${url}/#start=${startCode}`;
  writeFileSync(note, JSON.stringify({ url, link }), { mode: 0o600 });
  console.log(`\nCrossexam is running at ${url}\nKeep this window open while you use it. To stop, close it or press Control and C.\nYour work is kept in ${home}\n`);
  show(link);
} catch (e) {
  console.error(`\nCrossexam could not start: ${e.message}\nIts data is in ${home}\n`);
  await mf?.dispose().catch(() => {});
  process.exit(1);
}
