import { eq } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "../ai/crypto.ts";
import type { Tx } from "../db/client.ts";
import { googleCalendarConnections } from "../db/schema/calendar.ts";
import type { GoogleRuntime, GoogleTokens } from "./types.ts";
import { GoogleRefused } from "./types.ts";

export type ConnectionRow = typeof googleCalendarConnections.$inferSelect;

/** The caller's row (row-level security limits it to app.user_id). */
export async function loadConnection(tx: Tx, userId: string): Promise<ConnectionRow | null> {
  const [row] = await tx.select().from(googleCalendarConnections).where(eq(googleCalendarConnections.userId, userId));
  return row ?? null;
}

/**
 * Stores a new grant. The scopes are exactly what Google returned: the consent URL sets include_granted_scopes, so
 * Google already lists earlier grants that still hold, and a revoked one must not linger.
 */
export async function saveTokens(tx: Tx, g: GoogleRuntime, userId: string, t: GoogleTokens): Promise<void> {
  const values = {
    userId, googleEmail: t.email, accessTokenEnc: encryptSecret(t.accessToken, g.secret),
    refreshTokenEnc: t.refreshToken ? encryptSecret(t.refreshToken, g.secret) : null, expiresAt: t.expiresAt,
    scopes: [...new Set(t.scopes)], updatedAt: new Date(),
  };
  await tx.insert(googleCalendarConnections).values(values).onConflictDoUpdate({
    target: googleCalendarConnections.userId,
    // Google returns no refresh token when consent was already granted: keep the old one then.
    set: { ...values, refreshTokenEnc: values.refreshTokenEnc ?? undefined },
  });
}

/** A usable access token for userId, refreshed when it expires within a minute. Throws GoogleRefused. */
export async function freshToken(tx: Tx, g: GoogleRuntime, userId: string): Promise<string> {
  const row = await loadConnection(tx, userId);
  if (!row) throw new GoogleRefused("Google Calendar is not connected");
  if (row.expiresAt.getTime() - Date.now() > 60_000) return decryptSecret(row.accessTokenEnc, g.secret);
  if (!row.refreshTokenEnc) throw new GoogleRefused();
  const next = await g.api.refresh(decryptSecret(row.refreshTokenEnc, g.secret));
  await tx.update(googleCalendarConnections)
    .set({ accessTokenEnc: encryptSecret(next.accessToken, g.secret), expiresAt: next.expiresAt, updatedAt: new Date() })
    .where(eq(googleCalendarConnections.userId, userId));
  return next.accessToken;
}
