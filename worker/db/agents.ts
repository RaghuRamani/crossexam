import type {
  Agent, AgentInput, AgentListItem, Category, Conflict, ConflictInput, Connection, Rule, RuleInput, Safety, Scenario, ScenarioInput, Settings,
} from "../../shared/types";

type Row = Record<string, any>;

const listItem = (r: Row): AgentListItem => ({
  id: r.id,
  name: r.name,
  company: r.company,
  category: r.category as Category,
  summary: r.summary,
  kind: r.kind ?? (JSON.parse(r.connection) as Connection).kind,
  isPublic: !!r.is_public,
  isSample: !!r.is_sample,
});

const toRule = (r: Row): Rule => ({
  id: r.id,
  agentId: r.agent_id,
  position: r.position,
  title: r.title,
  detail: r.detail,
  severity: r.severity,
  check: r.check_json ? JSON.parse(r.check_json) : null,
  specRef: r.spec_ref,
});

const toConflict = (r: Row): Conflict => ({
  id: r.id, agentId: r.agent_id, title: r.title, specSays: r.spec_says, agentSays: r.agent_says, status: r.status, ruling: r.ruling,
  specRef: r.spec_ref, evidence: r.evidence,
});

const toScenario = (r: Row): Scenario => ({
  id: r.id, agentId: r.agent_id, title: r.title, kind: r.kind, persona: r.persona, goal: r.goal,
  language: r.language, opening: r.opening, steps: JSON.parse(r.steps), expect: JSON.parse(r.expect), turns: r.turns, source: r.source,
});

export async function listAgents(db: D1Database, owner: boolean): Promise<AgentListItem[]> {
  const { results } = await db.prepare(
    `SELECT id, name, company, category, summary, json_extract(connection, '$.kind') AS kind, is_public, is_sample
     FROM agents WHERE ?1 OR is_public ORDER BY is_sample, created_at DESC, name`,
  ).bind(owner ? 1 : 0).all();
  return results.map(listItem);
}

/** The full row, for the server's own use. Includes the sealed key. */
export async function agentRow(db: D1Database, id: string) {
  const r = await db.prepare("SELECT * FROM agents WHERE id = ?").bind(id).first<Row>();
  return r && { agent: r, connection: JSON.parse(r.connection) as Connection };
}

const SAFE: Safety = { avoid: [], limits: [], reminders: "", blockedTools: [] };
export const safetyOf = (r: Row): Safety => ({ ...SAFE, ...JSON.parse(r.safety) });

/** What a reader may see. A visitor never gets the address or headers of someone's agent. */
export function toAgent(r: Row, owner: boolean): Agent {
  const connection = JSON.parse(r.connection) as Connection;
  return { ...listItem(r), spec: r.spec, safety: safetyOf(r), connection: owner || (r.is_sample && connection.kind === "claude") ? connection : null, hasKey: !!r.secret };
}

export async function agentParts(db: D1Database, id: string) {
  const [rules, conflicts, scenarios] = await db.batch<Row>([
    db.prepare("SELECT * FROM rules WHERE agent_id = ? ORDER BY position").bind(id),
    db.prepare("SELECT * FROM conflicts WHERE agent_id = ? ORDER BY status <> 'open', created_at").bind(id),
    db.prepare("SELECT * FROM scenarios WHERE agent_id = ? ORDER BY created_at, title").bind(id),
  ]);
  return { rules: rules!.results.map(toRule), conflicts: conflicts!.results.map(toConflict), scenarios: scenarios!.results.map(toScenario) };
}

export const insertAgent = (db: D1Database, id: string, a: AgentInput, secret: string) =>
  db.prepare("INSERT INTO agents (id, name, company, category, summary, spec, connection, secret, safety, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(id, a.name, a.company, a.category, a.summary, a.spec, JSON.stringify(a.connection), secret, JSON.stringify(a.safety), Date.now());

export const insertRule = (db: D1Database, id: string, agentId: string, position: number, r: RuleInput) =>
  db.prepare("INSERT INTO rules (id, agent_id, position, title, detail, severity, check_json, spec_ref) VALUES (?,?,?,?,?,?,?,?)")
    .bind(id, agentId, position, r.title, r.detail, r.severity, r.check ? JSON.stringify(r.check) : null, r.specRef);

export const updateRule = (db: D1Database, id: string, r: RuleInput) =>
  db.prepare("UPDATE rules SET title=?, detail=?, severity=?, check_json=?, spec_ref=? WHERE id=?")
    .bind(r.title, r.detail, r.severity, r.check ? JSON.stringify(r.check) : null, r.specRef, id);

export const insertConflict = (db: D1Database, id: string, agentId: string, x: ConflictInput) =>
  db.prepare("INSERT INTO conflicts (id, agent_id, title, spec_says, agent_says, status, ruling, spec_ref, evidence, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(id, agentId, x.title, x.specSays, x.agentSays, x.status, x.ruling, x.specRef, x.evidence, Date.now());

export const updateConflict = (db: D1Database, id: string, x: ConflictInput) =>
  db.prepare("UPDATE conflicts SET title=?, spec_says=?, agent_says=?, status=?, ruling=?, spec_ref=?, evidence=? WHERE id=?")
    .bind(x.title, x.specSays, x.agentSays, x.status, x.ruling, x.specRef, x.evidence, id);

export const insertScenario = (db: D1Database, id: string, agentId: string, s: ScenarioInput, source: Scenario["source"]) =>
  db.prepare("INSERT INTO scenarios (id, agent_id, title, kind, persona, goal, language, opening, steps, expect, turns, source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(id, agentId, s.title, s.kind, s.persona, s.goal, s.language, s.opening, JSON.stringify(s.steps), JSON.stringify(s.expect), s.turns, source, Date.now());

export const updateScenario = (db: D1Database, id: string, s: ScenarioInput) =>
  db.prepare("UPDATE scenarios SET title=?, kind=?, persona=?, goal=?, language=?, opening=?, steps=?, expect=?, turns=? WHERE id=?")
    .bind(s.title, s.kind, s.persona, s.goal, s.language, s.opening, JSON.stringify(s.steps), JSON.stringify(s.expect), s.turns, id);

export const DEFAULTS: Settings = { testerModel: "claude-haiku-5-5", judgeModel: "claude-opus-5-6", budgetUsd: 0.5 };

export async function readSettings(db: D1Database): Promise<Settings> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'suite'").first<{ value: string }>();
  return { ...DEFAULTS, ...(row ? JSON.parse(row.value) : {}) };
}

export const writeSettings = (db: D1Database, s: Settings) =>
  db.prepare("INSERT INTO settings (key, value) VALUES ('suite', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(JSON.stringify(s)).run();
