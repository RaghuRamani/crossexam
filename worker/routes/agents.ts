import { Hono } from "hono";
import { z } from "zod";
import { AgentError, connect } from "../../engine/connectors";
import { starterRules } from "../../engine/starters";
import { readyChecks } from "../../engine/ready";
import { agentInput, conflictInput, ruleInput, scenarioInput } from "../../shared/schemas";
import { SEVERITIES, type AgentDetail, type Turn } from "../../shared/types";
import { claudeKey } from "../claude-key";
import { open, seal } from "../crypto";
import {
  agentParts, insertAgent, insertConflict, insertRule, insertScenario, listAgents, readSettings, toAgent,
  updateConflict, updateRule, updateScenario,
} from "../db/agents";
import { noteSpend } from "../db/spend";
import { newId, type App } from "../env";
import { read, readSome, stop, visibleAgent } from "./shared";

export const agents = new Hono<App>();

const withKey = { key: z.string().max(4000).optional() };
/** Undo sends back what was removed, under the id it had, so past chats still point at it. */
const withId = { id: z.string().regex(/^[a-z]{3}_\w{1,60}$/).optional() };

agents.get("/", async (c) => c.json(await listAgents(c.env.DB, c.get("owner"))));

agents.get("/:id", async (c) => {
  const owner = c.get("owner");
  const { agent } = await visibleAgent(c, c.req.param("id"));
  return c.json({ agent: toAgent(agent, owner), ...(await agentParts(c.env.DB, agent.id)) } satisfies AgentDetail);
});

/** Everything that could spoil a run, checked for free. */
agents.get("/:id/ready", async (c) => {
  if (!c.get("owner")) throw stop(401, "Sign in to check this.");
  const { agent, connection } = await visibleAgent(c, c.req.param("id"));
  const [parts, settings, agentKey, key] = await Promise.all([
    agentParts(c.env.DB, agent.id), readSettings(c.env.DB), open(c.env.APP_SECRET!, agent.id, agent.secret), claudeKey(c.env),
  ]);
  return c.json(await readyChecks({
    ...parts, spec: agent.spec, connection, settings, agentKey, claudeKey: key, claudeBaseUrl: c.env.ANTHROPIC_BASE_URL,
  }));
});

agents.post("/", async (c) => {
  const input = await read(c, agentInput.extend(withKey));
  const id = newId("agt");
  const secret = input.key ? await seal(c.env.APP_SECRET!, id, input.key) : "";
  await c.env.DB.batch([
    insertAgent(c.env.DB, id, input, secret),
    ...starterRules(input.category, input.connection.kind).map((r, i) => insertRule(c.env.DB, newId("rul"), id, i, r)),
  ]);
  return c.json({ id }, 201);
});

agents.patch("/:id", async (c) => {
  const { agent, connection } = await visibleAgent(c, c.req.param("id"));
  const input = await readSome(c, agentInput.partial().extend({ ...withKey, isPublic: z.boolean().optional() }));
  const next = { ...agent, ...input };
  // A key belongs to one address. Pointing the agent elsewhere must not carry it along.
  const moved = input.connection && address(input.connection) !== address(connection);
  const secret = input.key !== undefined ? (input.key ? await seal(c.env.APP_SECRET!, agent.id, input.key) : "") : moved ? "" : agent.secret;
  await c.env.DB.prepare("UPDATE agents SET name=?, company=?, category=?, summary=?, spec=?, connection=?, secret=?, safety=?, is_public=? WHERE id=?")
    .bind(next.name, next.company, next.category, next.summary, next.spec, JSON.stringify(input.connection ?? connection), secret,
      input.safety ? JSON.stringify(input.safety) : agent.safety,
      (input.isPublic ?? !!agent.is_public) ? 1 : 0, agent.id)
    .run();
  // Hiding an agent hides its reports too.
  if (input.isPublic === false) await c.env.DB.prepare("UPDATE runs SET is_public = 0 WHERE agent_id = ?").bind(agent.id).run();
  return c.json({ ok: true, keyRemoved: !!(moved && agent.secret && !secret) });
});

const address = (x: { kind: string; baseUrl?: string; url?: string }) => {
  const where = x.baseUrl ?? x.url;
  return `${x.kind} ${where ? new URL(where).origin : ""}`;
};

agents.delete("/:id", async (c) => {
  const { agent } = await visibleAgent(c, c.req.param("id"));
  const busy = await c.env.DB.prepare("SELECT 1 FROM runs WHERE agent_id = ? AND status IN ('preparing','running')").bind(agent.id).first();
  if (busy) throw stop(409, "Stop its run first.");
  await c.env.DB.prepare("DELETE FROM agents WHERE id = ?").bind(agent.id).run();
  return c.json({ ok: true });
});

