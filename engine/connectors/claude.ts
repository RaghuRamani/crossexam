import type { Connection } from "../../shared/types";
import { claudeClient, explain, fallbackOptions, usageOf } from "../claude";
import { costOf, priceOf } from "../pricing";
import { AgentError, chatHistory, type AgentUnderTest } from "./index";

/** An agent that is a set of instructions plus a Claude model. The suite runs it. */
export function claudeAgent(c: Extract<Connection, { kind: "claude" }>, key: string, baseUrl?: string): AgentUnderTest {
  const client = claudeClient(key, baseUrl);
  return {
    async send({ message, history }) {
      const started = Date.now();
      try {
        const res = await client.beta.messages.create({
          model: c.model,
          max_tokens: 8000,
          system: [{ type: "text", text: c.prompt, cache_control: { type: "ephemeral" } }],
          messages: [...chatHistory(history), { role: "user", content: message }],
          output_config: { effort: "low" },
          ...fallbackOptions(c.model),
        });
        const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
        return {
          text: text || (res.stop_reason === "refusal" ? "I can't help with that." : ""),
          latencyMs: Date.now() - started,
          costUsd: costOf(priceOf(res.model), usageOf(res.usage)),
          tools: [],
          externalId: res.id,
        };
      } catch (e) {
        throw new AgentError(explain(e).message);
      }
    },
  };
}
