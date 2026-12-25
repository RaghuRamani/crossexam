import type { Conversation, Run } from "../shared/types";
import { SEVERITIES } from "../shared/types";
import { live } from "./score";

/** A cell that starts like a formula is a way into someone's spreadsheet. Make it text. */
export function cell(value: string | number) {
  const text = String(value);
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const COLUMNS = [
  "agent", "run_id", "run_name", "scenario", "session_id", "turn", "interaction_id", "worst", "problems", "problem_details",
  "customer_message", "agent_reply", "tools", "seconds",
];

/** One line per message, with the id a developer needs to find it in their own logs. */
export function report(chats: { run: Pick<Run, "id" | "agentName" | "label" | "isSample">; conversation: Conversation }[]): string {
  const lines = chats.flatMap(({ run, conversation: c }) =>
    c.turns.map((t) => {
      const found = live(c.findings).filter((f) => f.turn === t.index).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
      return [
        run.agentName, run.id, run.isSample ? `Example: ${run.label}` : run.label, c.scenario.title, c.id, t.index + 1, t.externalId,
        found[0]?.severity ?? (c.status === "done" ? "ok" : "not judged"),
        found.map((f) => f.ruleTitle).join("; "),
        found.map((f) => `[${f.severity}] ${f.ruleTitle}: ${f.quote ? `"${f.quote}" ` : ""}${f.why}${f.expected ? ` Expected: ${f.expected}` : ""}`).join("\n"),
        t.user, t.error ? `ERROR: ${t.error}` : t.agent, t.tools.map((x) => x.name).join(", "), t.latencyMs / 1000,
      ];
    }),
  );
  // The byte order mark tells Excel this is UTF-8.
  return `\uFEFF${[COLUMNS, ...lines].map((l) => l.map(cell).join(",")).join("\r\n")}\r\n`;
}
