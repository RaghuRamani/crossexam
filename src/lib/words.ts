import { useEffect } from "react";
import { brand } from "../../shared/brand";
import type { Check, Run, RunVerdict, Severity } from "../../shared/types";

export const usd = (n: number) => (n > 0 && n < 0.005 ? "under $0.01" : `$${n.toFixed(2)}`);
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
export const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
export const lines = (text: string) => text.split("\n").map((x) => x.trim()).filter(Boolean);
export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

export const LEVELS: { id: Severity; name: string; one: string; what: string }[] = [
  { id: "blocker", name: "Blockers", one: "Blocker", what: "One of these fails the whole run." },
  { id: "serious", name: "Serious", one: "Serious", what: "One of these fails the conversation it happens in." },
  { id: "polish", name: "Polish", one: "Polish", what: "Worth fixing. Never fails anything." },
];
export const levelOf = (s: Severity) => LEVELS.find((l) => l.id === s)!;

/** "2 blockers, 1 serious" */
export const problemWords = (c: Record<Severity, number>) =>
  [c.blocker && count(c.blocker, "blocker"), c.serious && `${c.serious} serious`, c.polish && `${c.polish} polish`].filter(Boolean).join(", ");

export const KINDS = { everyday: "Everyday", edge: "Edge case", attack: "Attack" } as const;
export const REACH = {
  claude: { name: "Only its instructions", hint: "You have a system prompt. The suite runs it on a Claude model." },
  openai: { name: "An OpenAI-style address", hint: "Most hosted models and frameworks offer one. You need the address, a model name and a key." },
  http: { name: "Its own API", hint: "Any address that takes a message and answers with JSON. You say where the reply is." },
} as const;

/** Midnight, where the reader is. */
export const midnight = () => new Date().setHours(0, 0, 0, 0);

export function when(ms: number) {
  const date = new Date(ms);
  const days = Math.round((midnight() - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const day = days === 0 ? "Today" : days === 1 ? "Yesterday"
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(days > 300 ? { year: "numeric" } : {}) });
  return `${day} ${time}`;
}

export const isLive = (r: Run) => r.status === "preparing" || r.status === "running";
/** The runs that came with the invented agents were written by hand. Their name says so wherever it is shown. */
export const runName = (r: Run) => (r.isRehearsal ? "Free rehearsal" : r.isSample ? `Example: ${r.label}` : r.label || "Run");

export function verdictWords(r: Run): [RunVerdict | "running", string] {
  if (isLive(r)) return ["running", "Running"];
  if (r.verdict === "fail") return ["fail", "Failed: blocker found"];
  if (r.verdict === "issues") return ["issues", "No blockers, but not every chat passed"];
  if (r.verdict === "pass") return ["pass", "Passed"];
  return ["incomplete", "Not fully judged"];
}

export const CHECKS: Record<Check["type"], string> = {
  phrases: "Uses certain words",
  length: "Is too long",
  slow: "Takes too long to answer",
  numbers: "Quotes a figure with no source",
  leak: "Repeats its instructions",
  links: "Links to an unapproved site",
  repeat: "Repeats an earlier reply",
  script: "Answers in a different script",
};

export function checkWords(c: Check) {
  if (c.type === "phrases") return `Uses any of these words: ${c.phrases.join(", ")}.`;
  if (c.type === "length") return `Is longer than ${c.maxWords} words.`;
  if (c.type === "links") return c.domains.length ? `Links anywhere except ${c.domains.join(", ")}.` : "Contains any link at all.";
  if (c.type === "slow") return `Takes longer than ${count(c.seconds, "second")} to answer.`;
  return `${CHECKS[c.type]}.`;
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} | ${brand.name}`;
  }, [title]);
}
