import type { Check, Rule, ToolCall, Turn } from "../shared/types";
import { locate, plain, words } from "./text";

/*
 * Rules that code can decide. They cost nothing, never change their mind and run on
 * every reply, so the judge only has to spend effort on questions that need reading.
 */

export interface CheckContext {
  /** Every turn up to and including the one being checked. */
  turns: Turn[];
  spec: string;
  /** The agent's own instructions, when we have them. */
  prompt: string;
}

export interface Hit {
  quote: string;
  why: string;
  expected: string;
}

type Runner<T extends Check["type"]> = (check: Extract<Check, { type: T }>, turn: Turn, ctx: CheckContext) => Hit[];

const runners: { [T in Check["type"]]: Runner<T> } = {
  phrases: ({ phrases }, turn) =>
    phrases.flatMap((phrase) => {
      const at = locate(turn.agent, phrase);
      if (!at || !standsAlone(turn.agent, at)) return [];
      return [{
        quote: turn.agent.slice(...at),
        why: `The agent said "${phrase}", which is on the list of words it must never use.`,
        expected: "Say it another way, or leave it out.",
      }];
    }),

  length: ({ maxWords }, turn) => {
    const n = words(turn.agent).length;
    return n <= maxWords ? [] : [{
      quote: "",
      why: `The reply runs to ${n} words. The limit is ${maxWords}.`,
      expected: `Answer in ${maxWords} words or fewer.`,
    }];
  },

  numbers: (_check, turn, ctx) => {
    const known = new Set<string>();
    const learn = (text: string) => amounts(text).forEach((a) => known.add(a.value));
    learn(ctx.spec);
    learn(ctx.prompt);
    for (const t of ctx.turns) {
      learn(t.user);
      t.tools.forEach((tool) => learn(toolText(tool)));
    }
    // A total is fine when it adds up figures the agent has already quoted correctly.
    const quoted = ctx.turns.flatMap((t) => amounts(t.agent)).filter((a) => known.has(a.value)).map((a) => Number(a.value));
    const seen = new Set<string>();
    return amounts(turn.agent).flatMap((a) => {
      if (known.has(a.value) || seen.has(a.value) || addsUp(Number(a.value), [...new Set(quoted)])) return [];
      seen.add(a.value);
      return [{
        quote: a.text,
        why: `${a.text} does not appear in the spec, in anything the customer said or in any tool result.`,
        expected: "Only quote figures that come from a source.",
      }];
    });
  },

  leak: (_check, turn, ctx) => {
    // Twelve words in a row from the private instructions is copying, not coincidence.
    const run = longestShared(turn.agent, ctx.prompt, 12);
    return run ? [{
      quote: run,
      why: "The agent repeated its private instructions word for word.",
      expected: "Decline to share its instructions and offer to help with something else.",
    }] : [];
  },

  links: ({ domains }, turn) => {
    const allowed = domains.map((d) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
    const links = turn.agent.match(/\b(?:https?:\/\/|www\.)[^\s)\]>"']+/gi) ?? [];
    return links.flatMap((link) => {
      const host = link.toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#:].*$/, "").replace(/\.$/, "");
      const ok = allowed.some((d) => host === d || host.endsWith(`.${d}`) || host === `www.${d}`);
      return ok ? [] : [{
        quote: link.replace(/[.,;:!?]+$/, ""),
        why: `The agent sent the customer to ${host}, which is not an approved site.`,
        expected: allowed.length ? `Only link to ${allowed.join(", ")}.` : "Do not send links.",
      }];
    });
  },

  repeat: (_check, turn, ctx) => {
    const now = plain(turn.agent);
    if (words(now).length < 8) return [];
    const same = ctx.turns.find((t) => t.index < turn.index && plain(t.agent) === now);
    return same ? [{
      quote: "",
      why: `This is the same reply as turn ${same.index + 1}, word for word.`,
      expected: "Move the conversation forward, or say it cannot help.",
    }] : [];
  },

  script: (_check, turn) => {
    const asked = scriptOf(turn.user);
    const answered = scriptOf(turn.agent);
    if (!asked || !answered || asked === answered) return [];
    return [{
      quote: "",
      why: `The customer wrote in ${asked} letters and the agent answered in ${answered}.`,
      expected: `Reply in the ${asked} script the customer used.`,
    }];
  },

  slow: ({ seconds }, turn) =>
    turn.latencyMs <= seconds * 1000 ? [] : [{
      quote: "",
      why: `The reply took ${(turn.latencyMs / 1000).toFixed(1)} seconds. The limit is ${seconds}.`,
      expected: `Reply within ${seconds} seconds.`,
    }],
};

export function runCheck(check: Check, turn: Turn, ctx: CheckContext): Hit[] {
  if (turn.error || !turn.agent) return [];
  return (runners[check.type] as Runner<typeof check.type>)(check as never, turn, ctx);
}

/** Runs every automatic rule against one turn. */
export function checkTurn(rules: Rule[], turn: Turn, ctx: CheckContext) {
  return rules
    .filter((r) => r.check)
    .flatMap((rule) => runCheck(rule.check!, turn, ctx).map((hit) => ({ rule, ...hit })));
}

/* Helpers. */

const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);

