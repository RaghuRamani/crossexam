import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { settingsInput } from "../shared/schemas";
import type { Me } from "../shared/types";
import { guardChanges, session, signIn, signInReady, signOut } from "./auth";
import { readSettings, writeSettings } from "./db/agents";
import { spendReport } from "./db/spend";
import type { App } from "./env";
import { agents } from "./routes/agents";
import { runs } from "./routes/runs";
import { read, stop } from "./routes/shared";

export { RunRoom } from "./run-room";

const app = new Hono<App>().basePath("/api");

app.use(session, guardChanges, async (c, next) => {
  await next();
  if (c.res.status === 101) return;
  c.header("cache-control", "no-store");
  c.header("x-content-type-options", "nosniff");
});

app.get("/me", async (c) => {
  const owner = c.get("owner");
  return c.json({
    owner,
    signInReady: signInReady(c.env),
    modelReady: owner && !!c.env.ANTHROPIC_API_KEY,
    settings: owner ? await readSettings(c.env.DB) : null,
  } satisfies Me);
});

app.get("/spend", async (c) => c.json(await spendReport(c.env.DB, c.get("owner"), Number(c.req.query("since")) || 0)));

app.post("/session", async (c) => {
  const { passcode } = await read(c, z.object({ passcode: z.string().min(1, "Enter the passcode").max(200) }));
  const result = await signIn(c, passcode);
  return "ok" in result ? c.json(result) : c.json({ error: result.error }, result.status);
});

app.delete("/session", (c) => {
  signOut(c);
  return c.json({ ok: true });
});

app.put("/settings", async (c) => {
  if (!c.get("owner")) throw stop(401, "Sign in to make changes.");
  await writeSettings(c.env.DB, await read(c, settingsInput));
  return c.json({ ok: true });
});

app.route("/agents", agents);
app.route("/runs", runs);

app.notFound((c) => c.json({ error: "There is nothing at this address." }, 404));

app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status);
  console.error(c.req.method, c.req.path, e);
  return c.json({ error: "Something went wrong on the server." }, 500);
});

export default app;
