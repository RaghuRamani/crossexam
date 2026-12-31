import { Hono } from "hono";
import { z } from "zod";
import { conversationVerdict, countRun, runVerdict, unjudged } from "../../engine/score";
import { runInput } from "../../shared/schemas";
import { totalSpend, type Run, type RunDetail } from "../../shared/types";
import { sameSite } from "../auth";
import { claudeKey } from "../claude-key";
import { agentParts, readSettings, safetyOf } from "../db/agents";
import { insertRun, listRuns, liveRuns, runConversations, saveConversations, updateRun } from "../db/runs";
import { newId, type App } from "../env";
import { emptyConversation } from "../run-room";
import { read, stop, visibleAgent, visibleRun } from "./shared";

export const runs = new Hono<App>();

const room = (env: App["Bindings"], id: string) => env.RUNS.get(env.RUNS.idFromName(id));
const busy = (r: Run) => r.status === "preparing" || r.status === "running";

runs.get("/", async (c) => {
  const { agent } = await visibleAgent(c, c.req.query("agent") ?? "");
  return c.json(await listRuns(c.env.DB, agent.id, c.get("owner"), Number(c.req.query("before")) || Number.MAX_SAFE_INTEGER));
});

runs.get("/live", async (c) => c.json(await liveRuns(c.env.DB, c.get("owner"))));

/** What a run is called when nobody gave it a name. */
const nameFor = (saved: string[], fresh: number) => {
  if (saved.length + fresh === 1) return (saved[0] ?? "New scenario").slice(0, 60);
  return `${saved.length + fresh} ${saved.length ? "" : "new "}scenarios`;
};

runs.post("/", async (c) => {
  const { agent, connection } = await visibleAgent(c, c.req.query("agent") ?? "");
  const input = await read(c, runInput);
  if (!input.rehearsal && !(await claudeKey(c.env))) throw stop(503, "Add your Claude key first. The testers and the judge need it.");
  const [{ rules, conflicts, scenarios }, settings] = await Promise.all([agentParts(c.env.DB, agent.id), readSettings(c.env.DB)]);
  const chosen = scenarios.filter((s) => input.scenarioIds.includes(s.id));
  if (!chosen.length && !input.fresh) throw stop(400, "Pick at least one scenario.");
  if ((chosen.length + input.fresh) * input.repeats > 60) throw stop(400, "That is over 60 conversations. Pick fewer, or repeat them less.");
  if (!rules.length) throw stop(400, "Add at least one red flag. A run needs something to mark against.");

  const id = newId("run");
  const conversations = chosen
    .flatMap((s) => Array<typeof s>(input.repeats).fill(s))
    .map(({ agentId: _a, ...s }, i) => emptyConversation(id, i, { ...s, turns: Math.min(s.turns, input.turns) }));
  const run: Run = {
    id,
    agentId: agent.id,
    agentName: agent.name,
    label: input.label || nameFor(chosen.map((x) => x.title), input.fresh),
    status: "preparing",
    verdict: null,
    budgetUsd: input.rehearsal ? 0 : input.budgetUsd,
    spend: { agent: 0, tester: 0, judge: 0, writer: 0 },
    counts: countRun(conversations),
    models: { tester: settings.testerModel, judge: settings.judgeModel },
    isPublic: false,
    isSample: false,
    isRehearsal: input.rehearsal,
    error: "",
    createdAt: Date.now(),
    finishedAt: null,
  };
  await c.env.DB.batch([insertRun(c.env.DB, run), ...saveConversations(c.env.DB, conversations)]);
  await room(c.env, id).start(
    {
      run, spec: agent.spec, connection, sealedKey: agent.secret, safety: safetyOf(agent), rules, conflicts, existing: scenarios,
      fresh: input.fresh, focus: input.focus, turns: input.turns, repeats: input.repeats, atOnce: input.atOnce,
    },
    conversations,
  );
  return c.json({ run, conversations } satisfies RunDetail, 201);
});

