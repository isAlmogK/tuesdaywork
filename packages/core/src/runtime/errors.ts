export type ErrorCode = "not_found" | "forbidden" | "invalid" | "conflict" | "ai_key_missing" | "ai_failed" | "unavailable"
  | "rate_limited" | "plan_required";

export class TuesdayError extends Error {
  constructor(public code: ErrorCode, message: string, public details?: unknown) {
    super(message);
    this.name = "TuesdayError";
  }
}

export const notFound = (what: string) => new TuesdayError("not_found", `${what} not found`);
export const invalid = (message: string, details?: unknown) => new TuesdayError("invalid", message, details);
export const conflict = (message: string) => new TuesdayError("conflict", message);
/** An outside service (the place search) failed or isn't set up. */
export const unavailable = (message: string) => new TuesdayError("unavailable", message);
/** A cap was reached (a mailbox's daily sends). Try again later. */
export const rateLimited = (message: string) => new TuesdayError("rate_limited", message);
/**
 * Tuesday Cloud: the team's trial or plan has ended, or (details.reason "limit") its plan has no room for one more
 * (src/plans). The message says what to do and where.
 */
export const planRequired = (message: string, details?: { reason: "limit" }) => new TuesdayError("plan_required", message, details);
