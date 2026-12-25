/** US dollars per million tokens, first-party Claude API rates, December 2026. */
export interface Price {
  input: number;
  output: number;
}

export const CLAUDE_MODELS: { id: string; name: string; price: Price; note: string }[] = [
  { id: "claude-opus-5-6", name: "Claude Opus 5.6", price: { input: 4, output: 20 }, note: "Most careful" },
  { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", price: { input: 2, output: 10 }, note: "Balanced" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", price: { input: 0.1, output: 0.5 }, note: "Cheapest" },
];

const PRICES = new Map(CLAUDE_MODELS.map((m) => [m.id, m.price]));
/** An unknown model is priced as the dearest one, so a budget can only stop early, never late. */
const DEAREST: Price = { input: 10, output: 50 };

export const priceOf = (model: string): Price => PRICES.get(model) ?? DEAREST;
export const modelName = (id: string) => CLAUDE_MODELS.find((m) => m.id === id)?.name ?? id;

export interface Usage {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
}

export function costOf(price: Price, u: Usage): number {
  const cached = (u.cacheRead ?? 0) * 0.1 + (u.cacheWrite ?? 0) * 1.25;
  return ((u.input + cached) * price.input + u.output * price.output) / 1_000_000;
}

/** Rough size of a text in tokens. Only used to guess the next call's cost. */
export const roughTokens = (text: string) => Math.ceil(text.length / 3.4);
