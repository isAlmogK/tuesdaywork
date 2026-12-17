import { timingSafeEqual } from "node:crypto";

export type CronAccess = "ok" | "unauthorized" | "unconfigured";

/**
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Without a secret the route runs only when NODE_ENV is exactly
 * development or test; anything else (production, unset, a typo) does nothing.
 */
export function cronAccess(authorization: string | null, env: { CRON_SECRET?: string; NODE_ENV?: string }): CronAccess {
  const secret = env.CRON_SECRET;
  if (!secret) return env.NODE_ENV === "development" || env.NODE_ENV === "test" ? "ok" : "unconfigured";
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(authorization ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected) ? "ok" : "unauthorized";
}
