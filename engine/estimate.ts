import type { Conflict, Connection, Rule, Safety, ScenarioInput } from "../shared/types";
import { judgeSystem } from "./brief";
import { costOf, priceOf, roughTokens } from "./pricing";

/** A fair guess at what a run will cost, shown before anyone presses start. */
export function estimateRun(input: {
  spec: string;
  rules: Rule[];
  conflicts: Conflict[];
  /** Hidden from visitors, who get an estimate without the agent's own cost. */
  connection: Connection | null;
  limits: Safety["limits"];
  models: { tester: string; judge: string };
  scenarios: Pick<ScenarioInput, "turns">[];
  fresh: number;
  /** The longest any chat may go. */
  turns: number;
  repeats: number;
}): number {
  const { connection: c } = input;
  const lengths = [...input.scenarios.map((s) => s.turns), ...Array<number>(input.fresh).fill(6)].map((n) => Math.min(n, input.turns));
  const judgeSys = roughTokens(judgeSystem(input.spec, input.rules, input.conflicts, input.limits));
  const agentSys = !c || c.kind === "http" ? 0 : roughTokens(c.prompt);
  let usd = 0;
  for (const turns of lengths) {
    for (let t = 0; t < turns; t++) {
      const history = t * 140;
      if (t) usd += costOf(priceOf(input.models.tester), { input: 450 + history, output: 250 });
      if (!c) continue;
      if (c.kind === "http") usd += c.pricePerMessage;
      else {
        const price = c.kind === "claude" ? priceOf(c.model) : { input: c.inputPrice, output: c.outputPrice };
        usd += costOf(price, { input: agentSys + history, output: 260 });
      }
    }
    usd += costOf(priceOf(input.models.judge), { input: judgeSys + turns * 160, output: 1500 });
  }
  usd *= input.repeats;
  if (input.fresh) usd += costOf(priceOf(input.models.judge), { input: judgeSys + 600, output: 800 + input.fresh * 220 });
  return usd;
}