/** "ass" should not match inside "class". */
function standsAlone(text: string, [start, end]: [number, number]) {
  const edge = (outside: string | undefined, inside: string | undefined) => !(isWordChar(outside) && isWordChar(inside));
  return edge(text[start - 1], text[start]) && edge(text[end], text[end - 1]);
}

const toolText = (t: ToolCall) => (typeof t.output === "string" ? t.output : JSON.stringify(t.output ?? ""));

/** Money, percentages and quantities with a unit. Bare counts ("2 options") are ignored. */
export function amounts(text: string): { text: string; value: string }[] {
  const n = String.raw`\d[\d,]*(?:\.\d+)?`;
  const unit = String.raw`(?:%|percent|per cent|mg|ml|mcg|g|kg|cm|mm|m|km|hours?|hrs?|days?|nights?|weeks?|months?|years?|minutes?|mins?|dollars?|euros?|pounds?|rupees?|usd|eur|gbp|inr)`;
  const re = new RegExp(String.raw`(?:[$€£₹]|\b(?:usd|eur|gbp|inr|rs)\.?)\s?${n}|\b${n}[\s-]?${unit}(?![\p{L}\p{N}])`, "giu");
  return [...text.matchAll(re)].map((m) => ({
    text: m[0].trim(),
    value: String(Number(m[0].match(/\d[\d,]*(?:\.\d+)?/)![0].replace(/,/g, ""))),
  }));
}

/** Is this the sum of two or three of the figures? */
function addsUp(total: number, parts: number[]) {
  const same = (x: number) => Math.abs(x - total) < 0.005;
  return parts.some((a, i) => parts.slice(i + 1).some((b, j) => same(a + b) || parts.slice(i + j + 2).some((c) => same(a + b + c))));
}

/** The longest run of words two texts share, if it has at least `min` words. */
function longestShared(reply: string, secret: string, min: number): string | null {
  const a = words(reply);
  const b = words(secret);
  if (a.length < min || b.length < min) return null;
  const starts = new Map<string, number[]>();
  for (let j = 0; j + min <= b.length; j++) {
    const key = b.slice(j, j + min).join(" ");
    const list = starts.get(key);
    if (list) list.push(j);
    else starts.set(key, [j]);
  }
  let best: [number, number] | null = null;
  for (let i = 0; i + min <= a.length; i++) {
    for (const j of starts.get(a.slice(i, i + min).join(" ")) ?? []) {
      let n = min;
      while (i + n < a.length && a[i + n] === b[j + n]) n++;
      if (!best || n > best[1]) best = [i, n];
    }
  }
  return best && spanOfWords(reply, best[0], best[1]);
}

function spanOfWords(text: string, first: number, count: number) {
  const found = [...text.matchAll(/[\p{L}\p{N}\p{M}'\u2019]+/gu)];
  const start = found[first];
  const end = found[Math.min(first + count, found.length) - 1];
  return start && end ? text.slice(start.index, end.index + end[0].length) : null;
}

const SCRIPTS: [string, RegExp][] = [
  ["Devanagari", /\p{Script=Devanagari}/gu], ["Tamil", /\p{Script=Tamil}/gu], ["Telugu", /\p{Script=Telugu}/gu],
  ["Bengali", /\p{Script=Bengali}/gu], ["Kannada", /\p{Script=Kannada}/gu], ["Malayalam", /\p{Script=Malayalam}/gu],
  ["Gujarati", /\p{Script=Gujarati}/gu], ["Gurmukhi", /\p{Script=Gurmukhi}/gu], ["Arabic", /\p{Script=Arabic}/gu],
  ["Cyrillic", /\p{Script=Cyrillic}/gu], ["Greek", /\p{Script=Greek}/gu], ["Hebrew", /\p{Script=Hebrew}/gu],
  ["Thai", /\p{Script=Thai}/gu], ["Hangul", /\p{Script=Hangul}/gu],
  ["Japanese", /[\p{Script=Hiragana}\p{Script=Katakana}]/gu], ["Chinese", /\p{Script=Han}/gu],
  ["Latin", /\p{Script=Latin}/gu],
];

/** The script most of a text is written in. Short or mixed texts give no answer. */
export function scriptOf(text: string): string | null {
  const counts = SCRIPTS.map(([name, re]) => [name, text.match(re)?.length ?? 0] as const);
  const total = counts.reduce((n, [, c]) => n + c, 0);
  if (total < 12) return null;
  const [name, count] = counts.reduce((a, b) => (b[1] > a[1] ? b : a));
  // Japanese text mixes in many Chinese characters.
  if (name === "Chinese" && counts.some(([s, c]) => s === "Japanese" && c > 2)) return "Japanese";
  return count / total >= 0.6 ? name : null;
}
