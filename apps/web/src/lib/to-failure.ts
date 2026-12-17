import type { ErrorCode } from "@tuesday/core";
import type { Failure } from "./result";

const CODES: readonly string[] = ["not_found", "forbidden", "invalid", "conflict", "ai_key_missing", "ai_failed", "unavailable", "rate_limited", "plan_required"];

// Duck-typed so this file never imports core's runtime.
export function toFailure(err: unknown): Failure {
  const code = err instanceof Error ? (err as { code?: unknown }).code : undefined;
  if (typeof code === "string" && CODES.includes(code)) {
    const details = (err as { details?: unknown }).details;
    return { ok: false, code: code as ErrorCode, message: (err as Error).message, ...(details !== undefined ? { details } : {}) };
  }
  console.error("[tuesday] unexpected error", err);
  return { ok: false, code: "unknown", message: "Something went wrong. Try again." };
}
