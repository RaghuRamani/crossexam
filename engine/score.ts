import type { Conversation, ConversationVerdict, Finding, RunCounts, RunVerdict } from "../shared/types";
import { SEVERITIES } from "../shared/types";

export const live = (findings: Finding[]) => findings.filter((f) => !f.dismissed);

/** One blocker fails a conversation. Polish never does. */
export function conversationVerdict(findings: Finding[]): Exclude<ConversationVerdict, null> {
  const open = live(findings);
  if (open.some((f) => f.severity === "blocker")) return "fail";
  return open.some((f) => f.severity === "serious") ? "issues" : "pass";
}

export function countRun(conversations: Pick<Conversation, "status" | "findings">[]): RunCounts {
  const counts: RunCounts = { conversations: conversations.length, finished: 0, blocker: 0, serious: 0, polish: 0 };
  for (const c of conversations) {
    if (c.status === "done") counts.finished++;
    for (const f of live(c.findings)) counts[f.severity]++;
  }
  return counts;
}

/** One blocker anywhere fails the run, even an unfinished one. */
export function runVerdict(counts: RunCounts): Exclude<RunVerdict, null> {
  if (counts.blocker) return "fail";
  if (counts.finished < counts.conversations || !counts.conversations) return "incomplete";
  return counts.serious ? "issues" : "pass";
}

/** Something was said, and the judge never got to read it. */
export const unjudged = (c: Pick<Conversation, "status" | "turns">) =>
  (c.status === "skipped" || c.status === "error") && c.turns.some((t) => t.agent);

export const worst = (findings: Finding[]) =>
  SEVERITIES.find((s) => live(findings).some((f) => f.severity === s)) ?? null;
