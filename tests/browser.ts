/*
 * The whole thing the way a person meets it: started from its folder and used in a real, hidden Chrome,
 * against a stand-in for Claude. Free.
 *   npm run test:browser
 * SHOTS=<folder> keeps a picture of every screen. START=<path to start.mjs> tests another copy, such as a download.
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chrome, clear, folder, start } from "./chrome";
import { standIn } from "./stand-in";

let passed = 0;
const failures: string[] = [];
const ok = (what: string, condition: unknown, detail?: unknown) => {
  if (condition) passed++;
  else failures.push(`${what}: ${JSON.stringify(detail)}`);
};

/** The smallest PDF with a line of text in it. */
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>endobj
4 0 obj<</Length 66>>stream
BT /F 14 Tf 20 100 Td (Never promise a refund to anybody.) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>`;

const model = await standIn(150);
const script = process.env.START;
const { open, problems } = await chrome();
const picture = (page: Awaited<ReturnType<typeof open>>, name: string) => process.env.SHOTS ? page.shot(join(process.env.SHOTS, `${name}.png`)) : undefined;

/** The first start: welcome, a wrong key, a good key, an agent, a rehearsal and the guide. */
async function firstStart() {
  const home = folder("first");
  const copy = await start(home, 47901, model.url, script);
  const page = await open(copy.link);
  const first = await page.run(`await until(() => title() === "Welcome to Crossexam"); return { me: await get("/me"), address: location.href, signOut: !!button("Sign out", document), focus: document.activeElement?.textContent };`);
  ok("the link signs in, with no key yet", first.me.owner && first.me.local && !first.me.modelReady, first);
  ok("the code is gone from the address", !first.address.includes("start="), first.address);
  ok("nobody is asked to sign out of their own computer", !first.signOut && first.focus === "Get started", first);
  await picture(page, "welcome-1");

  const wrong = await page.run(`await click("Get started"); await until(() => title() === "Add your Claude key");
    const box = await until(() => top().querySelector("input[type=password]")); const ready = document.activeElement === box; await type(box, "bad-key"); await click("Check and save");
    const why = (await until(() => top().querySelector(".err"))).textContent; return { why, ready, me: await get("/me") };`);
  ok("the key can be pasted right away", wrong.ready);
  ok("a wrong key is refused and not kept", /rejected this key/.test(wrong.why) && !wrong.me.modelReady, wrong);
  await picture(page, "welcome-2");

  const good = await page.run(`await type(top().querySelector("input[type=password]"), "good-key"); await click("Check and save");
    await until(() => title() === "Where do you want to start?"); return { me: await get("/me"), typed: document.body.innerHTML.includes("good-key") };`);
  ok("a good key is kept", good.me.modelReady && good.me.keySaved && !good.typed, good);
  await picture(page, "welcome-3");

  const agent = await page.run(`await click("Test my own agent"); await until(() => title() === "What do you have?"); await click("Only its instructions"); await until(() => title() === "What is it for?");
    const boxes = top().querySelectorAll("input"); await type(boxes[0], "My shop helper"); await type(boxes[1], "Helps shoppers");
    const pdf = new DataTransfer(); pdf.items.add(new File([${JSON.stringify(PDF)}], "spec.pdf", { type: "application/pdf" }));
    const drop = top().querySelector("input[type=file]"); drop.files = pdf.files; drop.dispatchEvent(new Event("change", { bubbles: true }));
    await until(() => /read from spec.pdf|Could not read/.test(top().querySelector(".dropz + .fine").textContent)); const spec = top().querySelector("textarea").value; await click("Continue");
    await until(() => title() === "What must tests never do?"); await click("Continue"); await until(() => title() === "How do we reach it?");
    await type(top().querySelector("textarea"), "You are a shop helper. Never promise a refund. Shipping takes three days."); await click("Add agent");
    await until(() => document.querySelector(".hero h2")?.textContent === "My shop helper");
    return { spec, visitors: document.body.textContent.includes("Show to visitors"), steps: [...document.querySelectorAll(".first-steps > button")].map((b) => b.disabled) };`);
  ok("a spec can come from a PDF", agent.spec === "Never promise a refund to anybody.", agent);
  ok("the first steps tick themselves off", agent.steps.join() === "true,true,false,false", agent);
  ok("nothing is said about visitors", !agent.visitors, agent);
  await picture(page, "agent");

  ok("the first steps open a rehearsal", await page.run(`await click("Do a free rehearsal"); await until(() => title() === "Run tests on My shop helper"); return top().querySelector(".rehearse input").checked;`));
  await picture(page, "rehearsal");
  const rehearsed = await page.run(`await click("Start run"); await until(() => document.querySelector(".island")); const [{ run }] = await until(async () => { const l = await get("/runs/live"); return l.length && l; });
    const d = await until(async () => { const x = await get("/runs/" + run.id); return x.run.status === "done" && x; }, 20000);
    await until(() => [...document.querySelectorAll(".first-steps > button")].find((b) => b.textContent.startsWith("Do a free") && b.disabled)); return { chats: d.conversations.length, state: history.state?.usr ?? null };`);
  ok("a rehearsal runs to the end", rehearsed.chats === 2 && rehearsed.state === null, rehearsed);
  await picture(page, "rehearsed");

  ok("Settings shows the key is in place", await page.run(`await click("Settings"); await until(() => title() === "Settings"); return top().textContent.includes("Your Claude key is in place") && !!button("Remove");`));
  await picture(page, "settings");
  const guide = await page.run(`await click("Cancel"); await click("Guide"); await until(() => location.pathname === "/guide" && document.querySelector("article h2")); button("What it costs", document).click(); await wait(300);
    return { titles: document.querySelectorAll("nav a").length, tables: document.querySelectorAll("article table").length, at: Math.round(document.querySelector("#what-it-costs").getBoundingClientRect().top), code: document.querySelector("article table code").textContent };`);
  ok("the guide opens at the right place", guide.titles >= 8 && guide.tables >= 4 && Math.abs(guide.at - 60) < 40 && guide.code === "{{message}}", guide);
  await picture(page, "guide");
  ok("the guide shows the welcome again", await page.run(`await click("Show the welcome again"); await until(() => title() === "Welcome to Crossexam"); await click("Skip all this"); await until(() => !document.querySelector("dialog[open]")); return location.hash === "";`));

  // Somebody else's browser on the same computer, and the same link used twice.
  const stranger = await open(copy.url);
  const seen = await stranger.run(`await click("Sign in"); await until(() => title() === "Sign in"); return { me: await get("/me"), agents: (await get("/agents")).map((a) => a.name), note: top().textContent.includes("This browser is not signed in"), box: !!top().querySelector("input") };`);
  ok("another browser only sees the examples", !seen.me.owner && !seen.agents.includes("My shop helper") && seen.note && !seen.box, seen);
  await picture(stranger, "stranger");

  const removed = await page.run(`await fetch("/api/key", { method: "DELETE" }); return get("/me");`);
  const taken = folder("taken");
  const beside = await start(taken, 47901, model.url, script);
  ok("a taken address is no problem", beside.url !== copy.url && (await fetch(`${beside.url}/api/me`)).ok, beside.url);
  ok("the key can be removed", !removed.modelReady && !removed.keySaved, removed);
  const keys = statSync(join(home, "keys.json")).mode & 0o777;
  ok("only this account can read the secrets", process.platform === "win32" || keys === 0o600, keys.toString(8));
}

/** Stopping in the middle of a real run, and coming back. */
async function stopAndReturn() {
  const home = folder("again");
  const before = await start(home, 47902, model.url, script);
  const page = await open(before.link);
  await page.run(`await until(() => title() === "Welcome to Crossexam"); const send = (method, path, body) => fetch("/api" + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    await send("PUT", "/key", { key: "good-key" });
    const own = await send("POST", "/agents", { name: "Night shift", category: "support", spec: "It must never promise a refund to anybody. Shipping takes three days.", connection: { kind: "claude", model: "claude-haiku-5-5", prompt: "You are a shop helper." } });
    setTimeout(() => location.assign("/" + own.id + "/conversations"), 50);`);
  const id = await page.run(`await until(() => location.pathname.startsWith("/agt_") && document.querySelector(".top")); await click("Run tests"); await until(() => title()?.startsWith("Run tests on Night shift")); await type(top().querySelector("input[type=number]"), "3");
    await click("Start run"); const [{ run }] = await until(async () => { const l = await get("/runs/live"); return l.length && l; });
    await until(async () => (await get("/runs/" + run.id)).conversations.some((c) => c.turns.length)); return run.id;`);
  const code = await before.stop();
  ok("closing its window ends it cleanly", code === 0, code);

  // The same browser, with no link: the cookie is still good.
  const after = await start(home, 47902, model.url, script);
  await page.go(`${after.url}/`);
  const back = await page.run(`await until(() => document.querySelector(".panes, .hero")); return { me: await get("/me"), welcome: !!document.querySelector("dialog[open]"), agents: (await get("/agents")).map((a) => a.name) };`);
  ok("the key, the agent and the sign-in are still there, and no welcome", back.me.owner && back.me.modelReady && !back.welcome && back.agents.includes("Night shift"), back);
  const run = await page.run(`const d = await until(async () => { const x = await get("/runs/${id}"); return !["running", "preparing"].includes(x.run.status) && x; }, 25000); return { status: d.run.status, chats: d.conversations.map((c) => c.status) };`);
  ok("a run carries on after stopping", run.status === "done" && run.chats.length === 3 && run.chats.every((s: string) => s === "done"), run);
  ok("the first steps go away once all are done", await page.run(`await until(() => !document.querySelector(".first-steps"), 5000); return true;`));
  await picture(page, "results"); await page.look("dark"); await picture(page, "dark"); await page.size(390, 800); await picture(page, "phone");

  // Starting it twice opens the one that is running. An old link does nothing.
  const twice = await start(home, 47902, model.url, script);
  ok("starting it twice opens the one that is running", twice.link === after.link && twice.said().includes("already running"), twice.said());
  const old = await open(before.link);
  ok("an old link no longer signs anybody in", !(await old.run(`await until(() => document.querySelector(".top")); return get("/me");`)).owner);
  const file = readFileSync(join(home, "keys.json"), "utf8");
  ok("the Claude key is not in the secrets file", !file.includes("good-key"), "it is");
}

/** When it cannot start, it says so. */
async function brokenStart() {
  const home = folder("broken");
  writeFileSync(join(home, "data"), "a file where a folder should be");
  const why = await start(home, 47903, model.url, script).then(() => "it started", (e: Error) => e.message);
  ok("a start that fails is explained", /^Ended with 1: (.*\n)*Crossexam could not start: .*\nIts data is in /.test(why), why);
}

try {
  // The first one builds the pages if they changed, so the others wait for it.
  await brokenStart();
  await Promise.all([firstStart(), stopAndReturn()]);
  ok("no errors in any page", !problems.length, problems);
} catch (e) {
  failures.push((e as Error).stack!);
} finally {
  await clear();
  model.close();
}
console.log(`${passed} passed, ${failures.length} failed`);
failures.forEach((f) => console.log(`  ${f}`));
process.exit(failures.length ? 1 : 0);
