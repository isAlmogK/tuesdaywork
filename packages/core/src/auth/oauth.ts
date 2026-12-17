import { requireMcpAuth } from "@better-auth/mcp";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { oauthConsent } from "../db/schema/auth.ts";
import { oauthAppUsage } from "../db/schema/connections.ts";
import { ACCOUNT_CLAIM, type Auth, mcpResourceUrl } from "./auth.ts";
import { grantTeams } from "./grant-teams.ts";
import type { BearerAccess, BearerIdentity } from "./identity.ts";

export const mcpResourceFor = (auth: Auth) => mcpResourceUrl(String(auth.options.baseURL));

/** One app's grant: the user and account it acts for. */
export interface OAuthGrant { clientId: string; userId: string; accountId: string }

/** True while the user's consent for this app in this account exists. Disconnect deletes it. Owner connection. */
export async function oauthGrantActive(db: Db, grant: OAuthGrant): Promise<boolean> {
  const [row] = await db.select({ id: oauthConsent.id }).from(oauthConsent)
    .where(and(eq(oauthConsent.clientId, grant.clientId), eq(oauthConsent.userId, grant.userId), eq(oauthConsent.referenceId, grant.accountId)))
    .limit(1);
  return Boolean(row);
}

/** Records that the app called Tuesday. The first call inserts; later calls update at most once a minute. */
export async function recordOAuthUse(db: Db, grant: OAuthGrant): Promise<void> {
  await db.insert(oauthAppUsage).values(grant).onConflictDoUpdate({
    target: [oauthAppUsage.accountId, oauthAppUsage.userId, oauthAppUsage.clientId],
    set: { lastUsedAt: sql`now()` },
    setWhere: sql`${oauthAppUsage.lastUsedAt} < now() - interval '1 minute'`,
  });
}

/** Records the app's use and never fails the call: last use is bookkeeping. */
export async function noteOAuthUse(db: Db, grant: OAuthGrant): Promise<void> {
  await recordOAuthUse(db, grant).catch((err: unknown) => {
    console.warn("[tuesday] couldn't record OAuth app use:", err instanceof Error ? err.message : String(err));
  });
}

/**
 * Maps verified access-token claims to every team the grant reaches (consent row plus current membership). The
 * token's account claim (the team active at consent) only decides which team comes first. Access tokens are JWTs
 * that outlive a disconnect, so the consent rows are checked on every call.
 */
export async function accessFromAccessTokenClaims(db: Db, claims: Record<string, unknown>): Promise<BearerAccess | null> {
  const userId = claims.sub;
  const home = claims[ACCOUNT_CLAIM];
  const clientId = claims.azp ?? claims.client_id;
  if (typeof userId !== "string" || typeof clientId !== "string") return null;
  const teams = await grantTeams(db, { clientId, userId }, typeof home === "string" ? home : undefined);
  return teams.length ? { userId, clientId, teams } : null;
}

/** One team for REST: the first the grant reaches. Records the app's use there. */
export async function identityFromAccessTokenClaims(db: Db, claims: Record<string, unknown>): Promise<BearerIdentity | null> {
  const access = await accessFromAccessTokenClaims(db, claims);
  const first = access?.teams[0];
  if (!access?.clientId || !first) return null;
  await noteOAuthUse(db, { clientId: access.clientId, userId: access.userId, accountId: first.accountId });
  return { userId: first.userId, accountId: first.accountId, role: first.role };
}

/** Verifies an OAuth access token (signature, issuer, MCP audience, expiry) with Better Auth's MCP guard. */
async function verifiedClaims(auth: Auth, request: Request): Promise<Record<string, unknown> | null> {
  let claims: Record<string, unknown> | undefined;
  const guard = requireMcpAuth(auth, (_req, verified) => {
    claims = verified;
    return new Response(null, { status: 204 });
  }, { resource: mcpResourceFor(auth) });
  const res = await guard(request);
  return res.status === 204 && claims ? claims : null;
}

export async function verifyOAuthRequest(auth: Auth, db: Db, request: Request): Promise<BearerIdentity | null> {
  const claims = await verifiedClaims(auth, request);
  return claims ? identityFromAccessTokenClaims(db, claims) : null;
}

export async function verifyOAuthAccess(auth: Auth, db: Db, request: Request): Promise<BearerAccess | null> {
  const claims = await verifiedClaims(auth, request);
  return claims ? accessFromAccessTokenClaims(db, claims) : null;
}

/** 401 for /mcp: the header tells MCP clients where to start OAuth (RFC 9728). */
export function mcpUnauthorized(auth: Auth): Response {
  const resource = new URL(mcpResourceFor(auth));
  const metadata = `${resource.origin}/.well-known/oauth-protected-resource${resource.pathname}`;
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized: connect with OAuth, or send Authorization: Bearer tue_..." }, id: null },
    { status: 401, headers: { "WWW-Authenticate": `Bearer resource_metadata="${metadata}"` } },
  );
}
