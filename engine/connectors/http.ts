import type { Connection, ToolCall, Turn } from "../../shared/types";
import { AgentError, chatHistory, type AgentUnderTest } from "./index";
import { dig, postJson } from "./request";

/** Any agent behind its own API. The owner describes the request and where the reply sits. */
export function httpAgent(c: Extract<Connection, { kind: "http" }>, key: string): AgentUnderTest {
  return {
    async send({ message, history, session }) {
      const started = Date.now();
      const body = await postJson(c.url, key && c.keyHeader ? { [c.keyHeader]: key } : {}, fill(c.body, { message, session, history }));
      const text = dig(body, c.replyPath);
      if (typeof text !== "string") throw new AgentError(`There was no text at "${c.replyPath}" in the agent's answer.`);
      return {
        text: text.trim(),
        latencyMs: Date.now() - started,
        costUsd: c.pricePerMessage,
        tools: c.toolsPath ? toolsFrom(dig(body, c.toolsPath)) : [],
        externalId: c.idPath ? String(dig(body, c.idPath) ?? "") : "",
      };
    },
  };
}

/** Fills placeholders after parsing, so a message with quotes in it cannot break the JSON. */
export function fill(template: string, values: { message: string; session: string; history: Turn[] }): unknown {
  let shape: unknown;
  try {
    shape = JSON.parse(template);
  } catch {
    throw new AgentError("The request body is not valid JSON.");
  }
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (v.trim() === "{{history}}") return chatHistory(values.history);
      return v.replace(/\{\{(message|session)\}\}/g, (_, k: "message" | "session") => values[k]);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(shape);
}

function toolsFrom(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 8).map((t) => ({
    name: String(dig(t, "name") ?? dig(t, "tool") ?? "tool"),
    input: clip(dig(t, "input") ?? dig(t, "arguments")),
    output: clip(dig(t, "output") ?? dig(t, "result")),
  }));
}

/** A single tool can return a whole catalogue. Keep enough to check facts against. */
function clip(value: unknown) {
  const text = JSON.stringify(value) ?? "";
  return text.length > 6000 ? `${text.slice(0, 6000)} (cut)` : value;
}
