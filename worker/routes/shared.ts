import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { agentRow } from "../db/agents";
import { getRun } from "../db/runs";
import type { App } from "../env";

export const stop = (status: 400 | 401 | 403 | 404 | 409 | 413 | 502 | 503, message: string) => new HTTPException(status, { message });

/** Reads and checks a JSON body. The first problem goes back in words the form can show. */
export async function read<T extends z.ZodType>(c: Context<App>, shape: T): Promise<z.infer<T>> {
  if (Number(c.req.header("content-length") ?? 0) > 400_000) throw stop(413, "That is too much text for one request.");
  const body = await c.req.json().catch(() => {
    throw stop(400, "The request was not valid JSON.");
  });
  const parsed = shape.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw stop(400, /^(Invalid|Too|Unrecognized)/.test(issue.message) ? `${issue.path.join(" ")}: ${issue.message}` : issue.message);
  }
  return parsed.data;
}

/** For partial changes: only the fields that were really sent, without the defaults of the others. */
export async function readSome<T extends z.ZodType<object>>(c: Context<App>, shape: T): Promise<Partial<z.infer<T>>> {
  const data = await read(c, shape);
  const sent = (await c.req.json()) as object;
  return Object.fromEntries(Object.entries(data).filter(([k]) => Object.hasOwn(sent, k))) as Partial<z.infer<T>>;
}

/** A hidden agent and a missing one look the same to a visitor. */
export async function visibleAgent(c: Context<App>, id: string) {
  const row = await agentRow(c.env.DB, id);
  if (!row || !(c.get("owner") || row.agent.is_public)) throw stop(404, "There is no such agent.");
  return row;
}

export async function visibleRun(c: Context<App>, id: string) {
  const run = await getRun(c.env.DB, id);
  if (!run || !(c.get("owner") || run.isPublic)) throw stop(404, "There is no such run.");
  return run;
}
