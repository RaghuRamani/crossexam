import { DurableObject } from "cloudflare:workers";
import { Budget } from "../engine/budget";
import { claudeClient, claudePanel, ModelError } from "../engine/claude";
import { connect, promptOf } from "../engine/connectors";
import { rehearsalAgent, rehearsalPanel } from "../engine/rehearsal";
import { countRun, runVerdict } from "../engine/score";
import { judgeEstimate, step, turnEstimate, type Exam } from "../engine/session";
import { writeScenarios } from "../engine/writer";
import type { Conflict, Connection, Conversation, LiveEvent, Rule, Run, Safety, Scenario } from "../shared/types";
import { claudeKey } from "./claude-key";
import { open } from "./crypto";
import { insertScenario } from "./db/agents";
import { saveConversations, updateRun } from "./db/runs";
import { newId, type Env } from "./env";

/** Everything a run needs, frozen when it starts. Later edits do not change a run in progress. */
export interface RunPlan {
  run: Run;
  spec: string;
  connection: Connection;
  /** Still encrypted. Opened only in memory, for the length of one step. */
  sealedKey: string;
  safety: Safety;
  rules: Rule[];
  conflicts: Conflict[];
  existing: Pick<Scenario, "title" | "goal">[];
  fresh: number;
  focus: string;
  /** The longest any chat may go. */
  turns: number;
  repeats: number;
  atOnce: number;
}

const OVER: Conversation["status"][] = ["done", "error", "skipped"];
const FINISHED: Run["status"][] = ["done", "stopped", "failed"];
const isOpen = (c: Conversation) => !OVER.includes(c.status);

/**
 * One of these exists per run. It is a small server with its own storage: an alarm moves
 * every open conversation one step forward, saves, and sets the next alarm. Nothing waits
 * on a browser, a restart loses at most one turn, and each step gets a fresh allowance of
 * network requests, which is what lets long runs fit on Cloudflare's free plan.
 */
export class RunRoom extends DurableObject<Env> {
  private stopping = false;
  private gone = false;

  async start(plan: RunPlan, conversations: Conversation[]) {
    this.stopping = false;
    await this.ctx.storage.put("plan", plan);
    await this.saveOrder(conversations);
    await this.ctx.storage.setAlarm(Date.now());
  }

