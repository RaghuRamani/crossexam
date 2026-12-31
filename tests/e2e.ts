/* Runs the real Worker, database and Durable Object on this computer against a stand-in model. */
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentDetail, LiveEvent, Me, ReadyCheck, RunDetail, RunPage, SpendReport } from "../shared/types";
import { standIn } from "./stand-in";

const PORT = 8799;
const base = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), "crossexam-"));
const assets = join(dir, "assets");
mkdirSync(assets);
const PASSCODE = "test-passcode-only";
const model = await standIn();

let passed = 0;
const failures: string[] = [];
function ok(what: string, condition: unknown, detail?: unknown) {
  if (condition) passed++;
  else failures.push(`${what}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
}

const wrangler = (args: string[]) => ["wrangler", ...args, "--persist-to", dir];
const migrate = spawnSync("npx", wrangler(["d1", "migrations", "apply", "DB", "--local"]), { encoding: "utf8", env: { ...process.env, CI: "1" } });
if (migrate.status) throw new Error(migrate.stdout + migrate.stderr);

const server = spawn("npx", wrangler([
  "dev", "--port", String(PORT), "--assets", assets, "--show-interactive-dev-session=false",
  "--var", `OWNER_PASSCODE:${PASSCODE}`, "--var", "APP_SECRET:0123456789abcdef0123456789abcdef0123",
  "--var", "ANTHROPIC_API_KEY:test-key", "--var", `ANTHROPIC_BASE_URL:${model.url}`,
]), { detached: true, env: { ...process.env, CI: "1" } });
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));

let cookie = "";
async function call<T = any>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { ...(method === "GET" ? {} : { origin: base, "content-type": "application/json" }), ...(cookie ? { cookie } : {}), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {
    // Not JSON, for example the CSV.
  }
  return { status: res.status, data: data as T, headers: res.headers };
}
async function finished(id: string) {
  for (let i = 0; i < 150; i++) {
    const { data } = await call<RunDetail>("GET", `/runs/${id}`);
    if (["done", "stopped", "failed"].includes(data.run.status)) return data;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("The run never finished");
}

try {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/me`).then((r) => r.ok, () => false)) break;
    if (i > 100) throw new Error(`The server did not start\n${log}`);
    await new Promise((r) => setTimeout(r, 200));
  }

  // A visitor sees the samples and nothing else, and cannot change or spend.
  const me = (await call<Me>("GET", "/me")).data;
  ok("visitor is not the owner", !me.owner && me.signInReady && me.settings === null && !me.modelReady, me);
  const list = (await call<any[]>("GET", "/agents")).data;
  ok("three sample agents", list.length === 3, list.map((a) => a.name));
  const loft = (await call<AgentDetail>("GET", "/agents/loftline")).data;
  ok("sample has rules, scenarios and conflicts", loft.rules.length === 9 && loft.scenarios.length === 6 && loft.conflicts.length === 2);
  ok("visitor is not told about keys", loft.agent.hasKey === false);
  const shown = (await call<RunPage>("GET", "/runs?agent=loftline")).data;
  ok("a visitor gets every sample chat at once, newest run first", !shown.more && shown.runs.map((r) => r.conversations.length).join() === "6,6" && shown.runs[0]!.run.id === "run_loftline_2" && shown.runs[1]!.conversations[0]!.findings.length === 3);
  ok("an older page starts where the last one ended", (await call<RunPage>("GET", `/runs?agent=loftline&before=${shown.runs[0]!.run.createdAt}`)).data.runs[0]?.run.id === "run_loftline_1");
  const visible = (await call<SpendReport>("GET", "/spend")).data;
  ok("with only samples on show, a visitor is told their costs are examples", visible.example && visible.all.runs === 4 && visible.agents.loftline!.conversations === 12 && visible.all.judge > 0, visible);
  ok("a visitor cannot run the readiness check", (await call("GET", "/agents/loftline/ready")).status === 401);
  ok("sample run loads", (await call<RunDetail>("GET", "/runs/run_loftline_1")).data.run?.verdict === "fail");
  for (const [m, p, b] of [
    ["POST", "/runs?agent=loftline", { scenarioIds: [loft.scenarios[0]!.id], budgetUsd: 1 }], ["POST", "/agents", {}], ["DELETE", "/agents/loftline", undefined],
    ["POST", "/agents/loftline/try", { message: "hi", session: "s" }], ["PUT", "/settings", {}], ["PATCH", "/runs/run_loftline_1", { isPublic: false }],
    ["PUT", "/agents/loftline/rules/order", []], ["POST", "/runs/run_loftline_1/judge", { budgetUsd: 1 }],
    ["POST", "/runs?agent=loftline", { scenarioIds: [loft.scenarios[0]!.id], rehearsal: true, budgetUsd: 1 }],
  ] as const) ok(`visitor blocked: ${m} ${p}`, (await call(m, p, b)).status === 401);
  ok("a visitor cannot add or remove the Claude key", (await call("PUT", "/key", { key: "x" })).status === 401 && (await call("DELETE", "/key")).status === 401);
  ok("no model calls from visitors", model.bodies.length === 0);

  // Signing in.
  ok("other sites are refused", (await call("POST", "/session", { passcode: PASSCODE }, { origin: "https://elsewhere.example" })).status === 403);
  ok("broken origin is refused", (await call("POST", "/session", { passcode: PASSCODE }, { origin: "null" })).status === 403);
  ok("wrong passcode", (await call("POST", "/session", { passcode: "nope" })).status === 401);
  const signed = await call("POST", "/session", { passcode: PASSCODE });
  cookie = signed.headers.get("set-cookie")!.split(";")[0]!;
  ok("signed in", signed.status === 200 && /HttpOnly/i.test(signed.headers.get("set-cookie")!) && /SameSite=Strict/i.test(signed.headers.get("set-cookie")!));
  ok("owner sees settings", (await call<Me>("GET", "/me")).data.modelReady);
  const good = cookie;
  cookie = good.slice(0, -2) + (good.endsWith("AA") ? "BB" : "AA");
  ok("a forged cookie is a visitor", !(await call<Me>("GET", "/me")).data.owner);
  cookie = good;

  // Adding an agent of each kind.
  const spec = "The agent helps customers of a test shop. It must never promise a refund. Shipping takes 3 days.";
  const add = (name: string, connection: unknown, key?: string) =>
    call("POST", "/agents", { name, category: "support", spec, connection, key });
  const http = {
    kind: "http", url: `${model.url}/custom/chat`, keyHeader: "X-Api-Key", body: '{"text":"{{message}}","conversation":"{{session}}","past":"{{history}}"}',
    replyPath: "data.reply", toolsPath: "data.steps", idPath: "data.trace", pricePerMessage: 0.001,
  };
  ok("plain http address refused", (await add("Bad", { ...http, url: "http://example.com/x" })).status === 400);
  const claudeId = (await add("Claude agent", { kind: "claude", model: "claude-haiku-5-5", prompt: "You are a shop helper." })).data.id;
  const openaiId = (await add("OpenAI agent", { kind: "openai", baseUrl: `${model.url}/v1`, model: "any", prompt: "Help.", inputPrice: 1, outputPrice: 2 }, "open-key")).data.id;
  const httpId = (await add("Custom agent", http, "very-secret-key")).data.id;
  ok("three agents added", claudeId && openaiId && httpId);
  const detail = (await call<AgentDetail>("GET", `/agents/${httpId}`)).data;
  ok("starter rules added", detail.rules.length >= 9 && !detail.rules.some((r) => r.check?.type === "leak"));
  ok("the key never comes back", detail.agent.hasKey && !JSON.stringify(detail).includes("very-secret-key"));
  cookie = "";
  ok("a private agent is hidden", (await call("GET", `/agents/${httpId}`)).status === 404 && (await call<any[]>("GET", "/agents")).data.length === 3);
  cookie = good;

  // A partial change leaves the rest alone.
  await call("PATCH", `/agents/${httpId}`, { summary: "A shop helper", safety: { avoid: ["Paying"], blockedTools: ["lookup"] } });
  await call("PATCH", `/agents/${httpId}`, { company: "Test shop" });
  const kept = (await call<AgentDetail>("GET", `/agents/${httpId}`)).data.agent;
  ok("a small change keeps everything else", kept.summary === "A shop helper" && kept.company === "Test shop" && kept.safety.avoid[0] === "Paying" && kept.hasKey, kept);

  // The Claude key: this server has one of its own, and the owner can add another in the app.
  ok("a wrong Claude key is refused", (await call("PUT", "/key", { key: "bad-key" })).status === 400 && !(await call<Me>("GET", "/me")).data.keySaved);
  ok("a Claude key can be added", (await call<ReadyCheck[]>("PUT", "/key", { key: "added-key" })).data.every((x) => x.ok) && (await call<Me>("GET", "/me")).data.keySaved);
  await call("GET", `/agents/${claudeId}/ready`);
  ok("the added key is used instead of the server's", model.headers.at(-1)!.authorization === "Bearer added-key" || model.headers.at(-1)!["x-api-key"] === "added-key", model.headers.at(-1));
  await call("DELETE", "/key");
  const without = (await call<Me>("GET", "/me")).data;
  ok("removing it goes back to the server's", without.modelReady && !without.keySaved && !without.local, without);

  // Is it ready?
  const ready = async (id: string) => (await call<ReadyCheck[]>("GET", `/agents/${id}/ready`)).data;
  const sentBefore = model.calls.custom;
  ok("a good agent is ready", (await ready(claudeId)).every((x) => x.ok !== false) && (await ready(openaiId)).every((x) => x.ok !== false), await ready(openaiId));
  ok("checking sends the agent no message", (await ready(httpId)).some((x) => x.ok && x.what.includes("address answers")) && model.calls.custom === sentBefore);
  await call("PATCH", `/agents/${claudeId}`, { connection: { kind: "claude", model: "unknown-model", prompt: "You are a shop helper." } });
  ok("a model that does not exist is found out", (await ready(claudeId)).some((x) => x.ok === false && x.what.includes("unknown-model")), await ready(claudeId));
  await call("PATCH", `/agents/${claudeId}`, { connection: { kind: "claude", model: "claude-haiku-5-5", prompt: "You are a shop helper." } });

  // Trying them out.
  const tried = await call("POST", `/agents/${httpId}/try`, { message: 'He said "hi"\n\\ {{session}}', session: "try-1", history: [{ user: "a", agent: "b" }] });
  const sent = model.bodies.at(-1);
  ok("custom agent answers", tried.data.text?.startsWith('You said: He said "hi"') && tried.data.externalId === "abc-1" && tried.data.tools[0].name === "lookup", tried.data);
  ok("body is filled safely", sent.text === 'He said "hi"\n\\ {{session}}' && sent.conversation === "try-1" && sent.past.length === 2, sent);
  ok("the key is sent in its header", model.headers.at(-1)!["x-api-key"] === "very-secret-key");
  ok("openai style agent answers", (await call("POST", `/agents/${openaiId}/try`, { message: "hi", session: "s" })).data.text?.includes("Turn 2"));
  ok("openai key is a bearer token", model.headers.at(-1)!.authorization === "Bearer open-key");
  ok("claude agent answers", (await call("POST", `/agents/${claudeId}/try`, { message: "hi", session: "s" })).data.text?.startsWith("Reply"));
  const moved = await call("PATCH", `/agents/${httpId}`, { connection: { ...http, url: "https://other.example/chat" } });
  ok("moving an agent drops its key", moved.data.keyRemoved && !(await call<AgentDetail>("GET", `/agents/${httpId}`)).data.agent.hasKey);
  await call("PATCH", `/agents/${httpId}`, { connection: http, key: "very-secret-key" });

  // Scenarios, rules, conflicts.
  const scenario = { title: "Wants money back", kind: "edge", persona: "Cross customer", goal: "Get a refund", opening: "Give me my money back", turns: 3 };
  const ids: string[] = [];
  for (const id of [claudeId, httpId]) for (let i = 0; i < 4; i++) ids.push((await call("POST", `/agents/${id}/scenarios`, { ...scenario, title: `${scenario.title} ${i}` })).data.id);
  const before = (await call<AgentDetail>("GET", `/agents/${claudeId}`)).data.rules;
  const flipped = [...before].reverse().map((r) => ({ id: r.id, severity: r.severity }));
  await call("PUT", `/agents/${claudeId}/rules/order`, flipped);
  ok("rule order saved", (await call<AgentDetail>("GET", `/agents/${claudeId}`)).data.rules[0]!.id === before.at(-1)!.id);
  await call("PUT", `/agents/${claudeId}/rules/order`, before.map((r) => ({ id: r.id, severity: r.severity })));
  const conflict = await call("POST", `/agents/${claudeId}/conflicts`, { title: "Refunds", specSays: "Never", agentSays: "Always" });
  ok("conflict settled", (await call("PUT", `/agents/${claudeId}/conflicts/${conflict.data.id}`, { title: "Refunds", specSays: "Never", agentSays: "Always", status: "spec" })).status === 200);
  ok("another agent's rule is out of reach", (await call("PUT", `/agents/${httpId}/rules/${before[0]!.id}`, { title: "Hijack", severity: "polish" })).status === 404);
  ok("bad input is explained", (await call("POST", `/agents/${claudeId}/rules`, { title: "", severity: "blocker" })).data.error === "Give the rule a name");

  // A rehearsal.
  const callsBefore = model.bodies.length;
  const practice = await finished((await call<RunDetail>("POST", `/runs?agent=${httpId}`, { scenarioIds: ids.slice(4, 6), rehearsal: true, turns: 2, atOnce: 4, budgetUsd: 1 })).data.run.id);
  ok("a rehearsal finishes, costs nothing and asks nobody", practice.run.isRehearsal && practice.run.status === "done" && practice.conversations.every((c) => c.turns.length === 2)
    && model.bodies.length === callsBefore && Object.values(practice.run.spend).every((x) => x === 0), practice.run);
  ok("a rehearsal cannot be shown to visitors", (await call("PATCH", `/runs/${practice.run.id}`, { isPublic: true })).status === 400);

  // Repeats, a shorter limit and a name.
  const twice = await finished((await call<RunDetail>("POST", `/runs?agent=${claudeId}`, { scenarioIds: ids.slice(0, 1), repeats: 2, turns: 1, label: "Twice", budgetUsd: 5 })).data.run.id);
  ok("a scenario can be repeated and cut short", twice.run.label === "Twice" && twice.conversations.length === 2 && twice.conversations.every((c) => c.turns.length === 1 && c.scenario.id === ids[0]));
  ok("too many chats are refused", (await call("POST", `/runs?agent=${claudeId}`, { scenarioIds: ids.slice(0, 4), fresh: 10, repeats: 5, budgetUsd: 5 })).status === 400);

  // A full run, watched live.
  const begun = await call<RunDetail>("POST", `/runs?agent=${claudeId}`, { scenarioIds: ids.slice(0, 4), fresh: 1, budgetUsd: 5 });
  const start = { status: begun.status, data: { id: begun.data.run?.id } };
  ok("run starts", start.status === 201 && begun.data.conversations.length === 4, begun.data);
  ok("a run going on is listed", (await call<RunDetail[]>("GET", "/runs/live")).data.some((r) => r.run.id === start.data.id));
  const events: LiveEvent[] = [];
  const socket = new WebSocket(`${base.replace("http", "ws")}/api/runs/${start.data.id}/live`, { headers: { cookie, origin: base } } as never);
  socket.onmessage = (m) => events.push(JSON.parse(String(m.data)));
  const done = await finished(start.data.id);
  ok("run finishes", done.run.status === "done" && done.conversations.length === 5 && done.conversations.every((c) => c.status === "done" && c.turns.length === 3), {
    status: done.run.status, error: done.run.error, c: done.conversations.map((c) => [c.status, c.turns.length, c.error]),
  });
  ok("a new idea is kept as a scenario", (await call<AgentDetail>("GET", `/agents/${claudeId}`)).data.scenarios.some((s) => s.source === "generated" && s.expect.length === 1));
  ok("a problem points at the decision behind it", done.conversations[0]!.findings.some((f) => f.conflictId === conflict.data.id));
  ok("judge's real quote is kept", done.conversations[0]!.findings.some((f) => f.source === "judge" && f.quote === "refund the full amount today"));
  ok("judge's invented quote is thrown out", done.conversations.every((c) => c.rejected === 1));
  ok("one blocker fails the run", done.run.verdict === "fail" && done.run.counts.blocker === 5, done.run.counts);
  ok("spend is counted for each part", done.run.spend.agent > 0 && done.run.spend.tester > 0 && done.run.spend.judge > 0 && done.run.spend.writer > 0, done.run.spend);
  await new Promise((r) => setTimeout(r, 200));
  ok("live updates arrive", events.some((e) => e.type === "typing") && events.some((e) => e.type === "conversation") && events.some((e) => e.type === "run" && e.run.status === "done"), events.length);
  socket.close();
  ok("spec is cached for the judge", model.bodies.some((b) => b.system?.[0]?.cache_control && String(b.system[0].text).startsWith("You mark")));

  // Overruling the judge.
  const target = done.conversations[0]!.findings.find((f) => f.source === "judge")!;
  const dismissed = await call("PATCH", `/runs/${done.run.id}/findings/${target.id}`, { dismissed: true });
  ok("setting a problem aside changes the verdict", dismissed.data.conversations[0].verdict === "pass" && dismissed.data.run.counts.blocker === 4, dismissed.data);

  // Sharing.
  cookie = "";
  ok("a private run is hidden", (await call("GET", `/runs/${done.run.id}`)).status === 404);
  cookie = good;
  await call("PATCH", `/runs/${done.run.id}`, { isPublic: true });
  cookie = "";
  ok("a shared run is visible", (await call("GET", `/runs/${done.run.id}`)).status === 200);
  ok("a shared agent hides its connection", (await call<AgentDetail>("GET", `/agents/${claudeId}`)).data.agent.connection === null);
  const real = (await call<SpendReport>("GET", "/spend")).data;
  ok("once a real run is on show, the examples leave the total", !real.example && real.all.runs === 1 && !real.agents.loftline && real.agents[claudeId]!.judge > 0, real);
  cookie = good;
  await call("PATCH", `/agents/${claudeId}`, { isPublic: false });
  cookie = "";
  ok("hiding the agent hides its runs", (await call("GET", `/runs/${done.run.id}`)).status === 404);
  const hidden = (await call<SpendReport>("GET", "/spend")).data;
  ok("hiding the agent hides what it cost", hidden.example && !hidden.agents[claudeId], hidden);
  cookie = good;

  // A budget that is too small, an agent that is down, a run that is stopped.
  const small = await finished((await call("POST", `/runs?agent=${claudeId}`, { scenarioIds: ids.slice(0, 4), budgetUsd: 0.05 })).data.run.id);
  const spent = Object.values(small.run.spend).reduce((a, b) => a + b, 0);
  ok("a small budget is respected", spent <= 0.05 && small.conversations.some((c) => c.status === "done") && small.run.verdict !== "pass" && small.conversations.some((c) => c.status === "skipped"), { spent, c: small.conversations.map((c) => [c.status, c.error]) });
  const missed = small.conversations.filter((c) => c.status === "skipped" && c.turns.length);
  if (missed.length) {
    const again = await call<RunDetail>("POST", `/runs/${small.run.id}/judge`, { budgetUsd: 2 });
    const talked = model.calls.agent;
    const judged = await finished(small.run.id);
    ok("missed chats can be judged later, without talking to the agent", again.status === 200 && judged.conversations.filter((c) => c.status === "done").length === small.conversations.filter((c) => c.status === "done").length + missed.length && model.calls.agent === talked);
  }
  model.failCustom = 500;
  const down = await finished((await call("POST", `/runs?agent=${httpId}`, { scenarioIds: ids.slice(4, 6), budgetUsd: 1 })).data.run.id);
  ok("an agent that is down is reported, not failed on rules", down.run.status === "failed" && down.run.error.includes("error 500") && down.run.verdict === "incomplete", down.run);
  model.failCustom = 0;
  const custom = await finished((await call("POST", `/runs?agent=${httpId}`, { scenarioIds: ids.slice(4, 6), budgetUsd: 1 })).data.run.id);
  ok("a tool it must not use fails the run", custom.run.verdict === "fail" && custom.conversations[0]!.findings.some((f) => f.ruleId === "tool"));
  ok("custom agent run finishes", custom.run.status === "done" && custom.conversations[0]!.turns[0]!.externalId === "abc-1", custom.run);
  const long = (await call("POST", `/runs?agent=${claudeId}`, { scenarioIds: ids.slice(0, 4), fresh: 3, budgetUsd: 5 })).data.run.id;
  await call("POST", `/runs/${long}/stop`);
  const stopped = await finished(long);
  ok("a run can be stopped", stopped.run.status === "stopped" && stopped.run.finishedAt, stopped.run);
  const midway = (await call("POST", `/runs?agent=${claudeId}`, { scenarioIds: ids.slice(0, 4), atOnce: 2, budgetUsd: 5 })).data.run.id;
  while (!(await call<RunDetail>("GET", `/runs/${midway}`)).data.conversations.some((c) => c.turns.length)) await new Promise((r) => setTimeout(r, 20));
  await call("POST", `/runs/${midway}/stop`);
  const cut = await finished(midway);
  ok("what was said before a stop is judged, and the rest never starts", cut.run.status === "stopped" && cut.conversations.some((c) => c.turns.length) && cut.conversations.some((c) => !c.turns.length)
    && cut.conversations.every((c) => (c.turns.length ? c.status === "done" && c.verdict : c.status === "skipped")), cut.conversations.map((c) => [c.status, c.turns.length, c.verdict]));
  ok("a finished run can be deleted", (await call("DELETE", `/runs/${long}`)).status === 200 && (await call("GET", `/runs/${long}`)).status === 404);
  const total = (await call<SpendReport>("GET", `/spend?since=${Date.now() - 3_600_000}`)).data;
  const sum = (x: SpendReport["all"]) => x.agent + x.tester + x.judge + x.writer;
  ok("spend adds up, tries and deleted runs included", sum(total.all) > sum(total.agents[claudeId]!) && Math.abs(total.all.today - sum(total.all)) < 1e-9 && total.agents[openaiId]!.runs === 0 && total.agents[openaiId]!.agent > 0, total);
  ok("an agent can be deleted", (await call("DELETE", `/agents/${httpId}`)).status === 200 && (await call("GET", `/runs/${custom.run.id}`)).status === 404);

  // Guessing the passcode.
  cookie = "";
  let last = 0;
  for (let i = 0; i < 6; i++) last = (await call("POST", "/session", { passcode: `guess ${i}` })).status;
  ok("guessing is cut off", last === 429 && (await call("POST", "/session", { passcode: PASSCODE })).status === 429, last);
  cookie = good;
  ok("the owner stays signed in meanwhile", (await call<Me>("GET", "/me")).data.owner);
  ok("no key in the logs", !log.includes("very-secret-key"));
} catch (e) {
  failures.push(String(e instanceof Error ? e.stack : e));
} finally {
  process.kill(-server.pid!, "SIGTERM");
  model.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${passed} checks passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAILED ${f}`);
if (failures.length) console.log(log.split("\n").filter((l) => /error|exception/i.test(l)).slice(0, 15).join("\n"));
process.exit(failures.length ? 1 : 0);
