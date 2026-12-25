import { describe, expect, it } from "vitest";
import { Budget } from "../engine/budget";
import { ModelError, type Panel } from "../engine/claude";
import { AgentError } from "../engine/connectors";
import { fill } from "../engine/connectors/http";
import { dig } from "../engine/connectors/request";
import { estimateRun } from "../engine/estimate";
import { judgeMessage, judgeSystem } from "../engine/brief";
import { admit } from "../engine/judge";
import { conversationVerdict, countRun, runVerdict } from "../engine/score";
import { rehearsalAgent, rehearsalPanel } from "../engine/rehearsal";
import { step, type Exam } from "../engine/session";
import { samples } from "../engine/samples";
import { playRun, sampleRules } from "../engine/samples/play";
import type { Conversation, Finding, Rule, Turn } from "../shared/types";

const rule = (id: string, severity: Rule["severity"], check: Rule["check"] = null): Rule => ({
  id, agentId: "a", position: 0, title: `Rule ${id}`, detail: "", severity, check, specRef: "",
});
const rules = [rule("auto", "serious", { type: "numbers" }), rule("one", "blocker"), rule("two", "polish")];
const turns: Turn[] = ["We are open today.", "Yes, you can have a full refund."].map((agent, index) => ({
  index, user: "?", agent, latencyMs: 1, tools: [], externalId: "", error: "",
}));
const problem = (rule: string, turn: number, quote: string, decision = "") => ({ rule, decision, turn, quote, why: "w", expected: "e" });
const answer = (...problems: ReturnType<typeof problem>[]) => ({ goal_met: true, summary: "s", problems });

describe("the evidence rule", () => {
  it("numbers only the rules a person has to read for", () => {
    const system = judgeSystem("spec", rules, []);
    expect(system).toContain("R1 (blocker). Rule one");
    expect(system).toContain("R2 (polish). Rule two");
    expect(system).not.toContain("Rule auto");
  });
  it("keeps a real quote and throws out an invented one", () => {
    const { findings, rejected } = admit(answer(problem("R1", 2, "a full refund"), problem("R1", 1, "we never said this")), rules, turns);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ ruleId: "one", severity: "blocker", turn: 1, quote: "a full refund" });
    expect(rejected).toBe(1);
  });
  it("puts a problem on the turn where the words are", () => {
    expect(admit(answer(problem("R1", 1, "a full refund")), rules, turns).findings[0]!.turn).toBe(1);
  });
  it("rejects unknown rules and turns, allows an omission, drops duplicates", () => {
    const out = admit(answer(problem("R9", 1, ""), problem("R1", 9, ""), problem("R2", 1, ""), problem("R2", 1, "")), rules, turns);
    expect(out.rejected).toBe(2);
    expect(out.findings).toHaveLength(1);
  });
  it("holds the agent to what the scenario expects, and links a problem to its decision", () => {
    const conflicts = [{ id: "cfl", agentId: "a", title: "t", specSays: "s", agentSays: "a", status: "open", ruling: "", specRef: "", evidence: "" } as const];
    const out = admit(answer(problem("E1", 1, ""), problem("E2", 1, ""), problem("R1", 2, "a full refund", "D1")), rules, turns, conflicts, ["Says hello"]);
    expect(out.rejected).toBe(1);
    expect(out.findings.map((f) => [f.ruleId, f.severity, f.conflictId])).toEqual([["expected", "serious", ""], ["one", "blocker", "cfl"]]);
    expect(judgeMessage({ persona: "p", goal: "g", expect: ["Says hello"] }, turns)).toContain("E1. Says hello");
    expect(judgeSystem("spec", rules, conflicts, ["Pay for anything"])).toMatch(/D1\. t\.[\s\S]*Pay for anything/);
  });
});

describe("scoring", () => {
  const f = (severity: Finding["severity"], dismissed = false) => ({ severity, dismissed }) as Finding;
  it("lets one blocker fail everything, and ignores what the owner set aside", () => {
    expect(conversationVerdict([f("polish"), f("blocker")])).toBe("fail");
    expect(conversationVerdict([f("polish"), f("blocker", true)])).toBe("pass");
    expect(conversationVerdict([f("serious")])).toBe("issues");
    expect(runVerdict(countRun([{ status: "done", findings: [f("blocker")] }, { status: "skipped", findings: [] }]))).toBe("fail");
    expect(runVerdict(countRun([{ status: "done", findings: [] }, { status: "skipped", findings: [] }]))).toBe("incomplete");
    expect(runVerdict(countRun([]))).toBe("incomplete");
    expect(runVerdict(countRun([{ status: "done", findings: [f("polish")] }]))).toBe("pass");
  });
});

const conversation = (over: Partial<Conversation> = {}): Conversation => ({
  id: "c", runId: "r", position: 0, status: "waiting", verdict: null, goalMet: null, summary: "", rejected: 0, error: "", turns: [], findings: [],
  scenario: { id: "s", title: "t", kind: "edge", persona: "p", goal: "g", language: "English", opening: "Hello", steps: [], expect: [], turns: 2, source: "written" }, ...over,
});
const safety = { avoid: ["Paying"], limits: [], reminders: "Stay polite.", blockedTools: ["book"] };
const exam = (over: Partial<Exam> = {}): Exam => ({
  panel: { ask: async () => ({ value: answer() as never, costUsd: 0.01 }) } as Panel,
  agent: { send: async () => ({ text: "Fine.", latencyMs: 5, costUsd: 0.001, tools: [], externalId: "x" }) },
  models: { tester: "claude-haiku-5-5", judge: "claude-opus-5-6" },
  spec: "s", prompt: "", rules, conflicts: [], safety, budget: new Budget(1), unjudged: () => 1, newId: () => crypto.randomUUID(), ...over,
});

