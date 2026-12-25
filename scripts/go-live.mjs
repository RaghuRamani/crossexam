/*
 * Puts the site on your own Cloudflare account. Safe to run again: finished steps are skipped.
 * You log in and type your passcode and key at Cloudflare's own prompts. Nothing is saved here.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const CONFIG = "wrangler.jsonc";
const NOT_YET = "local-until-published";
const UUID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/;

const say = (text) => console.log(`\n${text}`);
const quiet = { ...process.env, NO_COLOR: "1", WRANGLER_HIDE_BANNER: "true" };
const read = (...args) => execFileSync("npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"], env: quiet });
/** Wrangler can print notices before the list. The list starts on a line of its own. */
const readList = (...args) => {
  const text = read(...args);
  return JSON.parse(text.slice(text.search(/^\[/m)));
};
function run(command, ...args) {
  if (spawnSync(command, args, { stdio: "inherit" }).status !== 0) {
    say("Stopped here. Fix the problem above, then run this again. It carries on where it left off.");
    process.exit(1);
  }
}

say("1. Your Cloudflare account");
if (spawnSync("npx", ["wrangler", "whoami", "--json"], { stdio: "ignore" }).status !== 0) run("npx", "wrangler", "login");
else console.log("Already logged in.");

say("2. The database");
const config = readFileSync(CONFIG, "utf8");
if (config.includes(NOT_YET)) {
  const known = readList("d1", "list", "--json").find((d) => d.name === "crossexam")?.uuid;
  const id = known ?? read("d1", "create", "crossexam").match(UUID)?.[0];
  if (!id) throw new Error("Cloudflare did not give the new database an id. Run `npx wrangler d1 list` to see what happened.");
  writeFileSync(CONFIG, config.replace(NOT_YET, id));
  console.log(known ? "Found the database from last time." : "Created.");
} else console.log("Already set up.");

say("3. Test, build and publish");
run("npm", "run", "deploy");

say("4. Secrets");
const have = new Set(readList("secret", "list", "--format", "json").map((s) => s.name));
if (!have.has("APP_SECRET")) {
  // Made here and passed straight on. If it is ever replaced, saved agent keys have to be typed in again.
  const put = spawnSync("npx", ["wrangler", "secret", "put", "APP_SECRET"], { input: randomBytes(32).toString("base64"), stdio: ["pipe", "ignore", "inherit"] });
  if (put.status !== 0) process.exit(1);
  console.log("Signing key made and stored.");
}
if (!have.has("OWNER_PASSCODE")) {
  console.log("Choose the passcode you will sign in with. Use at least 12 characters, or sign-in stays off.");
  run("npx", "wrangler", "secret", "put", "OWNER_PASSCODE");
}
if (!have.has("ANTHROPIC_API_KEY") && process.stdin.isTTY) {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await ask.question("Add your Claude key now? Visitors can look around without it, but you cannot start runs. (y/n) ");
  ask.close();
  if (/^y/i.test(answer)) run("npx", "wrangler", "secret", "put", "ANTHROPIC_API_KEY");
  else console.log("Later: npx wrangler secret put ANTHROPIC_API_KEY");
}

say("Your site is live at the workers.dev address shown in step 3.");
