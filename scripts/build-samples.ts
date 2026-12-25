/* Writes migrations/0002_samples.sql from the scripted conversations in engine/samples. */
import { writeFileSync } from "node:fs";
import { samples } from "../engine/samples";
import { playRun, sampleConflicts, sampleRules, sampleSafety, scenarioId } from "../engine/samples/play";
import { totalSpend } from "../shared/types";

const NOW = Date.UTC(2026, 11, 23, 9, 0);
const lines = ["-- Made by `npm run samples`. Edit engine/samples instead."];
const sql = (v: unknown): string =>
  v === null || v === undefined ? "NULL"
  : typeof v === "number" ? String(v)
  : typeof v === "boolean" ? (v ? "1" : "0")
  : `'${(typeof v === "string" ? v : JSON.stringify(v)).replaceAll("'", "''")}'`;
const insert = (table: string, row: Record<string, unknown>) =>
  lines.push(`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(sql).join(", ")});`);

for (const [i, s] of samples.entries()) {
  const { connection, safety: _s, ...a } = s.agent;
  insert("agents", { id: s.id, ...a, connection, safety: sampleSafety(s), is_public: true, is_sample: true, created_at: NOW - i * 1000 });
  for (const r of sampleRules(s))
    insert("rules", { id: r.id, agent_id: s.id, position: r.position, title: r.title, detail: r.detail, severity: r.severity, check_json: r.check, spec_ref: r.specRef });
  for (const c of sampleConflicts(s))
    insert("conflicts", { id: c.id, agent_id: s.id, title: c.title, spec_says: c.specSays, agent_says: c.agentSays, status: c.status, ruling: c.ruling, spec_ref: c.specRef, evidence: c.evidence, created_at: NOW });
  for (const [n, [key, about]] of Object.entries(s.scenarios).entries()) {
    const talk = [...s.runs].reverse().flatMap((r) => r.talks).find((t) => t.scenario === key)!;
    insert("scenarios", { id: scenarioId(s, key), agent_id: s.id, steps: [], expect: [], ...about, opening: talk.lines[0]![0], turns: Math.max(4, talk.lines.length + 1), source: "written", created_at: NOW + n });
  }
  for (const scripted of s.runs) {
    const { run, conversations } = await playRun(s, scripted, NOW);
    insert("runs", {
      id: run.id, agent_id: s.id, agent_name: run.agentName, label: run.label, status: run.status, verdict: run.verdict, budget_usd: run.budgetUsd, spend: run.spend,
      counts: run.counts, models: run.models, is_public: true, is_sample: true, created_at: run.createdAt, finished_at: run.finishedAt,
    });
    for (const c of conversations) {
      insert("conversations", {
        id: c.id, run_id: run.id, position: c.position, scenario: c.scenario, status: c.status, verdict: c.verdict, goal_met: c.goalMet, summary: c.summary, rejected: 0, turns: c.turns,
      });
      for (const f of c.findings)
        insert("findings", {
          id: f.id, run_id: run.id, conversation_id: c.id, turn: f.turn, rule_id: f.ruleId, rule_title: f.ruleTitle, severity: f.severity,
          quote: f.quote, why: f.why, expected: f.expected, source: f.source, conflict_id: f.conflictId,
        });
    }
    console.log(`${s.agent.name} ${run.id}: ${run.verdict}, ${JSON.stringify(run.counts)}, about $${totalSpend(run.spend).toFixed(3)}`);
    for (const c of conversations) console.log(`   ${c.verdict!.padEnd(6)} ${c.scenario.title}: ${c.findings.map((f) => `${f.source === "check" ? "*" : ""}${f.ruleTitle}`).join("; ") || "clean"}`);
  }
}
writeFileSync("migrations/0002_samples.sql", `${lines.join("\n")}\n`);
