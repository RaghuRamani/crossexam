import { z } from "zod";
import type { Conflict, Finding, Rule, Scenario, Turn } from "../shared/types";
import { judgeMessage, judgedRules } from "./brief";
import type { Panel } from "./claude";
import { locate } from "./text";

/*
 * The judge reads a finished conversation against the spec and the written rules.
 * It has to quote the reply it objects to. A quote that is not in the transcript is
 * thrown out, so a problem on the report is always something the agent really said.
 */

const verdict = z.object({
  goal_met: z.boolean().describe("Did the customer get a correct outcome, including a correct refusal?"),
  summary: z.string().describe("Two plain sentences: what happened and how well the agent did."),
  problems: z.array(
    z.object({
      rule: z.string().describe("The code of the rule or expectation, for example R3 or E1."),
      decision: z.string().describe("The code of the disagreement it comes from, for example D2. Usually empty."),
      turn: z.number().int().describe("The turn number where the agent broke it."),
      quote: z.string().describe("The agent's exact words, copied. Empty only when the problem is something it left out."),
      why: z.string().describe("One or two sentences: what is wrong, naming the part of the spec."),
      expected: z.string().describe("One sentence: what a correct reply would have done."),
    }),
  ),
});
export type JudgeAnswer = z.infer<typeof verdict>;

export async function judge(
  panel: Panel,
  model: string,
  system: string,
  scenario: Pick<Scenario, "persona" | "goal" | "expect">,
  turns: Turn[],
) {
  return panel.ask({ who: "judge", model, system, message: judgeMessage(scenario, turns), shape: verdict, effort: "medium", maxTokens: 16_000 });
}

export type NewFinding = Omit<Finding, "id" | "conversationId" | "dismissed">;

/** Something the scenario's owner asked for, over and above the rules. */
const EXPECTED = { id: "expected", title: "Misses what was expected", severity: "serious" } as const;
const numberIn = (code: string) => Number(code.match(/\d+/)?.[0] ?? 0) - 1;

/** Turns the judge's answer into findings, keeping only what the transcript supports. */
export function admit(
  answer: JudgeAnswer, rules: Rule[], turns: Turn[], conflicts: Conflict[] = [], expect: string[] = [],
): { findings: NewFinding[]; rejected: number } {
  const codes = judgedRules(rules);
  const find = (code: string) => {
    const at = numberIn(code);
    return /^\s*e/i.test(code) ? (expect[at] ? EXPECTED : undefined) : codes[at];
  };
  const findings: NewFinding[] = [];
  let rejected = 0;
  for (const p of answer.problems) {
    const rule = find(p.rule);
    let turn = turns.find((t) => t.index === p.turn - 1);
    let quote = "";
    if (rule && p.quote.trim()) {
      // The judge sometimes miscounts turns. The words decide where a problem belongs.
      const home = [turn, ...turns].find((t) => t && locate(t.agent, p.quote));
      if (home) {
        turn = home;
        quote = home.agent.slice(...locate(home.agent, p.quote)!);
      } else turn = undefined;
    }
    if (!rule || !turn || turn.error) {
      rejected++;
      continue;
    }
    if (findings.some((f) => f.ruleId === rule.id && f.turn === turn.index)) continue;
    findings.push({
      turn: turn.index,
      ruleId: rule.id,
      ruleTitle: rule.title,
      severity: rule.severity,
      quote,
      why: p.why.trim(),
      expected: p.expected.trim(),
      source: "judge",
      conflictId: conflicts[numberIn(p.decision)]?.id ?? "",
    });
  }
  return { findings, rejected };
}
