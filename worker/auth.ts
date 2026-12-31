import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sameSecret, sign, verify } from "./crypto";
import type { App, Env } from "./env";

/* One owner, one passcode. Everyone else is a visitor who can look and never spend. */

const COOKIE = "crossexam_session";
const DAYS = 30;
const TRIES = 5;
const TRIES_FROM_ANYONE = 40;
const WAIT_MS = 15 * 60_000;

/** Weak or missing secrets switch sign-in off rather than leaving it guessable. */
export const signInReady = (env: Env) => (env.OWNER_PASSCODE?.length ?? 0) >= 12 && (env.APP_SECRET?.length ?? 0) >= 32;

export const session: MiddlewareHandler<App> = async (c, next) => {
  c.set("owner", signInReady(c.env) && (await validCookie(c)));
  await next();
};

/** Changes need the owner and must come from this site. */
export const guardChanges: MiddlewareHandler<App> = async (c, next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD") return next();
  if (!sameSite(c)) return c.json({ error: "This request came from another site." }, 403);
  if (!c.get("owner") && c.req.path !== "/api/session") return c.json({ error: "Sign in to make changes." }, 401);
  return next();
};

export function sameSite(c: Context<App>) {
  const origin = c.req.header("origin");
  return !!origin && URL.canParse(origin) && new URL(origin).host === new URL(c.req.url).host;
}

async function validCookie(c: Context<App>) {
  const [expires, signature] = (getCookie(c, COOKIE) ?? "").split(".");
  if (!expires || !signature || Number(expires) < Date.now()) return false;
  // Tied to the passcode, so changing it signs every device out.
  return verify(c.env.APP_SECRET!, "session", `${expires}:${c.env.OWNER_PASSCODE}`, signature);
}

export async function signIn(c: Context<App>, passcode: string) {
  const { env } = c;
  if (!signInReady(env)) return { error: "Sign-in is not set up on this site yet.", status: 503 as const };
  const address = c.req.header("cf-connecting-ip") ?? "local";
  const who = [(await sign(env.APP_SECRET!, "address", address)).slice(0, 22), "anyone"] as const;
  const now = Date.now();
  const { results } = await env.DB.prepare("SELECT who, tries FROM sign_in_attempts WHERE who IN (?, ?) AND until > ?")
    .bind(...who, now)
    .all<{ who: string; tries: number }>();
  const tries = (w: string) => results.find((r) => r.who === w)?.tries ?? 0;
  if (tries(who[0]) >= TRIES || tries("anyone") >= TRIES_FROM_ANYONE) {
    return { error: "Too many tries. Wait 15 minutes.", status: 429 as const };
  }
  const right = (await sameSecret(env.APP_SECRET!, passcode, env.OWNER_PASSCODE!)) || (!!env.START_CODE && (await sameSecret(env.APP_SECRET!, passcode, env.START_CODE)));
  if (!right) {
    const count = env.DB.prepare(
      `INSERT INTO sign_in_attempts (who, tries, until) VALUES (?1, 1, ?2)
       ON CONFLICT(who) DO UPDATE SET tries = CASE WHEN until > ?3 THEN tries + 1 ELSE 1 END, until = ?2`,
    );
    await env.DB.batch(who.map((w) => count.bind(w, now + WAIT_MS, now)));
    return { error: "That passcode is not right.", status: 401 as const };
  }
  const expires = String(now + DAYS * 86_400_000);
  const signature = await sign(env.APP_SECRET!, "session", `${expires}:${env.OWNER_PASSCODE}`);
  setCookie(c, COOKIE, `${expires}.${signature}`, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Strict",
    path: "/",
    maxAge: DAYS * 86_400,
  });
  await env.DB.prepare("DELETE FROM sign_in_attempts WHERE who = ? OR until < ?").bind(who[0], now).run();
  return { ok: true as const };
}

export const signOut = (c: Context<App>) => deleteCookie(c, COOKIE, { path: "/" });
