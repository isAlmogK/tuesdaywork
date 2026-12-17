import type { z } from "zod";

export interface AiJsonRequest<T> { system: string; prompt: string; schema: z.ZodType<T>; maxTokens?: number }
export interface AiClient {
  /** One structured-output call. Throws on any failure; callers fall back to rules. */
  json<T>(req: AiJsonRequest<T>): Promise<T>;
  /** A cheap call that fails when the key is wrong. */
  check(): Promise<void>;
}
export interface AiProvider { client(apiKey: string): AiClient }
/** Injected by the app (RunDeps.ai). Without a secret, AI is off. */
export interface AiRuntime { secret: string | undefined; provider: AiProvider }
