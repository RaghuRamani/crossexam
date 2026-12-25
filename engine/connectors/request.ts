import { AgentError } from "./index";

const WAIT_MS = 90_000;
const PAUSES = [1500, 4000];

/** Posts JSON to someone else's API. Retries only when the request was clearly not handled. */
export async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(url, headers, body);
    } catch (e) {
      const pause = PAUSES[attempt];
      if (!(e instanceof AgentError) || !e.retry || pause === undefined) throw e;
      await new Promise((r) => setTimeout(r, pause));
    }
  }
}

async function once(url: string, headers: Record<string, string>, body: unknown) {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", ...headers },
      body: JSON.stringify(body),
      // Following a redirect could hand the saved key to another site.
      redirect: "manual",
      signal: AbortSignal.timeout(WAIT_MS),
    });
  } catch (e) {
    const late = e instanceof Error && e.name === "TimeoutError";
    throw new AgentError(late ? "The agent did not answer within 90 seconds." : "Could not reach the agent. Check its address.");
  }
  const text = await res.text();
  if (res.status >= 300 && res.status < 400) throw new AgentError("The agent's address redirects somewhere else. Use the final address.");
  if (res.status === 401 || res.status === 403) throw new AgentError("The agent rejected the key.");
  if (!res.ok) {
    throw new AgentError(
      `The agent's server answered with error ${res.status}.`,
      res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AgentError("The agent did not answer with JSON.");
  }
}

/** Reads "data.items[0].text" out of a parsed response. */
export function dig(value: unknown, path: string): unknown {
  const keys = path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
  return keys.reduce<unknown>(
    (v, k) => (v !== null && typeof v === "object" && Object.hasOwn(v, k) ? (v as Record<string, unknown>)[k] : undefined),
    value,
  );
}
