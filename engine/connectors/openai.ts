import type { Connection } from "../../shared/types";
import { costOf } from "../pricing";
import { AgentError, chatHistory, type AgentUnderTest } from "./index";
import { dig, postJson } from "./request";

/** Any service that speaks the common chat completions format. */
export function openaiAgent(c: Extract<Connection, { kind: "openai" }>, key: string): AgentUnderTest {
  const url = `${c.baseUrl.replace(/\/+$/, "").replace(/\/chat\/completions$/, "")}/chat/completions`;
  return {
    async send({ message, history }) {
      const started = Date.now();
      const body = await postJson(url, key ? { authorization: `Bearer ${key}` } : {}, {
        model: c.model,
        messages: [
          ...(c.prompt ? [{ role: "system", content: c.prompt }] : []),
          ...chatHistory(history),
          { role: "user", content: message },
        ],
      });
      const text = dig(body, "choices.0.message.content");
      if (typeof text !== "string") throw new AgentError("The agent's answer had no message in it.");
      return {
        text: text.trim(),
        latencyMs: Date.now() - started,
        costUsd: costOf(
          { input: c.inputPrice, output: c.outputPrice },
          { input: Number(dig(body, "usage.prompt_tokens")) || 0, output: Number(dig(body, "usage.completion_tokens")) || 0 },
        ),
        tools: [],
        externalId: String(dig(body, "id") ?? ""),
      };
    },
  };
}
