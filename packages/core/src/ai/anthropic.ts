import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { TuesdayError } from "../runtime/errors.ts";
import type { AiProvider } from "./client.ts";

export const AI_MODEL = "claude-haiku-5-5";

export const anthropicProvider: AiProvider = {
  client(apiKey) {
    // Every call is small and user-facing: 10 seconds, no retries, then rules take over.
    const sdk = new Anthropic({ apiKey, timeout: 10_000, maxRetries: 0 });
    return {
      async json(req) {
        const res = await sdk.messages.parse({
          model: AI_MODEL,
          max_tokens: req.maxTokens ?? 4000,
          system: req.system,
          messages: [{ role: "user", content: req.prompt }],
          output_config: { effort: "low", format: zodOutputFormat(req.schema) },
        });
        if (res.stop_reason === "refusal" || res.parsed_output == null) throw new TuesdayError("ai_failed", "The AI did not return an answer");
        return res.parsed_output;
      },
      async check() {
        await sdk.models.retrieve(AI_MODEL);
      },
    };
  },
};
