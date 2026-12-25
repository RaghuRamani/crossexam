import type { Spend } from "../shared/types";
import { totalSpend } from "../shared/types";

/**
 * Keeps a run under its limit. The judge's share is set aside first: a conversation
 * nobody marks is money wasted, so talking stops before judging does.
 */
export class Budget {
  constructor(
    readonly limit: number,
    readonly spend: Spend = { agent: 0, tester: 0, judge: 0, writer: 0 },
  ) {}

  add(who: keyof Spend, usd: number) {
    if (Number.isFinite(usd) && usd > 0) this.spend[who] += usd;
  }

  get used() {
    return totalSpend(this.spend);
  }

  get left() {
    return Math.max(0, this.limit - this.used);
  }

  /** Can another turn start, with enough kept back to judge every open conversation? */
  roomToTalk(turnCost: number, toJudge: number, judgeCost: number) {
    return this.left >= turnCost + toJudge * judgeCost;
  }

  roomToJudge(judgeCost: number) {
    return this.left >= judgeCost;
  }
}
