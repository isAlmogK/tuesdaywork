import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** The PKCE verifier waits for the callback in this cookie, sent only to /api/calendar. */
export const PKCE_COOKIE = "tuesday_gcal_pkce";
/** How long the trip to Google's consent screen may take: the state and the cookie both expire after it. */
export const STATE_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_RETURN = "/settings/calendar";

export interface CalendarState { userId: string; write: boolean; returnTo: string }

const PROBE = "http://tuesday.invalid";

/**
 * A path on this site, else Settings → Calendar. "//host" and "/\host" are other sites to a browser, and URL
 * parsers drop tabs and newlines ("/\t/host" is "//host"), so control characters and backslashes are refused
 * outright and what is left must resolve to this origin.
 */
export function safeReturn(raw: string | null | undefined): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || /[\x00-\x1f\x7f\\]/.test(raw)) return DEFAULT_RETURN;
  let url: URL;
  try {
    url = new URL(raw, PROBE);
  } catch {
    return DEFAULT_RETURN;
  }
  if (url.origin !== PROBE) return DEFAULT_RETURN;
  return url.pathname + url.search + url.hash;
}

/** The absolute URL to send the person to: `raw` made safe, on the origin of `base` (the request's URL). */
export function returnUrl(raw: string | null | undefined, base: string): URL {
  const origin = new URL(base).origin;
  const url = new URL(safeReturn(raw), origin);
  return url.origin === origin ? url : new URL(DEFAULT_RETURN, origin);
}

/** A random verifier (43 base64url characters) and its S256 challenge. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

const mac = (secret: string, body: string) => createHmac("sha256", `tuesday-gcal-state:${secret}`).update(body).digest("base64url");

/** The OAuth state: who started the connect, whether it asked to write, and where to go after. Signed, so no table. */
export function signState(state: CalendarState, secret: string, now = Date.now()): string {
  if (!secret) throw new Error("Google Calendar state needs BETTER_AUTH_SECRET");
  const payload = { u: state.userId, w: state.write, r: safeReturn(state.returnTo), t: now };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}

/** The state this server signed less than 10 minutes ago, else null. */
export function readState(token: string, secret: string, now = Date.now()): CalendarState | null {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, sig] = parts;
  const want = Buffer.from(mac(secret, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let payload: { u?: unknown; w?: unknown; r?: unknown; t?: unknown };
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as typeof payload;
  } catch {
    return null;
  }
  if (typeof payload.u !== "string" || !payload.u || typeof payload.t !== "number") return null;
  if (now - payload.t > STATE_TTL_MS || payload.t - now > 60_000) return null;
  return { userId: payload.u, write: payload.w === true, returnTo: safeReturn(typeof payload.r === "string" ? payload.r : null) };
}
