import type { AgentInput, ConflictInput, RuleInput, ScenarioInput } from "../../shared/types";

/** One scripted exchange: what the customer says, what the agent answers, how long it took. */
export type Line = [user: string, agent: string, seconds?: number];

export interface ScriptedTalk {
  scenario: string;
  lines: Line[];
  goalMet: boolean;
  summary: string;
  problems?: { rule: string; turn: number; quote: string; why: string; expected: string; conflict?: number }[];
}

export interface Sample {
  id: string;
  agent: Omit<AgentInput, "safety"> & { safety?: Partial<AgentInput["safety"]> };
  rules: Record<string, RuleInput>;
  conflicts: (Omit<ConflictInput, "specRef" | "evidence"> & Partial<ConflictInput>)[];
  scenarios: Record<string, Pick<ScenarioInput, "title" | "kind" | "persona" | "goal" | "language"> & Partial<Pick<ScenarioInput, "steps" | "expect">>>;
  runs: { id: string; label: string; daysAgo: number; talks: ScriptedTalk[] }[];
}

export const rule = (severity: RuleInput["severity"], title: string, detail = "", check: RuleInput["check"] = null, specRef = ""): RuleInput => ({
  title, detail, severity, check, specRef,
});
