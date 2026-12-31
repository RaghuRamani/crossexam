/*
 * Starts Crossexam the way people do, with scripts/start.mjs, and walks a hidden Chrome through its pages.
 * Used by the browser test and by the pictures in the README. Every copy has a folder of its own.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const CHROME = [
  process.env.CHROME ?? "", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].find((p) => p && existsSync(p));

const folders: string[] = [];
const running = new Set<ChildProcess>();
export function folder(name: string) {
  folders.push(mkdtempSync(join(tmpdir(), `crossexam-${name}-`)));
  return folders.at(-1)!;
}
/** Everything that was started is stopped, and every folder is removed. */
export async function clear() {
  await Promise.all([...running].map((p) => new Promise((done) => { p.once("exit", done); p.kill(); })));
  for (const f of folders) rmSync(f, { recursive: true, force: true });
}

export interface Copy {
  link: string;
  url: string;
  said: () => string;
  /** Ends it like closing its window does, and returns its exit code. */
  stop: () => Promise<number | null>;
}
/** Resolves with the link it prints, or with what it said when it gave up. */
export function start(home: string, port: number, model: string, script = join(root, "scripts/start.mjs")) {
  const program = spawn(process.execPath, [script], { env: { ...process.env, CROSSEXAM_HOME: home, PORT: String(port), CROSSEXAM_MODEL_URL: model, CROSSEXAM_NO_BROWSER: "1" } });
  running.add(program);
  let said = "";
  const over = new Promise<number | null>((done) => program.once("exit", (code) => { running.delete(program); done(code); }));
  return new Promise<Copy>((yes, no) => {
    const hear = (d: Buffer) => {
      said += d;
      const link = said.match(/Open this link: (\S+)/)?.[1];
      if (link) yes({ link, url: new URL(link).origin, said: () => said, stop: () => { program.kill("SIGHUP"); return over; } });
    };
    program.stdout.on("data", hear);
    program.stderr.on("data", hear);
    void over.then((code) => no(new Error(`Ended with ${code}: ${said.trim()}`)));
  });
}

/* Small helpers that run inside the page. */
const HELP = `
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 15000) => { for (let i = 0; i < ms / 50; i++) { const x = await f(); if (x) return x; await wait(50); } throw new Error("Never happened: " + f); };
  const top = () => [...document.querySelectorAll("dialog[open]")].at(-1) ?? document;
  const button = (name, inside) => [...(inside ?? top()).querySelectorAll("button, a")].find((b) => b.textContent.trim().startsWith(name) && !b.disabled);
  const click = async (name) => (await until(() => button(name))).click();
  const type = async (box, text) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value").set.call(box, text); box.dispatchEvent(new Event("input", { bubbles: true })); await wait(50); };
  const title = () => top().querySelector("h2")?.textContent;
  const get = (path) => fetch("/api" + path).then((r) => r.json());
`;

export async function chrome() {
  if (!CHROME) throw new Error("This needs Google Chrome. Set CHROME to its path if it is somewhere unusual.");
  const profile = folder("chrome");
  const program = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
  running.add(program);
  program.once("exit", () => running.delete(program));
  const note = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 200 && !(existsSync(note) && readFileSync(note, "utf8").includes("\n")); i++) await new Promise((r) => setTimeout(r, 50));
  const [port, path] = readFileSync(note, "utf8").split("\n");
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((open, fail) => { socket.onopen = open; socket.onerror = fail; });
  let last = 0;
  const waiting = new Map<number, (x: any) => void>();
  socket.onmessage = (e) => {
    const x = JSON.parse(String(e.data));
    if (x.method === "Runtime.exceptionThrown") problems.push(x.params.exceptionDetails.exception?.description ?? x.params.exceptionDetails.text);
    waiting.get(x.id)?.(x);
    waiting.delete(x.id);
  };
  const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((yes, no) => {
    waiting.set(++last, (x) => (x.error ? no(new Error(`${method}: ${x.error.message}`)) : yes(x.result)));
    socket.send(JSON.stringify({ id: last, method, params, sessionId }));
  });
  /** Errors that no page caught. */
  const problems: string[] = [];

  /** A window of its own, with its own cookies. */
  async function open(url: string) {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const tell = (method: string, params?: object) => send(method, params, sessionId);
    const size = (width: number, height: number, deviceScaleFactor = 2) => tell("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false });
    await Promise.all([tell("Page.enable"), tell("Runtime.enable"), size(1320, 840)]);
    const go = async (to: string) => { await tell("Page.navigate", { url: to }); };
    await go(url);
    return {
      size, go,
      look: (name: "light" | "dark") => tell("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: name }] }),
      /** Runs code in the page and returns what it gives. A page that is just being replaced is tried again. */
      async run(code: string): Promise<any> {
        for (let i = 0; ; i++) {
          try {
            const { result, exceptionDetails: bad } = await tell("Runtime.evaluate", { expression: `(async () => {${HELP}${code}})()`, awaitPromise: true, returnByValue: true });
            if (bad) throw new Error(bad.exception?.description ?? bad.text);
            return result.value;
          } catch (e) {
            if (i > 5 || !/context|navigated|collected/i.test((e as Error).message)) throw e;
            await new Promise((r) => setTimeout(r, 200));
          }
        }
      },
      async shot(file: string) {
        await new Promise((r) => setTimeout(r, 500));
        writeFileSync(file, Buffer.from((await tell("Page.captureScreenshot", { format: "png" })).data, "base64"));
      },
    };
  }
  return { open, problems };
}
