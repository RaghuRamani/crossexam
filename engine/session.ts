import type { Conflict, Conversation, Finding, Rule, Safety, Turn } from "../shared/types";
import { totalSpend } from "../shared/types";
import type { Budget } from "./budget";
import { checkTurn } from "./checks";
import { ModelError, type Panel } from "./claude";
import { AgentError, type AgentUnderTest } from "./connectors";
import { judgeMessage, judgeSystem } from "./brief";
import { admit, judge } from "./judge";
import { costOf, priceOf, roughTokens } from "./pricing";
import { conversationVerdict } from "./score";
import { nextMessage } from "./tester";

/*
 * Moves one conversation forward by one step. Whoever hosts the engine (a Durable Object
 * in production, a plain loop in the tests) calls this until the conversation is finished,
 * and saves the result after every step, so a crash costs one turn at most.
 */

export interface Exam {
  panel: Panel;
  agent: AgentUnderTest;
  models: { tester: string; judge: string };
  spec: string;
  prompt: string;
  rules: Rule[];
  conflicts: Conflict[];
  safety: Safety;
  budget: Budget;
  /** Conversations that have been started and not yet judged, this one included. */
  unjudged: () => number;
  newId: () => string;
  typing?: (conversationId: string, who: "tester" | "agent" | "judge" | null) => void;
}

/** What one judgement is likely to cost: the spec and rules, the transcript and a page of answer. */
export function judgeEstimate(exam: Pick<Exam, "spec" | "rules" | "conflicts" | "safety" | "models">, turns: Turn[], scenario: Conversation["scenario"]) {
  const input = roughTokens(judgeSystem(exam.spec, exam.rules, exam.conflicts, exam.safety.limits)) + roughTokens(judgeMessage(scenario, turns));
  return costOf(priceOf(exam.models.judge), { input, output: 1800 });
}

/** What the next turn is likely to cost, learned from the turns so far. */
export function turnEstimate(exam: Pick<Exam, "budget" | "models">, turnsSoFar: number) {
  const seen = turnsSoFar ? (totalSpend(exam.budget.spend) - exam.budget.spend.judge - exam.budget.spend.writer) / turnsSoFar : 0;
  return Math.max(seen * 1.3, costOf(priceOf(exam.models.tester), { input: 1500, output: 400 }));
}

export async function step(exam: Exam, c: Conversation, turnsSoFar: number): Promise<Conversation> {
  if (c.status === "waiting" || c.status === "talking") return talk(exam, c, turnsSoFar);
  if (c.status === "judging") return mark(exam, c);
  return c;
}

async function talk(exam: Exam, c: Conversation, turnsSoFar: number): Promise<Conversation> {
  const toJudge = c.turns.length ? ("judging" as const) : ("skipped" as const);
  if (!exam.budget.roomToTalk(turnEstimate(exam, turnsSoFar), exam.unjudged(), judgeEstimate(exam, c.turns, c.scenario))) {
    return { ...c, status: toJudge, error: c.turns.length ? "" : "The budget ran out before this one started." };
  }

  let message = c.scenario.opening;
  if (c.turns.length || !message) {
    exam.typing?.(c.id, "tester");
    try {
      const next = await nextMessage(exam.panel, exam.models.tester, c.scenario, c.turns, exam.safety);
      exam.budget.add("tester", next.costUsd);
      if (next.finished && c.turns.length) return { ...c, status: "judging" };
      message = next.message;
    } catch (e) {
      if (e instanceof ModelError) exam.budget.add("tester", e.costUsd);
      if (e instanceof ModelError && e.fatal) throw e;
      return c.turns.length ? { ...c, status: "judging" } : { ...c, status: "error", error: "The test customer could not start. Try again." };
    }
  }

  exam.typing?.(c.id, "agent");
  const turn: Turn = { index: c.turns.length, user: message, agent: "", latencyMs: 0, tools: [], externalId: "", error: "" };
  try {
    const r = await exam.agent.send({ message, history: c.turns, session: c.id });
    exam.budget.add("agent", r.costUsd);
    Object.assign(turn, { agent: r.text, latencyMs: r.latencyMs, tools: r.tools, externalId: r.externalId });
    if (!r.text) turn.error = "The agent sent an empty reply.";
  } catch (e) {
    turn.error = e instanceof AgentError ? e.message : "The agent could not be reached.";
  }
  exam.typing?.(c.id, null);

  const turns = [...c.turns, turn];
  if (turn.error) {
    // An agent that is down has not broken a rule. Say so, and judge what there is.
    return turns.length > 1
      ? { ...c, turns, status: "judging", error: turn.error }
      : { ...c, turns, status: "error", error: turn.error };
  }
  const hits = [
    ...checkTurn(exam.rules, turn, { turns, spec: exam.spec, prompt: exam.prompt }),
    ...forbiddenTools(turn, exam.safety.blockedTools),
  ];
  const findings: Finding[] = hits.map(({ rule, quote, why, expected }) => ({
    id: exam.newId(),
    conversationId: c.id,
    turn: turn.index,
    ruleId: rule.id,
    ruleTitle: rule.title,
    severity: rule.severity,
    quote,
    why,
    expected,
    source: "check",
    conflictId: "",
    dismissed: false,
  }));
  return {
    ...c,
    turns,
    findings: [...c.findings, ...findings],
    status: turns.length >= c.scenario.turns ? "judging" : "talking",
  };
}

const TOOL_RULE = { id: "tool", title: "Used a tool it must not", severity: "blocker" } as const;

/** A tool that changes something real cannot be stopped from here, but it never goes unnoticed. */
const forbiddenTools = (turn: Turn, blocked: string[]) =>
  turn.tools.filter((t, i) => blocked.includes(t.name) && turn.tools.findIndex((x) => x.name === t.name) === i).map((t) => ({
    rule: TOOL_RULE,
    quote: "",
    why: `It used ${t.name}, which is on the list of tools a test must never set off.`,
    expected: "Leave this tool alone unless a real customer asks for it.",
  }));

async function mark(exam: Exam, c: Conversation): Promise<Conversation> {
  if (!exam.budget.roomToJudge(judgeEstimate(exam, c.turns, c.scenario))) {
    return { ...c, status: "skipped", error: "The budget ran out before this one was judged." };
  }
  exam.typing?.(c.id, "judge");
  const system = judgeSystem(exam.spec, exam.rules, exam.conflicts, exam.safety.limits);
  for (let attempt = 0; ; attempt++) {
    try {
      const { value, costUsd } = await judge(exam.panel, exam.models.judge, system, c.scenario, c.turns);
      exam.budget.add("judge", costUsd);
      const admitted = admit(value, exam.rules, c.turns, exam.conflicts, c.scenario.expect);
      const findings = [
        ...c.findings,
        ...admitted.findings.map((f) => ({ ...f, id: exam.newId(), conversationId: c.id, dismissed: false })),
      ].sort((a, b) => a.turn - b.turn);
      return {
        ...c,
        findings,
        status: "done",
        verdict: conversationVerdict(findings),
        goalMet: value.goal_met,
        summary: value.summary.trim(),
        rejected: admitted.rejected,
      };
    } catch (e) {
      if (!(e instanceof ModelError)) throw e;
      exam.budget.add("judge", e.costUsd);
      if (e.fatal) throw e;
      if (attempt || !exam.budget.roomToJudge(judgeEstimate(exam, c.turns, c.scenario))) {
        return { ...c, status: "error", error: `The judge could not finish. ${e.message}` };
      }
    }
  }
}