  /** No new messages from now on. What was said so far is still judged. */
  async stop() {
    this.stopping = true;
    await this.ctx.storage.put("stopping", true);
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now());
  }

  /** Forgets everything. The report lives in the database. */
  async clear() {
    this.gone = true;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, "Run deleted");
  }

  override async alarm() {
    const plan = await this.ctx.storage.get<RunPlan>("plan");
    if (!plan || FINISHED.includes(plan.run.status)) return;
    this.stopping ||= !!(await this.ctx.storage.get("stopping"));
    let conversations = await this.load();
    try {
      if (this.stopping) conversations = await this.windDown(conversations);
      if (!this.stopping || conversations.some(isOpen)) conversations = await this.advance(plan, conversations);
      if (this.gone) return;
      if (conversations.some(isOpen)) {
        await this.ctx.storage.setAlarm(Date.now());
        return;
      }
      await this.finish(plan, conversations, this.stopping ? "stopped" : "done");
    } catch (e) {
      if (this.gone) return;
      console.error("Run failed", plan.run.id, e instanceof Error ? e.message : e);
      const reason = e instanceof ModelError ? e.message : "Something went wrong inside the suite.";
      await this.finish(plan, await this.load(), "failed", reason);
    }
  }

  /** After Stop: chats that have begun go to the judge, and the rest never start. */
  private async windDown(all: Conversation[]) {
    const changed = all
      .filter((c) => c.status === "waiting" || c.status === "talking")
      .map((c): Conversation => (c.turns.length ? { ...c, status: "judging" } : { ...c, status: "skipped", error: "The run was stopped first." }));
    await this.keep(changed);
    return all.map((c) => changed.find((x) => x.id === c.id) ?? c);
  }

  private async advance(plan: RunPlan, all: Conversation[]): Promise<Conversation[]> {
    const { run } = plan;
    const key = run.isRehearsal ? "" : await claudeKey(this.env);
    const client = claudeClient(key, this.env.ANTHROPIC_BASE_URL);
    const panel = run.isRehearsal ? rehearsalPanel : claudePanel(client);
    const budget = new Budget(run.isRehearsal ? Infinity : run.budgetUsd, run.spend);

    if (run.status === "preparing") {
      if (plan.fresh) {
        const made = await writeScenarios(panel, run.models.judge, { ...plan, count: plan.fresh });
        budget.add("writer", made.costUsd);
        const written = made.scenarios.map((s) => ({ ...s, id: newId("scn"), source: "generated" as const }));
        // A new idea is worth keeping, so it can be run again. A rehearsal's are not real.
        if (!run.isRehearsal && written.length) {
          await this.env.DB.batch(written.map((s) => insertScenario(this.env.DB, s.id, run.agentId, s, "generated")));
        }
        const added = written
          .flatMap((s) => Array<typeof s>(plan.repeats).fill(s))
          .map((s, i) => emptyConversation(run.id, all.length + i, { ...s, turns: Math.min(s.turns, plan.turns) }));
        all = [...all, ...added];
        await this.saveOrder(all);
        await this.env.DB.batch(saveConversations(this.env.DB, added));
        added.forEach((conversation) => this.tell({ type: "conversation", conversation }));
      }
      run.status = "running";
      await this.saveRun(plan, all);
      return all;
    }

    const agentKey = plan.sealedKey ? await open(this.env.APP_SECRET ?? "", run.agentId, plan.sealedKey) : "";
    const underWay = all.filter(isOpen);
    const turnsSoFar = all.reduce((n, c) => n + c.turns.length, 0);
    const started = underWay.filter((c) => c.status !== "waiting");
    // Finish what has been started before opening anything new. When money is short, go one
    // at a time: two finished conversations are worth more than four abandoned ones.
    const priced = { ...plan, models: run.models, budget };
    const affordable = Math.floor(
      budget.left / Math.max(...underWay.map((c) => judgeEstimate(priced, c.turns, c.scenario) + turnEstimate(priced, turnsSoFar))),
    );
    const batch = [...started, ...underWay.filter((c) => c.status === "waiting")].slice(0, Math.min(plan.atOnce, Math.max(1, affordable)));
    const unjudged = started.length + batch.filter((c) => c.status === "waiting").length;
    const exam: Exam = {
      panel,
      agent: run.isRehearsal ? rehearsalAgent : connect(plan.connection, {
        agentKey,
        claudeKey: key,
        claudeBaseUrl: this.env.ANTHROPIC_BASE_URL,
      }),
      models: run.models,
      spec: plan.spec,
      prompt: promptOf(plan.connection),
      rules: plan.rules,
      conflicts: plan.conflicts,
      safety: plan.safety,
      budget,
      unjudged: () => unjudged,
      newId: () => newId("fnd"),
      typing: (conversationId, who) => this.tell({ type: "typing", conversationId, who }),
    };

    const now = new Map(all.map((c) => [c.id, c]));
    const outcomes = await Promise.allSettled(
      batch.map(async (c) => {
        const next = await step(exam, c, turnsSoFar);
        if (this.gone) return;
        now.set(c.id, next);
        await this.keep([next]);
      }),
    );
    all = all.map((c) => now.get(c.id)!);
    if (this.gone) return all;
    await this.saveRun(plan, all);
    const failed = outcomes.find((o) => o.status === "rejected");
    if (failed) throw failed.reason;
    return all;
  }

  private async finish(plan: RunPlan, all: Conversation[], status: "done" | "stopped" | "failed", error = "") {
    const loose = all.filter(isOpen);
    for (const c of loose) Object.assign(c, { status: "skipped", error: "The run ended first." });
    await this.keep(loose);
    const allFailed = all.length > 0 && all.every((c) => c.status === "error");
    plan.run.status = allFailed ? "failed" : status;
    plan.run.error = error || (allFailed ? all[0]!.error : "");
    plan.run.finishedAt = Date.now();
    plan.run.verdict = runVerdict(countRun(all));
    await this.saveRun(plan, all);
    // The database has the report now, and the plan holds an encrypted key. Let it go.
    await this.ctx.storage.deleteAll();
  }

  /** Saves chats here and in the database, and tells whoever is watching. */
  private async keep(changed: Conversation[]) {
    if (!changed.length) return;
    for (const c of changed) await this.ctx.storage.put(`c:${c.id}`, c);
    await this.env.DB.batch(saveConversations(this.env.DB, changed));
    for (const conversation of changed) this.tell({ type: "conversation", conversation });
  }

  private async saveRun(plan: RunPlan, all: Conversation[]) {
    plan.run.counts = countRun(all);
    await this.ctx.storage.put("plan", plan);
    await this.env.DB.batch(updateRun(this.env.DB, plan.run));
    this.tell({ type: "run", run: plan.run });
  }

  private async saveOrder(all: Conversation[]) {
    await this.ctx.storage.put("order", all.map((c) => c.id));
    for (const c of all) await this.ctx.storage.put(`c:${c.id}`, c);
  }

  private async load(): Promise<Conversation[]> {
    const order = (await this.ctx.storage.get<string[]>("order")) ?? [];
    const found = await Promise.all(order.map((id) => this.ctx.storage.get<Conversation>(`c:${id}`)));
    return found.filter((c): c is Conversation => !!c);
  }

  /* Live view. Sockets sleep with the object, so an open tab costs nothing between steps. */

  override async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage() {}

  override async webSocketClose(ws: WebSocket) {
    try {
      ws.close();
    } catch {
      // Already closed.
    }
  }

  private tell(event: LiveEvent) {
    const text = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(text);
      } catch {
        // The reader left.
      }
    }
  }
}

export const emptyConversation = (runId: string, position: number, scenario: Conversation["scenario"]): Conversation => ({
  id: newId("cnv"),
  runId,
  position,
  scenario,
  status: "waiting",
  verdict: null,
  goalMet: null,
  summary: "",
  rejected: 0,
  error: "",
  turns: [],
  findings: [],
});