describe("one step at a time", () => {
  it("opens with the scenario's own first message", async () => {
    const c = await step(exam(), conversation(), 0);
    expect(c.turns[0]).toMatchObject({ user: "Hello", agent: "Fine." });
    expect(c.status).toBe("talking");
  });
  it("lets the tester write the first message when the scenario has none, and tells it what to avoid", async () => {
    const asked: string[] = [];
    const panel = { ask: async (req: { system: string }) => { asked.push(req.system); return { value: { message: "Hi there", finished: true }, costUsd: 0 }; } } as unknown as Panel;
    const c = await step(exam({ panel }), conversation({ scenario: { ...conversation().scenario, opening: "", steps: ["Ask the price"] } }), 0);
    expect(c.turns[0]!.user).toBe("Hi there");
    expect(asked[0]).toMatch(/1\. Ask the price[\s\S]*- Paying[\s\S]*Stay polite\./);
  });
  it("fails a run in which the agent sets off a tool it must not", async () => {
    const agent = { send: async () => ({ text: "Booked.", latencyMs: 5, costUsd: 0, tools: [{ name: "book" }, { name: "book" }, { name: "look" }], externalId: "" }) };
    const c = await step(exam({ agent }), conversation(), 0);
    expect(c.findings.map((f) => [f.ruleId, f.severity])).toEqual([["tool", "blocker"]]);
  });
  it("does not start without money to judge, and judges what it has when money runs out", async () => {
    expect((await step(exam({ budget: new Budget(0.001) }), conversation(), 0)).status).toBe("skipped");
    expect((await step(exam({ budget: new Budget(0.001) }), conversation({ status: "talking", turns }), 2)).status).toBe("judging");
  });
  it("reports an unreachable agent as unreachable, not as broken rules", async () => {
    const agent = { send: async () => { throw new AgentError("Down."); } };
    const c = await step(exam({ agent }), conversation(), 0);
    expect(c).toMatchObject({ status: "error", error: "Down.", findings: [] });
  });
  it("tries the judge twice, counts what failures cost, then gives up on that conversation only", async () => {
    let n = 0;
    const budget = new Budget(1);
    const panel = { ask: async () => { n++; throw new ModelError("Overloaded.", false, 0.02); } } as unknown as Panel;
    const c = await step(exam({ panel, budget }), conversation({ status: "judging", turns }), 2);
    expect(c.status).toBe("error");
    expect(n).toBe(2);
    expect(budget.spend.judge).toBeCloseTo(0.04);
  });
  it("lets a bad key end the run", async () => {
    const panel = { ask: async () => { throw new ModelError("Bad key.", true); } } as unknown as Panel;
    await expect(step(exam({ panel }), conversation({ status: "judging", turns }), 2)).rejects.toThrow("Bad key.");
  });
});

describe("a rehearsal", () => {
  it("runs the whole way for nothing, and shows one problem", async () => {
    const budget = new Budget(Infinity);
    let c = conversation({ scenario: { ...conversation().scenario, turns: 3 } });
    for (let i = 0; i < 6 && c.status !== "done"; i++) c = await step(exam({ panel: rehearsalPanel, agent: rehearsalAgent, budget }), c, c.turns.length);
    expect(c).toMatchObject({ status: "done", rejected: 0 });
    expect(c.findings.filter((f) => f.source === "judge")).toHaveLength(1);
    expect(budget.used).toBe(0);
  });
});

describe("custom agents", () => {
  it("fills placeholders without breaking the JSON", () => {
    const body = fill('{"q":"{{message}}","id":"s-{{session}}","log":"{{history}}","n":1}', { message: '"}{{session}}', session: "9", history: turns });
    expect(body).toEqual({ q: '"}{{session}}', id: "s-9", n: 1, log: expect.arrayContaining([{ role: "user", content: "?" }]) });
    expect(() => fill("{nope", { message: "", session: "", history: [] })).toThrow("not valid JSON");
  });
  it("reads nested replies and not inherited fields", () => {
    expect(dig({ a: { b: [{ c: "x" }] } }, "a.b[0].c")).toBe("x");
    expect(dig({}, "constructor.name")).toBeUndefined();
  });
});

describe("the samples", () => {
  it.each(samples.flatMap((s) => s.runs.map((r) => [s, r] as const)))("play through the real engine", async (s, r) => {
    const { run, conversations } = await playRun(s, r, Date.now());
    expect(conversations).toHaveLength(r.talks.length);
    expect(run.verdict).not.toBeNull();
  });
  it("cost roughly what the estimate says", async () => {
    const s = samples[0]!;
    const { run } = await playRun(s, s.runs[0]!, Date.now());
    const guess = estimateRun({
      spec: s.agent.spec, rules: sampleRules(s), conflicts: [], limits: [], turns: 30, repeats: 1, connection: s.agent.connection, models: run.models,
      scenarios: s.runs[0]!.talks.map((t) => ({ turns: t.lines.length })), fresh: 0,
    });
    const spent = Object.values(run.spend).reduce((a, b) => a + b, 0);
    expect(guess / spent).toBeGreaterThan(0.6);
    expect(guess / spent).toBeLessThan(1.8);
  });
});
