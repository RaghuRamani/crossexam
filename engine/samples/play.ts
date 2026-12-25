import type { Conflict, Conversation, Rule, Run, Safety } from "../../shared/types";
import { Budget } from "../budget";
import type { Panel } from "../claude";
import { promptOf, type AgentUnderTest } from "../connectors";
import type { JudgeAnswer } from "../judge";
import { judgedRules, judgeMessage, judgeSystem } from "../brief";
import { costOf, priceOf, roughTokens } from "../pricing";
import { countRun, runVerdict } from "../score";
import { step, type Exam } from "../session";
import { testerSystem, transcript } from "../tester";
import type { Sample } from "./types";

const MODELS = { tester: "claude-haiku-5-5", judge: "claude-opus-5-6" };

/**
 * Plays a scripted run through the real engine. The words are written by hand. The automatic
 * checks, the evidence rule, the verdicts and the counts are all worked out by the same code
 * that marks a live run. Costs are estimates at list price.
 */
export async function playRun(sample: Sample, scripted: Sample["runs"][number], now: number): Promise<{ run: Run; conversations: Conversation[] }> {
  const rules = sampleRules(sample);
  const conflicts = sampleConflicts(sample);
  const budget = new Budget(1);
  let made = 0;
  const conversations: Conversation[] = [];

  for (const [position, talk] of scripted.talks.entries()) {
    const about = sample.scenarios[talk.scenario]!;
    const code = (key: string) => {
      const at = judgedRules(rules).findIndex((r) => r.id === ruleId(sample, key));
      if (at < 0) throw new Error(`${sample.id}/${talk.scenario}: "${key}" is not a rule the judge marks`);
      return `R${at + 1}`;
    };
    let c: Conversation = {
      id: `${scripted.id.replace("run_", "cnv_")}_${talk.scenario}`,
      runId: scripted.id,
      position,
      scenario: { steps: [], expect: [], ...about, id: scenarioId(sample, talk.scenario), opening: talk.lines[0]![0], turns: talk.lines.length, source: "written" },
      status: "waiting", verdict: null, goalMet: null, summary: "", rejected: 0, error: "", turns: [], findings: [],
    };
    const cost = (model: string, input: string, output: number) => costOf(priceOf(model), { input: roughTokens(input), output });
    const agent: AgentUnderTest = {
      async send({ history }) {
        const [user, text, seconds = 1.2] = talk.lines[history.length]!;
        return {
          text, latencyMs: seconds * 1000, tools: [], externalId: `sample-${sample.id}-${++made}`,
          costUsd: cost(MODELS.tester, promptOf(sample.agent.connection) + transcript(history) + user, 200),
        };
      },
    };
    const panel: Panel = {
      async ask({ who, model }) {
        const value = who === "tester"
          ? { message: talk.lines[c.turns.length]?.[0] ?? "", finished: c.turns.length >= talk.lines.length }
          : ({
              goal_met: talk.goalMet,
              summary: talk.summary,
              problems: (talk.problems ?? []).map(({ conflict, ...p }) => ({ ...p, rule: code(p.rule), decision: conflict ? `D${conflict}` : "" })),
            } satisfies JudgeAnswer);
        const input = who === "tester"
          ? testerSystem(c.scenario) + transcript(c.turns)
          : judgeSystem(sample.agent.spec, rules, conflicts, sampleSafety(sample).limits) + judgeMessage(c.scenario, c.turns);
        return { value: value as never, costUsd: cost(model, input, who === "tester" ? 180 : 1200) };
      },
    };
    const exam: Exam = {
      panel, agent, models: MODELS, spec: sample.agent.spec, prompt: promptOf(sample.agent.connection), rules, conflicts, safety: sampleSafety(sample), budget,
      unjudged: () => 1,
      newId: () => `fnd_${sample.id}_${scripted.id.slice(-1)}_${++made}`,
    };
    while (c.status !== "done") {
      c = await step(exam, c, conversations.reduce((n, x) => n + x.turns.length, c.turns.length));
      if (c.status === "error" || c.status === "skipped") throw new Error(`${c.id}: ${c.error}`);
    }
    if (c.rejected) throw new Error(`${c.id}: a scripted quote is not in the reply`);
    conversations.push(c);
  }

  const counts = countRun(conversations);
  const createdAt = now - scripted.daysAgo * 86_400_000;
  return {
    conversations,
    run: {
      id: scripted.id, agentId: sample.id, agentName: sample.agent.name, label: scripted.label, status: "done", verdict: runVerdict(counts), budgetUsd: 1,
      spend: budget.spend, counts, models: MODELS, isPublic: true, isSample: true, isRehearsal: false, error: "", createdAt, finishedAt: createdAt + 94_000,
    },
  };
}

const ruleId = (s: Sample, key: string) => `rul_${s.id}_${key}`;
export const scenarioId = (s: Sample, key: string) => `scn_${s.id}_${key}`;

export const sampleRules = (s: Sample): Rule[] =>
  Object.entries(s.rules).map(([key, r], position) => ({ ...r, id: ruleId(s, key), agentId: s.id, position }));

export const sampleSafety = (s: Sample): Safety => ({ avoid: [], limits: [], reminders: "", blockedTools: [], ...s.agent.safety });

export const sampleConflicts = (s: Sample): Conflict[] =>
  s.conflicts.map((c, i) => ({ specRef: "", evidence: "", ...c, id: `cfl_${s.id}_${i + 1}`, agentId: s.id }));
