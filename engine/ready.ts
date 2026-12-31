import type { Conflict, Connection, ReadyCheck, Rule, Scenario, Settings } from "../shared/types";
import { claudeClient, explain } from "./claude";
import { modelName } from "./pricing";
import { words } from "./text";

/* Looks for everything that would spoil a run, without spending anything. */

export interface ReadyInput {
  spec: string;
  connection: Connection;
  rules: Rule[];
  conflicts: Conflict[];
  scenarios: Scenario[];
  settings: Settings;
  /** The key saved with the agent, opened. */
  agentKey: string;
  claudeKey: string;
  claudeBaseUrl?: string;
}

const many = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

export async function readyChecks(x: ReadyInput): Promise<ReadyCheck[]> {
  const [models, agent] = await Promise.all([modelChecks(x), agentCheck(x)]);
  const checks: ReadyCheck[] = [...models, ...agent];
  const length = words(x.spec).length;
  checks.push(length < 60
    ? { ok: null, what: `The spec has only ${many(length, "word")}`, fix: "The judge can only hold the agent to what is written there." }
    : { ok: true, what: `The spec has ${many(length, "word")}` });
  checks.push(x.rules.length
    ? { ok: true, what: `${many(x.rules.length, "red flag")} to check against` }
    : { ok: false, what: "There are no red flags", fix: "Add one in Rules. A run needs something to mark against." });
  if (!x.scenarios.length) checks.push({ ok: null, what: "No scenarios yet", fix: "Write one, or ask for new ones in Run tests." });
  const open = x.conflicts.filter((c) => c.status === "open").length;
  if (open) checks.push({ ok: null, what: `${many(open, "decision")} waiting for you`, fix: "Until you decide, the spec wins." });
  if (x.connection.kind === "http" && x.rules.some((r) => r.check?.type === "leak")) {
    checks.push({ ok: null, what: "One rule can never fire", fix: "This agent keeps its instructions to itself, so the check for repeating them has nothing to compare with." });
  }
  return checks;
}

/** Asking what a model is called costs nothing, and only works with a good key. */
export async function keyChecks(claudeKey: string, models: string[], claudeBaseUrl?: string): Promise<ReadyCheck[]> {
  const needed = [...new Set(models)];
  const client = claudeClient(claudeKey, claudeBaseUrl);
  const answers = await Promise.all(needed.map((id) => client.models.retrieve(id).then(() => null, (e) => ({ id, message: explain(e).message }))));
  const bad = answers.filter((a) => a !== null);
  if (!bad.length) return [{ ok: true, what: "The Claude key works, and so do the models" }];
  if (bad.length === needed.length) return [{ ok: false, what: "The Claude key does not work", fix: bad[0]!.message }];
  return [{ ok: true, what: "The Claude key works" }, ...bad.map((b) => ({ ok: false, what: `${modelName(b.id)} cannot be used`, fix: b.message }))];
}

async function modelChecks({ settings, connection, claudeKey, claudeBaseUrl }: ReadyInput): Promise<ReadyCheck[]> {
  if (!claudeKey) {
    return [{ ok: false, what: "The Claude key is missing", fix: "The testers and the judge need it. Free rehearsals work without it. Settings says how to add it." }];
  }
  return keyChecks(claudeKey, [settings.testerModel, settings.judgeModel, ...(connection.kind === "claude" ? [connection.model] : [])], claudeBaseUrl);
}

async function agentCheck({ connection: c, agentKey }: ReadyInput): Promise<ReadyCheck[]> {
  if (c.kind === "claude") return [{ ok: true, what: `Its instructions run on ${modelName(c.model)}` }];
  const checks: ReadyCheck[] = agentKey ? [] : [{ ok: null, what: "No key is saved for this agent", fix: "That is fine if its address is open to everyone." }];
  // A list of models is free to ask for. A custom address only gets a knock, never a message.
  const status = c.kind === "openai"
    ? await knock(`${c.baseUrl.replace(/\/+$/, "").replace(/\/chat\/completions$/, "")}/models`, { headers: agentKey ? { authorization: `Bearer ${agentKey}` } : {} })
    : await knock(c.url, { method: "HEAD" });
  if (status === null) return [{ ok: false, what: "Nothing answers at the agent's address", fix: "Check the address under Connection, and that the agent is running." }, ...checks];
  if (c.kind === "openai" && (status === 401 || status === 403)) return [{ ok: false, what: "The agent's address rejects the key", fix: "Enter it again under Connection." }];
  return [{ ok: true, what: "The agent's address answers" }, ...checks];
}

const knock = (url: string, init: RequestInit) =>
  fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(8000) }).then((r) => r.status, () => null);
