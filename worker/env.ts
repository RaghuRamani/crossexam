import type { RunRoom } from "./run-room";

export interface Env {
  DB: D1Database;
  RUNS: DurableObjectNamespace<RunRoom>;
  OWNER_PASSCODE?: string;
  APP_SECRET?: string;
  ANTHROPIC_API_KEY?: string;
  /** Tests point this at a stand-in. Leave unset in production. */
  ANTHROPIC_BASE_URL?: string;
}

export interface Vars {
  owner: boolean;
}
export type App = { Bindings: Env; Variables: Vars };

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
