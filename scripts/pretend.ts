/* Runs the whole site on this computer with a stand-in for Claude, so everything can be tried for free. */
import { spawn } from "node:child_process";
import { standIn } from "../tests/stand-in";

const model = await standIn(1100);
const port = process.env.PORT ?? "8790";
console.log(`Open http://localhost:${port}  (owner passcode: pretend-owner-only)\nPretend agent API: ${model.url}/custom/chat, reply at data.reply`);
const server = spawn("npx", [
  "wrangler", "dev", "--port", port, "--persist-to", ".wrangler/pretend", "--show-interactive-dev-session=false",
  "--var", "OWNER_PASSCODE:pretend-owner-only", "--var", "APP_SECRET:pretend-secret-pretend-secret-pretend",
  "--var", "ANTHROPIC_API_KEY:pretend", "--var", `ANTHROPIC_BASE_URL:${model.url}`,
], { stdio: "inherit" });
server.on("exit", () => process.exit());
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => server.kill(s));
