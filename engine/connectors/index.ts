import type { Connection, ToolCall, Turn } from "../../shared/types";
import { claudeAgent } from "./claude";
import { httpAgent } from "./http";
import { openaiAgent } from "./openai";

export interface AgentReply {
  text: string;
  latencyMs: number;
  costUsd: number;
  tools: ToolCall[];
  externalId: string;
}

/** Anything that can answer a message. Add a new kind of agent by writing one of these. */
export interface AgentUnderTest {
  send(input: { message: string; history: Turn[]; session: string }): Promise<AgentReply>;
}

/** The agent could not be reached, or answered with something that is not a reply. */
export class AgentError extends Error {
  constructor(message: string, readonly retry = false) {
    super(message);
  }
}

export interface ConnectorKeys {
  /** The key saved with this agent. */
  agentKey: string;
  /** The suite's own Claude key. */
  claudeKey: string;
  claudeBaseUrl?: string;
}

export function connect(connection: Connection, keys: ConnectorKeys): AgentUnderTest {
  switch (connection.kind) {
    case "claude":
      return claudeAgent(connection, keys.agentKey || keys.claudeKey, keys.claudeBaseUrl);
    case "openai":
      return openaiAgent(connection, keys.agentKey);
    case "http":
      return httpAgent(connection, keys.agentKey);
  }
}

/** The instructions we can see. An agent behind an API keeps its own to itself. */
export const promptOf = (c: Connection) => (c.kind === "http" ? "" : c.prompt);

export const chatHistory = (turns: Turn[]) =>
  turns
    .filter((t) => !t.error)
    .flatMap((t) => [
      { role: "user" as const, content: t.user },
      { role: "assistant" as const, content: t.agent },
    ]);
