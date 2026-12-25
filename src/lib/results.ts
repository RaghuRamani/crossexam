import { unjudged } from "../../engine/score";
import { SEVERITIES, type Conversation, type Finding, type Run, type RunDetail, type Severity } from "../../shared/types";
import { runName, when } from "./words";

/* What the pages want to know about past runs. All of it is worked out here, from the runs themselves. */

export interface Chat {
  run: Run;
  c: Conversation;
}
export const chatsOf = (runs: RunDetail[]): Chat[] => runs.flatMap(({ run, conversations }) => conversations.map((c) => ({ run, c })));

export type Result = "running" | "fail" | "pass" | "incomplete";
export const RESULTS: Record<Result, string> = { fail: "Failed", pass: "Passed", incomplete: "Not fully judged", running: "Running" };

/** A blocker or a serious problem fails a conversation, even one the judge never finished. */
export function resultOf(c: Conversation): Result {
  if (c.status === "waiting" || c.status === "talking" || c.status === "judging") return "running";
  if (problemsOf(c).some((f) => f.severity !== "polish")) return "fail";
  return c.status === "done" ? "pass" : "incomplete";
}

const rank = (f: Finding) => SEVERITIES.indexOf(f.severity);
/** What still counts, worst first. */
export const problemsOf = (c: Conversation) => c.findings.filter((f) => !f.dismissed).sort((a, b) => rank(a) - rank(b) || a.turn - b.turn);
export const worstOf = (c: Conversation): Severity | null => problemsOf(c)[0]?.severity ?? null;
export const problemsAt = (c: Conversation, turn: number) => problemsOf(c).filter((f) => f.turn === turn);
export const missed = unjudged;

export const tallyOf = (c: Conversation) => {
  const n = { blocker: 0, serious: 0, polish: 0 };
  for (const f of problemsOf(c)) n[f.severity]++;
  return n;
};

/** What went wrong, in words. */
export function gist(c: Conversation) {
  if (c.status === "waiting") return "Waiting for its turn";
  if (c.status === "talking") return `Turn ${Math.max(1, c.turns.length)}, still talking`;
  if (c.status === "judging") return "The judge is reading it";
  const names = [...new Set(problemsOf(c).map((f) => f.ruleTitle))];
  const text = names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "");
  if (missed(c)) return text ? `${text}. Not judged yet` : "Not judged yet";
  if (c.status !== "done") return c.error || "It never started";
  return text || "No problems found";
}

/* The filter lives in the address, so a filtered list can be bookmarked and Back works. */

export interface Filter {
  q: string;
  result: string;
  rule: string;
  decision: string;
  run: string;
}
const FIELDS = ["q", "result", "rule", "decision", "run"] as const;
export const readFilter = (p: URLSearchParams) => Object.fromEntries(FIELDS.map((k) => [k, p.get(k) ?? ""])) as unknown as Filter;
export const writeFilter = (f: Partial<Filter>) => {
  const text = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  return text && `?${text}`;
};

export function filterChats(chats: Chat[], f: Filter) {
  const q = f.q.trim().toLowerCase();
  return chats.filter(({ run, c }) =>
    (!f.run || run.id === f.run) && (!f.result || resultOf(c) === f.result)
    && (!f.rule || problemsOf(c).some((x) => x.ruleId === f.rule))
    && (!f.decision || problemsOf(c).some((x) => x.conflictId === f.decision))
    && (!q || [c.scenario.title, c.id, run.label, ...c.turns.flatMap((t) => [t.user, t.agent, t.externalId])].join(" ").toLowerCase().includes(q)));
}

/** The newest real result of each scenario. */
export function lastResults(runs: RunDetail[]) {
  const last = new Map<string, Chat>();
  for (const chat of chatsOf(runs)) if (!chat.run.isRehearsal && !last.has(chat.c.scenario.id)) last.set(chat.c.scenario.id, chat);
  return last;
}

/** How often each rule was broken, or each decision came up. Rehearsals do not count. */
export function tally(runs: RunDetail[], by: "ruleId" | "conflictId") {
  const n = new Map<string, number>();
  for (const { run, c } of chatsOf(runs)) {
    if (!run.isRehearsal) for (const f of problemsOf(c)) if (f[by]) n.set(f[by], (n.get(f[by]) ?? 0) + 1);
  }
  return n;
}

/** Where those counts come from, in words. */
export const countedIn = (runs: RunDetail[]) => (runs.every(({ run }) => run.isSample || run.isRehearsal) ? "in the examples" : "in tests");

/** Everything a developer needs to find this chat in their own logs. */
export function idsFor({ run, c }: Chat) {
  const wrong = c.turns.filter((t) => problemsAt(c, t.index).some((f) => f.severity !== "polish"));
  return [
    `Agent: ${run.agentName}`, `Run: ${runName(run)}, ${when(run.createdAt)} (${run.id})`, `Session id: ${c.id}`, "Turns with problems:",
    ...wrong.map((t) => `  Turn ${t.index + 1}: ${t.externalId ? `reply id ${t.externalId}` : "no reply id"}: ${problemsAt(c, t.index).map((f) => f.ruleTitle).join(", ")}`),
    ...(wrong.length ? [] : ["  none"]),
  ].join("\n");
}
