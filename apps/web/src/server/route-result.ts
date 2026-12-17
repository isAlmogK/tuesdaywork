import { NextResponse } from "next/server";
import type { Failure, Result } from "@/lib/result";

const STATUS: Record<Failure["code"], number> = {
  unauthorized: 401, forbidden: 403, not_found: 404, invalid: 400, conflict: 409, ai_key_missing: 400, ai_failed: 502, unavailable: 502, rate_limited: 429, plan_required: 402, unknown: 500, timeout: 504,
};

export const failureStatus = (code: Failure["code"]) => STATUS[code];
export const failureResponse = (failure: Failure) => NextResponse.json(failure, { status: STATUS[failure.code] });
export const okResponse = <T>(data: T, status = 200) => NextResponse.json({ ok: true, data } satisfies Result<T>, { status });

/** For routes a browser navigates to (downloads): the message as plain text. */
export const textFailure = (failure: Failure) =>
  new Response(failure.message, { status: STATUS[failure.code], headers: { "content-type": "text/plain; charset=utf-8" } });
