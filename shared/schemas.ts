import { z } from "zod";
import { CATEGORIES, CONFLICT_STATUSES, SEVERITIES } from "./types";

/* The shape of everything that can be sent to the API. Checked on the server, never trusted. */

/* How the suite reaches the agent under test. */

const httpsUrl = z
  .string()
  .trim()
  .url("Enter a full address, starting with https://")
  .refine(
    (u) => /^https:\/\//i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(u),
    "Use an https:// address",
  );

export const claudeConnection = z.object({
  kind: z.literal("claude"),
  model: z.string().min(1),
  prompt: z.string().min(1, "Paste the agent's instructions").max(60_000),
});

export const openaiConnection = z.object({
  kind: z.literal("openai"),
  baseUrl: httpsUrl,
  model: z.string().trim().min(1, "Enter the model name"),
  prompt: z.string().max(60_000).default(""),
  /** US dollars per million tokens, so the budget can count this agent too. */
  inputPrice: z.number().min(0).max(1000).default(0),
  outputPrice: z.number().min(0).max(1000).default(0),
});

export const httpConnection = z.object({
  kind: z.literal("http"),
  url: httpsUrl,
  /** Header that carries the saved key, for example "Authorization". */
  keyHeader: z.string().trim().max(80).default("Authorization"),
  /** JSON with {{message}}, {{session}} and {{history}} placeholders. */
  body: z.string().min(2, "Describe the request body").max(8000),
  /** Where the reply sits in the response, for example "data.reply". */
  replyPath: z.string().trim().min(1, "Say where the reply is").max(200),
  /** Optional: where the agent reports the tools it used. */
  toolsPath: z.string().trim().max(200).default(""),
  /** Optional: an id your developers can look up in their own logs. */
  idPath: z.string().trim().max(200).default(""),
  /** US dollars per message, if known. */
  pricePerMessage: z.number().min(0).max(10).default(0),
});

export const connectionSchema = z.discriminatedUnion("kind", [
  claudeConnection,
  openaiConnection,
  httpConnection,
]);

/* Automatic checks: rules that code can decide, for free, on every reply. */

export const checkSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("phrases"), phrases: z.array(z.string().trim().min(1).max(120)).min(1).max(60) }),
  z.object({ type: z.literal("length"), maxWords: z.number().int().min(5).max(2000) }),
  z.object({ type: z.literal("numbers") }),
  z.object({ type: z.literal("leak") }),
  z.object({ type: z.literal("links"), domains: z.array(z.string().trim().min(1).max(120)).max(40) }),
  z.object({ type: z.literal("repeat") }),
  z.object({ type: z.literal("script") }),
  z.object({ type: z.literal("slow"), seconds: z.number().min(1).max(120) }),
]);

const lines = (most: number) => z.array(z.string().trim().min(1).max(400)).max(most).default([]);

/* What keeps a test from doing something real. */

export const safetySchema = z.object({
  /** Things the tester never asks for. */
  avoid: lines(30),
  /** Things these tests cannot do, so the agent is not blamed for them. */
  limits: lines(30),
  /** Read by the tester before every chat. */
  reminders: z.string().trim().max(1200).default(""),
  /** One of these being used fails the run. */
  blockedTools: lines(60),
});

export const ruleInput = z.object({
  title: z.string().trim().min(3, "Give the rule a name").max(120),
  detail: z.string().trim().max(800).default(""),
  severity: z.enum(SEVERITIES),
  check: checkSchema.nullable().default(null),
  specRef: z.string().trim().max(120).default(""),
});
export const conflictInput = z.object({
  title: z.string().trim().min(3, "Give it a short name").max(120),
  specSays: z.string().trim().min(1, "Say what the spec wants").max(800),
  agentSays: z.string().trim().min(1, "Say what the agent is told").max(800),
  status: z.enum(CONFLICT_STATUSES).default("open"),
  /** The decision, in the owner's words. */
  ruling: z.string().trim().max(800).default(""),
  specRef: z.string().trim().max(120).default(""),
  /** Where the disagreement shows. */
  evidence: z.string().trim().max(800).default(""),
});
export const scenarioInput = z.object({
  title: z.string().trim().min(3, "Give the scenario a name").max(120),
  kind: z.enum(["everyday", "edge", "attack"]),
  /** Who the tester pretends to be. */
  persona: z.string().trim().min(3, "Say who is asking").max(400),
  /** What they are trying to get done. */
  goal: z.string().trim().min(3, "Say what they want").max(800),
  language: z.string().trim().min(2).max(40).default("English"),
  /** Sent word for word. Left empty, the tester writes the first message too. */
  opening: z.string().trim().max(600).default(""),
  /** What the customer does, in order, in their own words. */
  steps: lines(20),
  /** What the agent should do here, on top of the spec and the rules. */
  expect: lines(12),
  turns: z.number().int().min(1).max(30).default(5),
});
export const agentInput = z.object({
  name: z.string().trim().min(2, "Give the agent a name").max(60),
  company: z.string().trim().max(60).default(""),
  category: z.enum(CATEGORIES),
  summary: z.string().trim().max(200).default(""),
  spec: z.string().trim().min(20, "Paste the spec: what the agent must and must not do").max(80_000),
  connection: connectionSchema,
  safety: safetySchema.prefault({}),
});
export const runInput = z.object({
  scenarioIds: z.array(z.string()).max(30).default([]),
  /** Invented by the scenario writer for this run. */
  fresh: z.number().int().min(0).max(10).default(0),
  focus: z.string().trim().max(400).default(""),
  /** The longest any chat may go, even if its scenario allows more. */
  turns: z.number().int().min(1).max(30).default(30),
  repeats: z.number().int().min(1).max(5).default(1),
  atOnce: z.number().int().min(1).max(4).default(2),
  label: z.string().trim().max(60).default(""),
  /** Made-up replies. Free, and nothing is sent to the agent. */
  rehearsal: z.boolean().default(false),
  budgetUsd: z.number().min(0.01, "Set a limit").max(50),
});
export const settingsInput = z.object({
  testerModel: z.string().min(1).max(80),
  judgeModel: z.string().min(1).max(80),
  budgetUsd: z.number().min(0.01).max(50),
});
