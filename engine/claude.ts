import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { costOf, priceOf, type Usage } from "./pricing";

/** A failure the owner can act on, already worded for them. */
export class ModelError extends Error {
  constructor(message: string, readonly fatal = false, readonly costUsd = 0) {
    super(message);
  }
}

export interface Asked<T> {
  value: T;
  costUsd: number;
}

export interface Panel {
  /** Asks a Claude model for an answer in a fixed shape. */
  ask<T extends z.ZodType>(req: {
    who: "tester" | "judge" | "writer";
    model: string;
    /** The part that repeats between calls. Cached. */
    system: string;
    message: string;
    shape: T;
    effort: "low" | "medium" | "high";
    maxTokens: number;
  }): Promise<Asked<z.infer<T>>>;
}

export const claudeClient = (apiKey: string, baseURL?: string) =>
  new Anthropic({ apiKey, baseURL: baseURL || undefined, timeout: 240_000, maxRetries: 2 });

/** Opus and Sonnet can hand a declined request to another model inside the same call. */
const canFallBack = (model: string) => !model.includes("haiku");

export const fallbackOptions = (model: string) =>
  canFallBack(model) ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const } : {};

export const usageOf = (u: {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}): Usage => ({
  input: u.input_tokens,
  output: u.output_tokens,
  cacheRead: u.cache_read_input_tokens ?? 0,
  cacheWrite: u.cache_creation_input_tokens ?? 0,
});

export function claudePanel(client: Anthropic): Panel {
  return {
    async ask({ model, system, message, shape, effort, maxTokens }) {
      let costUsd = 0;
      try {
        const res = await client.beta.messages.create({
          model,
          max_tokens: maxTokens,
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: message }],
          output_config: { effort, format: betaZodOutputFormat(shape) },
          ...fallbackOptions(model),
        });
        costUsd = costOf(priceOf(res.model), usageOf(res.usage));
        if (res.stop_reason === "refusal") throw new ModelError("The model declined this request.", false, costUsd);
        if (res.stop_reason !== "end_turn") {
          throw new ModelError(`The model stopped early (${res.stop_reason}).`, false, costUsd);
        }
        const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
        return { value: shape.parse(JSON.parse(text)) as never, costUsd };
      } catch (e) {
        throw e instanceof ModelError ? e : explain(e, costUsd);
      }
    },
  };
}

export function explain(e: unknown, costUsd = 0): ModelError {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return new ModelError("Claude rejected this key. Check that all of it was copied, and that it has not been switched off.", true, costUsd);
  if (e instanceof Anthropic.NotFoundError)
    return new ModelError("Claude does not know that model. Pick another one in Settings.", true, costUsd);
  if (e instanceof Anthropic.RateLimitError)
    return new ModelError("Claude is rate limiting this key. Wait a minute and try again.", false, costUsd);
  if (e instanceof Anthropic.BadRequestError)
    return new ModelError(
      /credit|billing/i.test(e.message) ? "The Claude account is out of credit." : `Claude refused the request: ${e.message.slice(0, 200)}`,
      true,
      costUsd,
    );
  if (e instanceof Anthropic.APIConnectionError) return new ModelError("Could not reach Claude.", false, costUsd);
  if (e instanceof Anthropic.APIError) return new ModelError(`Claude had a problem (${e.status}).`, false, costUsd);
  return new ModelError("The model's answer could not be read.", false, costUsd);
}
