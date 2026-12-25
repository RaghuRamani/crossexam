import type { Spend, SpendReport, SpendTotal } from "../../shared/types";

/** Writes down what something cost so far. A run calls this again as it goes, with the same id. */
export const noteSpend = (
  db: D1Database,
  x: { id: string; agentId: string; kind: "run" | "try"; at: number; spend: Spend; conversations: number },
) =>
  db.prepare(
    `INSERT INTO spend (id, agent_id, kind, at, agent, tester, judge, writer, conversations) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
     ON CONFLICT(id) DO UPDATE SET agent=?5, tester=?6, judge=?7, writer=?8, conversations=?9`,
  ).bind(x.id, x.agentId, x.kind, x.at, x.spend.agent, x.spend.tester, x.spend.judge, x.spend.writer, x.conversations);

/* A visitor never learns what the owner has spent, only what the runs on show cost. The scripted examples count only while there is nothing real. */
const ON_SHOW = `(SELECT agent_id, 'run' AS kind, created_at AS at, json_extract(spend, '$.agent') AS agent, json_extract(spend, '$.tester') AS tester,
  json_extract(spend, '$.judge') AS judge, json_extract(spend, '$.writer') AS writer, json_extract(counts, '$.finished') AS conversations
  FROM runs WHERE is_public AND NOT is_rehearsal AND is_sample = ?2)`;

const none = (): SpendTotal => ({ agent: 0, tester: 0, judge: 0, writer: 0, today: 0, runs: 0, conversations: 0 });

/** `since` is midnight where the reader is. */
export async function spendReport(db: D1Database, owner: boolean, since: number): Promise<SpendReport> {
  const totals = async (from: string, ...values: number[]) => (await db.prepare(
    `SELECT agent_id AS id, SUM(agent) AS agent, SUM(tester) AS tester, SUM(judge) AS judge, SUM(writer) AS writer,
       SUM(CASE WHEN at >= ?1 THEN agent + tester + judge + writer ELSE 0 END) AS today,
       SUM(kind = 'run') AS runs, SUM(conversations) AS conversations
     FROM ${from} GROUP BY agent_id`,
  ).bind(since, ...values).all<SpendTotal & { id: string }>()).results;
  let results = await (owner ? totals("spend") : totals(ON_SHOW, 0));
  const example = !owner && !results.length;
  if (example) results = await totals(ON_SHOW, 1);
  const all = none();
  for (const r of results) for (const k of Object.keys(all) as (keyof SpendTotal)[]) all[k] += r[k];
  return { example, all, agents: Object.fromEntries(results.map(({ id, ...total }) => [id, total])) };
}
