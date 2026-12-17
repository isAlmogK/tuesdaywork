import { accountSettings } from "../db/schema/my-work.ts";
import type { ActionContext } from "../runtime/types.ts";
import type { AiClient } from "./client.ts";
import { decryptSecret } from "./crypto.ts";

/** The account's AI client, or null when AI is off (no secret, no key, or the key can't be read). */
export async function aiClientFor(ctx: Pick<ActionContext, "ai" | "tx" | "own">): Promise<AiClient | null> {
  const ai = ctx.ai;
  if (!ai?.secret) return null;
  const [row] = await ctx.tx.select({ key: accountSettings.anthropicKey }).from(accountSettings).where(ctx.own(accountSettings));
  if (!row?.key) return null;
  try {
    return ai.provider.client(decryptSecret(row.key, ai.secret));
  } catch {
    console.warn("[tuesday] the stored AI key can't be decrypted with TUESDAY_SECRET_KEY");
    return null;
  }
}

/** Runs an AI call; any failure is logged (never the key) and returns null so callers use rules. */
export async function tryAi<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    console.warn("[tuesday] AI call failed:", err instanceof Error ? err.message : String(err));
    return null;
  }
}
