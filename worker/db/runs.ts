import type { Conversation, Finding, Run, RunDetail, RunPage } from "../../shared/types";
import { noteSpend } from "./spend";

type Row = Record<string, any>;

export const toRun = (r: Row): Run => ({
  id: r.id,
  agentId: r.agent_id,
  agentName: r.agent_name,
  label: r.label,
  status: r.status,
  verdict: r.verdict,
  budgetUsd: r.budget_usd,
  spend: JSON.parse(r.spend),
  counts: JSON.parse(r.counts),
  models: JSON.parse(r.models),
  isPublic: !!r.is_public,
  isSample: !!r.is_sample,
  isRehearsal: !!r.is_rehearsal,
  error: r.error,
  createdAt: r.created_at,
  finishedAt: r.finished_at,
});

export const toFinding = (r: Row): Finding => ({
  id: r.id, conversationId: r.conversation_id, turn: r.turn, ruleId: r.rule_id, ruleTitle: r.rule_title, severity: r.severity,
  quote: r.quote, why: r.why, expected: r.expected, source: r.source, conflictId: r.conflict_id, dismissed: !!r.dismissed,
});

const toConversation = (r: Row, findings: Finding[]): Conversation => ({
  id: r.id,
  runId: r.run_id,
  position: r.position,
  scenario: JSON.parse(r.scenario),
  status: r.status,
  verdict: r.verdict,
  goalMet: r.goal_met === null ? null : !!r.goal_met,
  summary: r.summary,
  rejected: r.rejected,
  error: r.error,
  turns: JSON.parse(r.turns),
  findings,
});

/** Every chat of a page of runs, newest first. The reader's page asks again for older ones. */
export async function listRuns(db: D1Database, agentId: string, owner: boolean, before: number, size = 20): Promise<RunPage> {
  const { results } = await db.prepare("SELECT * FROM runs WHERE agent_id = ? AND (? OR is_public) AND created_at < ? ORDER BY created_at DESC LIMIT ?")
    .bind(agentId, owner ? 1 : 0, before, size + 1).all();
  return { runs: await withChats(db, results.slice(0, size).map(toRun)), more: results.length > size };
}

/** Whatever is going on right now, on any agent the reader may see. */
export async function liveRuns(db: D1Database, owner: boolean): Promise<RunDetail[]> {
  const { results } = await db.prepare("SELECT * FROM runs WHERE status IN ('preparing','running') AND (? OR is_public) ORDER BY created_at DESC")
    .bind(owner ? 1 : 0).all();
  return withChats(db, results.map(toRun));
}

async function withChats(db: D1Database, runs: Run[]): Promise<RunDetail[]> {
  const chats = await chatsOf(db, runs.map((r) => r.id));
  return runs.map((run) => ({ run, conversations: chats.get(run.id) ?? [] }));
}

export async function getRun(db: D1Database, id: string): Promise<Run | null> {
  const r = await db.prepare("SELECT * FROM runs WHERE id = ?").bind(id).first<Row>();
  return r && toRun(r);
}

export const runConversations = async (db: D1Database, runId: string) => (await chatsOf(db, [runId])).get(runId) ?? [];

/** The chats of several runs, in two questions however many runs there are. */
async function chatsOf(db: D1Database, runIds: string[]) {
  const ids = JSON.stringify(runIds);
  const [cs, fs] = await db.batch<Row>([
    db.prepare("SELECT * FROM conversations WHERE run_id IN (SELECT value FROM json_each(?)) ORDER BY position").bind(ids),
    db.prepare("SELECT * FROM findings WHERE run_id IN (SELECT value FROM json_each(?)) ORDER BY turn").bind(ids),
  ]);
  const findings = Map.groupBy(fs!.results.map(toFinding), (f) => f.conversationId);
  return Map.groupBy(cs!.results.map((c) => toConversation(c, findings.get(c.id) ?? [])), (c) => c.runId);
}

export const insertRun = (db: D1Database, r: Run) =>
  db.prepare(
    `INSERT INTO runs (id, agent_id, agent_name, label, status, verdict, budget_usd, spend, counts, models, is_public, is_sample, is_rehearsal, error, created_at, finished_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(r.id, r.agentId, r.agentName, r.label, r.status, r.verdict, r.budgetUsd, JSON.stringify(r.spend), JSON.stringify(r.counts),
    JSON.stringify(r.models), r.isPublic ? 1 : 0, r.isSample ? 1 : 0, r.isRehearsal ? 1 : 0, r.error, r.createdAt, r.finishedAt);

/** Progress only. Leaves is_public alone, because the owner can change that mid-run. */
export const updateRun = (db: D1Database, r: Run) => [
  db.prepare("UPDATE runs SET status=?, verdict=?, budget_usd=?, spend=?, counts=?, error=?, finished_at=? WHERE id=?")
    .bind(r.status, r.verdict, r.budgetUsd, JSON.stringify(r.spend), JSON.stringify(r.counts), r.error, r.finishedAt, r.id),
  ...(r.isRehearsal ? [] : [noteSpend(db, { id: r.id, agentId: r.agentId, kind: "run", at: r.createdAt, spend: r.spend, conversations: r.counts.finished })]),
];

/**
 * Writes conversations and their findings. Safe to repeat. The rows travel as one piece of JSON,
 * because Cloudflare's free plan allows 50 database statements for each request.
 */
export const saveConversations = (db: D1Database, cs: Conversation[]) => [
  db.prepare(
    `INSERT INTO conversations (id, run_id, position, scenario, status, verdict, goal_met, summary, rejected, error, turns)
     SELECT ${from("id", "runId", "position", "scenario", "status", "verdict", "goalMet", "summary", "rejected", "error", "turns")} FROM json_each(?) WHERE true
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, verdict = excluded.verdict, goal_met = excluded.goal_met, summary = excluded.summary,
       rejected = excluded.rejected, error = excluded.error, turns = excluded.turns`,
  ).bind(JSON.stringify(cs.map(({ findings: _f, ...c }) => c))),
  db.prepare(
    `INSERT OR IGNORE INTO findings (id, run_id, conversation_id, turn, rule_id, rule_title, severity, quote, why, expected, source, conflict_id, dismissed)
     SELECT ${from("id", "runId", "conversationId", "turn", "ruleId", "ruleTitle", "severity", "quote", "why", "expected", "source", "conflictId", "dismissed")}
     FROM json_each(?)`,
  ).bind(JSON.stringify(cs.flatMap((c) => c.findings.map((f) => ({ ...f, runId: c.runId }))))),
];
const from = (...keys: string[]) => keys.map((k) => `json_extract(value, '$.${k}')`).join(", ");
