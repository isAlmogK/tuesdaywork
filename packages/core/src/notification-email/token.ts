import { createHmac, timingSafeEqual } from "node:crypto";
import { type EmailKind, isEmailKind } from "./kinds.ts";

/** Who an unsubscribe link is for and which kinds it turns off. Signed, so the link needs no table and no session. */
export interface UnsubscribeClaims { accountId: string; userId: string; kinds: EmailKind[] }

// A key of its own, derived from BETTER_AUTH_SECRET, so the raw secret isn't used directly.
const key = (secret: string) => createHmac("sha256", secret).update("tuesday-unsubscribe-v1").digest();
const mac = (secret: string, body: string) => createHmac("sha256", key(secret)).update(body).digest("base64url");

export function signUnsubscribe(secret: string, claims: UnsubscribeClaims): string {
  if (!secret) throw new Error("Unsubscribe links need BETTER_AUTH_SECRET");
  const body = Buffer.from(JSON.stringify({ v: 1, a: claims.accountId, u: claims.userId, k: claims.kinds })).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}

/** The claims of a link this server signed, else null. Links don't expire; rotating BETTER_AUTH_SECRET voids them. */
export function verifyUnsubscribe(secret: string, token: string): UnsubscribeClaims | null {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts as [string, string];
  const want = Buffer.from(mac(secret, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { v?: unknown; a?: unknown; u?: unknown; k?: unknown };
    if (c.v !== 1 || typeof c.a !== "string" || typeof c.u !== "string" || !Array.isArray(c.k)) return null;
    const kinds = c.k.filter((k): k is EmailKind => typeof k === "string" && isEmailKind(k));
    if (kinds.length === 0 || kinds.length !== c.k.length) return null;
    return { accountId: c.a, userId: c.u, kinds: [...new Set(kinds)] };
  } catch {
    return null;
  }
}
