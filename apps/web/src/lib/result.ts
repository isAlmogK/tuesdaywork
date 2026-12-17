import type { ErrorCode } from "@tuesday/core";

export type Failure = { ok: false; code: ErrorCode | "unauthorized" | "unknown" | "timeout"; message: string; details?: unknown };
export type Result<T> = { ok: true; data: T } | Failure;
