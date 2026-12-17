import { createHmac, timingSafeEqual } from "node:crypto";

const hmac = (secret: string, text: string) => createHmac("sha256", secret).update(text).digest("base64url");
const startText = (token: string, ms: string) => `form-start:${token}:${ms}`;
const SIGNED = /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/;

/** The public page's hidden load time: "<ms>.<HMAC of the form token and ms>". */
export function signFormStart(secret: string, token: string, at: Date): string {
  const ms = String(at.getTime());
  return `${ms}.${hmac(secret, startText(token, ms))}`;
}

/** Milliseconds since the signed load time, or null when the value is malformed, tampered with or for another form. */
export function formStartAge(secret: string, token: string, value: string, now: Date): number | null {
  const m = SIGNED.exec(value);
  if (!m) return null;
  const expected = Buffer.from(hmac(secret, startText(token, m[1]!)));
  const given = Buffer.from(m[2]!);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return now.getTime() - Number(m[1]);
}

/** The rate limit keys on this, never on the IP itself. */
export const hashIp = (secret: string, ip: string | null): string => hmac(secret, `form-ip:${ip ?? "unknown"}`);
/** A trusted submission's limit keys on this, so no user id is stored in the clear. */
export const hashFormUser = (secret: string, userId: string): string => hmac(secret, `form-user:${userId}`);

export interface TurnstileVerifier { verify(token: string, ip: string | null): Promise<boolean> }

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Checks a Turnstile token with Cloudflare. False for a bad token; throws when Cloudflare can't be asked. */
export function turnstileVerifier(secret: string, fetchFn: typeof fetch = fetch): TurnstileVerifier {
  return {
    async verify(token, ip) {
      if (!token) return false;
      const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
      const res = await fetchFn(TURNSTILE_VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`Turnstile answered ${res.status}`);
      const data = (await res.json()) as { success?: unknown };
      return data.success === true;
    },
  };
}
