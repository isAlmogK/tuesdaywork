import { type ErrorCode, TuesdayError } from "@tuesday/core/errors";

/** HTTP status for each action error code. */
export const STATUS: Record<ErrorCode, number> = {
  not_found: 404,
  forbidden: 403,
  invalid: 422,
  conflict: 409,
  ai_key_missing: 400,
  ai_failed: 502,
  unavailable: 502,
  rate_limited: 429,
  /** Tuesday Cloud: the team's trial or plan has ended. */
  plan_required: 402,
};

export const json = (body: unknown, status = 200, headers?: HeadersInit) => Response.json(body, { status, headers });

export function errorResponse(err: unknown): Response {
  if (err instanceof TuesdayError) {
    return json({ error: { code: err.code, message: err.message, details: err.details ?? null } }, STATUS[err.code]);
  }
  console.error("[tuesday] REST action failed", err);
  return json({ error: { code: "internal", message: "Internal error" } }, 500);
}

export const unauthorized = () =>
  json(
    { error: { code: "unauthorized", message: "Send Authorization: Bearer <token>, a personal tue_ token or an OAuth access token." } },
    401,
    { "WWW-Authenticate": 'Bearer realm="tuesday"' },
  );

export const methodNotAllowed = (allow: string) =>
  json({ error: { code: "method_not_allowed", message: `Use ${allow}` } }, 405, { Allow: allow });
