import { open, seal } from "./crypto";
import type { Env } from "./env";

/*
 * The key that pays for the test customers and the judge. The owner adds it in the app, and it is kept
 * encrypted in the settings. One set as a secret on Cloudflare is used when there is none in the app.
 */

const NAME = "claude-key";

export async function savedKey(env: Env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(NAME).first<{ value: string }>();
  // One that no longer opens, because APP_SECRET was replaced, has to be typed in again.
  return row ? open(env.APP_SECRET ?? "", NAME, row.value).catch(() => "") : "";
}

export const claudeKey = async (env: Env) => (await savedKey(env)) || (env.ANTHROPIC_API_KEY ?? "");

export const saveKey = async (env: Env, key: string) =>
  env.DB.prepare("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2").bind(NAME, await seal(env.APP_SECRET!, NAME, key)).run();

export const forgetKey = (env: Env) => env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(NAME).run();
