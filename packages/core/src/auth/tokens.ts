import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { member } from "../db/schema/auth.ts";
import { apiTokens } from "../db/schema/tokens.ts";
import { type BearerIdentity, memberIdentity } from "./identity.ts";

export const API_TOKEN_PREFIX = "tue_";
/** How much of a token lists show, so people can tell their tokens apart. */
const DISPLAY_PREFIX_LENGTH = 12;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function generateToken() {
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, prefix: token.slice(0, DISPLAY_PREFIX_LENGTH), tokenHash: hashToken(token) };
}

/**
 * Resolves a personal token to its user, account and current role, and records when it was last used.
 * Runs on the owner connection: it is a hash lookup that happens before any account is known.
 */
export async function verifyApiToken(db: Db, token: string): Promise<BearerIdentity | null> {
  if (!token.startsWith(API_TOKEN_PREFIX)) return null;
  const [row] = await db.select().from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), isNull(apiTokens.revokedAt))).limit(1);
  if (!row) return null;
  // A token belongs to the membership it was made in: someone removed and added again makes new ones.
  const [joined] = await db.select({ at: member.createdAt }).from(member)
    .where(and(eq(member.organizationId, row.accountId), eq(member.userId, row.userId))).limit(1);
  if (!joined || row.createdAt.getTime() < joined.at.getTime()) return null;
  const identity = await memberIdentity(db, row.accountId, row.userId);
  if (!identity) return null;
  await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.id));
  return identity;
}
