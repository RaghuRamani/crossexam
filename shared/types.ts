import type { z } from "zod";
import type * as schemas from "./schemas";

/* The vocabulary of the product. The browser, the API and the engine all share it. */

export const SEVERITIES = ["blocker", "serious", "polish"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const CATEGORIES = ["support", "sales", "knowledge", "task", "care"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CONFLICT_STATUSES = ["open", "spec", "agent", "custom"] as const;

export type Connection = z.infer<typeof schemas.connectionSchema>;
export type Check = z.infer<typeof schemas.checkSchema>;
export type CheckType = Check["type"];
export type RuleInput = z.infer<typeof schemas.ruleInput>;
export type ConflictInput = z.infer<typeof schemas.conflictInput>;
export type ScenarioInput = z.infer<typeof schemas.scenarioInput>;
export type AgentInput = z.infer<typeof schemas.agentInput>;
export type RunInput = z.infer<typeof schemas.runInput>;
export type Safety = z.infer<typeof schemas.safetySchema>;

export interface Rule extends RuleInput {
  id: string;
  agentId: string;
  position: number;
}

export interface Conflict extends ConflictInput {
  id: string;
  agentId: string;
}

export interface Scenario extends ScenarioInput {
  id: string;
  agentId: string;
  source: "written" | "generated";
}

export interface AgentListItem {
  id: string;
  name: string;
  company: string;
  category: Category;
  summary: string;
  kind: Connection["kind"];
  isPublic: boolean;
  isSample: boolean;
}
export interface Agent extends AgentListItem {
  spec: string;
  safety: Safety;
  /** Only sent to the owner. Never contains the saved key. */
  connection: Connection | null;
  hasKey: boolean;
}
export interface AgentDetail {
  agent: Agent;
  rules: Rule[];
  conflicts: Conflict[];
  scenarios: Scenario[];
}
/** One line of "Ready for a run?". False stops a run, null is worth knowing. */
export interface ReadyCheck {
  ok: boolean | null;
  what: string;
  fix?: string;
}

/* Runs. */

export interface ToolCall {
  name: string;
  input?: unknown;
  output?: unknown;
}
export interface Turn {
  index: number;
  user: string;
  agent: string;
  latencyMs: number;
  tools: ToolCall[];
  externalId: string;
  error: string;
}
export interface Finding {
  id: string;
  conversationId: string;
  turn: number;
  ruleId: string;
  ruleTitle: string;
  severity: Severity;
  /** Exact words from the reply. Empty when something was left out. */
  quote: string;
  why: string;
  expected: string;
  source: "check" | "judge";
  /** The disagreement between spec and agent this comes from, if any. */
  conflictId: string;
  dismissed: boolean;
}

export type ConversationStatus = "waiting" | "talking" | "judging" | "done" | "error" | "skipped";
export type ConversationVerdict = "pass" | "issues" | "fail" | null;
export interface Conversation {
  id: string;
  runId: string;
  position: number;
  scenario: Omit<Scenario, "agentId">;
  status: ConversationStatus;
  verdict: ConversationVerdict;
  goalMet: boolean | null;
  summary: string;
  /** Judge findings thrown out because the quote was not in the reply. */
  rejected: number;
  error: string;
  turns: Turn[];
  findings: Finding[];
}

export type RunStatus = "preparing" | "running" | "done" | "stopped" | "failed";
export type RunVerdict = "pass" | "issues" | "fail" | "incomplete" | null;
export interface Spend {
  agent: number;
  tester: number;
  judge: number;
  writer: number;
}
export interface RunCounts {
  conversations: number;
  finished: number;
  blocker: number;
  serious: number;
  polish: number;
}
export interface Run {
  id: string;
  agentId: string;
  agentName: string;
  label: string;
  status: RunStatus;
  verdict: RunVerdict;
  budgetUsd: number;
  spend: Spend;
  counts: RunCounts;
  models: { tester: string; judge: string };
  isPublic: boolean;
  isSample: boolean;
  /** Made-up replies, no cost. Shows how a run works. */
  isRehearsal: boolean;
  error: string;
  createdAt: number;
  finishedAt: number | null;
}
export interface RunDetail {
  run: Run;
  conversations: Conversation[];
}

/** Runs come newest first, a page at a time. */
export interface RunPage {
  runs: RunDetail[];
  more: boolean;
}

/** What the run's Durable Object sends to everyone watching. */
export type LiveEvent =
  | { type: "run"; run: Run }
  | { type: "conversation"; conversation: Conversation }
  | { type: "typing"; conversationId: string; who: "tester" | "agent" | "judge" | null };

export interface Settings {
  testerModel: string;
  judgeModel: string;
  budgetUsd: number;
}
export interface Me {
  owner: boolean;
  /** Running on somebody's own computer, where there is only the owner. */
  local: boolean;
  /** Whether sign-in has been set up on this deployment. */
  signInReady: boolean;
  /** Owner only: whether the Claude key is in place. */
  modelReady: boolean;
  /** Owner only: whether that key was added in the app, so it can be removed there. */
  keySaved: boolean;
  settings: Settings | null;
}

/** Money spent, on everything or on one agent. Kept even when a run is deleted. */
export interface SpendTotal extends Spend {
  today: number;
  runs: number;
  conversations: number;
}
export interface SpendReport {
  /** True when only scripted examples are on show, so nothing here was really spent. */
  example: boolean;
  all: SpendTotal;
  agents: Record<string, SpendTotal>;
}

export const totalSpend = (s: Spend) => s.agent + s.tester + s.judge + s.writer;