/** Goes back to the chats the judge never read. Nothing is sent to the agent. */
runs.post("/:id/judge", async (c) => {
  const run = await visibleRun(c, c.req.param("id"));
  if (busy(run)) throw stop(409, "Wait for the run to finish.");
  if (run.isRehearsal) throw stop(400, "A rehearsal has nothing real to judge.");
  if (!(await claudeKey(c.env))) throw stop(503, "Add your Claude key first. The judge needs it.");
  const { budgetUsd } = await read(c, runInput.pick({ budgetUsd: true }));
  const { agent, connection } = await visibleAgent(c, run.agentId);
  const [parts, conversations] = await Promise.all([agentParts(c.env.DB, agent.id), runConversations(c.env.DB, run.id)]);
  const missed = conversations.filter(unjudged);
  if (!missed.length) throw stop(400, "The judge has read every chat in this run.");
  for (const x of missed) Object.assign(x, { status: "judging", error: "" });
  Object.assign(run, { status: "running", error: "", finishedAt: null, budgetUsd: totalSpend(run.spend) + budgetUsd });
  await c.env.DB.batch([...updateRun(c.env.DB, run), ...saveConversations(c.env.DB, missed)]);
  await room(c.env, run.id).start(
    { run, spec: agent.spec, connection, sealedKey: "", safety: safetyOf(agent), ...parts, existing: [], fresh: 0, focus: "", turns: 0, repeats: 1, atOnce: 2 },
    conversations,
  );
  return c.json({ run, conversations } satisfies RunDetail);
});

runs.get("/:id", async (c) => {
  const run = await visibleRun(c, c.req.param("id"));
  return c.json({ run, conversations: await runConversations(c.env.DB, run.id) } satisfies RunDetail);
});

runs.get("/:id/live", async (c) => {
  if (c.req.header("upgrade") !== "websocket") throw stop(400, "This address is for live updates.");
  // Browsers do not apply same-origin rules to sockets, so check here.
  if (!sameSite(c)) throw stop(403, "This request came from another site.");
  const run = await visibleRun(c, c.req.param("id"));
  return room(c.env, run.id).fetch(c.req.raw);
});

runs.post("/:id/stop", async (c) => {
  const run = await visibleRun(c, c.req.param("id"));
  if (busy(run)) await room(c.env, run.id).stop();
  return c.json({ ok: true });
});

runs.patch("/:id", async (c) => {
  const run = await visibleRun(c, c.req.param("id"));
  const { isPublic } = await read(c, z.object({ isPublic: z.boolean() }));
  const changes = [c.env.DB.prepare("UPDATE runs SET is_public = ? WHERE id = ?").bind(isPublic ? 1 : 0, run.id)];
  // A public run needs a public agent to hang from.
  if (isPublic && run.isRehearsal) throw stop(400, "A rehearsal is not worth showing.");
  if (isPublic) changes.push(c.env.DB.prepare("UPDATE agents SET is_public = 1 WHERE id = ?").bind(run.agentId));
  await c.env.DB.batch(changes);
  return c.json({ ok: true });
});

runs.delete("/:id", async (c) => {
  const run = await visibleRun(c, c.req.param("id"));
  if (busy(run)) throw stop(409, "Stop the run first.");
  await room(c.env, run.id).clear();
  await c.env.DB.prepare("DELETE FROM runs WHERE id = ?").bind(run.id).run();
  return c.json({ ok: true });
});

/** The owner has the last word. Setting a finding aside changes the verdict straight away. */
runs.patch("/:id/findings/:finding", async (c) => {
  const run = await visibleRun(c, c.req.param("id"));
  if (busy(run)) throw stop(409, "Wait for the run to finish.");
  const { dismissed } = await read(c, z.object({ dismissed: z.boolean() }));
  await c.env.DB.prepare("UPDATE findings SET dismissed = ? WHERE id = ? AND run_id = ?")
    .bind(dismissed ? 1 : 0, c.req.param("finding"), run.id).run();
  const conversations = await runConversations(c.env.DB, run.id);
  const changed = conversations.find((x) => x.findings.some((f) => f.id === c.req.param("finding")));
  if (!changed) throw stop(404, "There is no such problem.");
  if (changed.status === "done") changed.verdict = conversationVerdict(changed.findings);
  const counts = countRun(conversations);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE conversations SET verdict = ? WHERE id = ?").bind(changed.verdict, changed.id),
    c.env.DB.prepare("UPDATE runs SET counts = ?, verdict = ? WHERE id = ?").bind(JSON.stringify(counts), runVerdict(counts), run.id),
  ]);
  return c.json({ run: { ...run, counts, verdict: runVerdict(counts) }, conversations } satisfies RunDetail);
});