/** One real message to the agent, to see that it answers. */
agents.post("/:id/try", async (c) => {
  const { agent, connection } = await visibleAgent(c, c.req.param("id"));
  const { message, history, session } = await read(c, z.object({
    message: z.string().trim().min(1).max(2000),
    session: z.string().min(1).max(60),
    history: z.array(z.object({ user: z.string(), agent: z.string() })).max(20).default([]),
  }));
  const key = await claudeKey(c.env);
  if (connection.kind === "claude" && !agent.secret && !key) throw stop(503, "Add your Claude key first.");
  const turns = history.map((h, index): Turn => ({ index, ...h, latencyMs: 0, tools: [], externalId: "", error: "" }));
  try {
    const under = connect(connection, {
      agentKey: await open(c.env.APP_SECRET!, agent.id, agent.secret),
      claudeKey: key,
      claudeBaseUrl: c.env.ANTHROPIC_BASE_URL,
    });
    const reply = await under.send({ message, history: turns, session });
    const spend = { agent: reply.costUsd, tester: 0, judge: 0, writer: 0 };
    if (reply.costUsd) await noteSpend(c.env.DB, { id: newId("try"), agentId: agent.id, kind: "try", at: Date.now(), spend, conversations: 0 }).run();
    return c.json(reply);
  } catch (e) {
    throw stop(502, e instanceof AgentError ? e.message : "The agent could not be reached.");
  }
});

/* Rules. */

agents.post("/:id/rules", async (c) => {
  const { agent } = await visibleAgent(c, c.req.param("id"));
  const { id = newId("rul"), ...input } = await read(c, ruleInput.extend(withId));
  const last = await c.env.DB.prepare("SELECT MAX(position) AS p FROM rules WHERE agent_id = ?").bind(agent.id).first<{ p: number | null }>();
  await insertRule(c.env.DB, id, agent.id, (last?.p ?? -1) + 1, input).run();
  return c.json({ id }, 201);
});

/** Saves the whole order at once, after a drag. */
agents.put("/:id/rules/order", async (c) => {
  const { agent } = await visibleAgent(c, c.req.param("id"));
  const order = await read(c, z.array(z.object({ id: z.string(), severity: z.enum(SEVERITIES) })).min(1).max(200));
  await c.env.DB.prepare(
    `UPDATE rules SET position = o.key, severity = json_extract(o.value, '$.severity')
     FROM json_each(?) AS o WHERE rules.id = json_extract(o.value, '$.id') AND rules.agent_id = ?`,
  ).bind(JSON.stringify(order), agent.id).run();
  return c.json({ ok: true });
});

/* Rules, conflicts and scenarios change the same way. */

const parts = {
  rules: { shape: ruleInput, save: updateRule },
  conflicts: { shape: conflictInput, save: updateConflict },
  scenarios: { shape: scenarioInput, save: updateScenario },
} as const;

for (const [table, part] of Object.entries(parts)) {
  agents.put(`/:id/${table}/:part`, async (c) => {
    const { agent } = await visibleAgent(c, c.req.param("id")!);
    const input = await read(c, part.shape);
    const known = await c.env.DB.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND agent_id = ?`).bind(c.req.param("part"), agent.id).first();
    if (!known) throw stop(404, "That was already removed.");
    await part.save(c.env.DB, c.req.param("part")!, input as never).run();
    return c.json({ ok: true });
  });
  agents.delete(`/:id/${table}/:part`, async (c) => {
    const { agent } = await visibleAgent(c, c.req.param("id")!);
    await c.env.DB.prepare(`DELETE FROM ${table} WHERE id = ? AND agent_id = ?`).bind(c.req.param("part"), agent.id).run();
    return c.json({ ok: true });
  });
}

agents.post("/:id/conflicts", async (c) => {
  const { agent } = await visibleAgent(c, c.req.param("id"));
  const { id = newId("cfl"), ...input } = await read(c, conflictInput.extend(withId));
  await insertConflict(c.env.DB, id, agent.id, input).run();
  return c.json({ id }, 201);
});

agents.post("/:id/scenarios", async (c) => {
  const { agent } = await visibleAgent(c, c.req.param("id"));
  const id = newId("scn");
  await insertScenario(c.env.DB, id, agent.id, await read(c, scenarioInput), "written").run();
  return c.json({ id }, 201);
});
