import type { Db } from "../db/client.ts";
import type { Auth } from "./auth.ts";
import { teamName } from "./grant-teams.ts";
import type { BearerAccess, BearerIdentity } from "./identity.ts";
import { mcpResourceFor, verifyOAuthAccess, verifyOAuthRequest } from "./oauth.ts";
import { API_TOKEN_PREFIX, verifyApiToken } from "./tokens.ts";

/** Resolves `Authorization: Bearer ...`: a personal tue_ token, or an OAuth access token. */
export async function bearerIdentity(auth: Auth, db: Db, headers: Headers): Promise<BearerIdentity | null> {
  const token = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  if (token.startsWith(API_TOKEN_PREFIX)) return verifyApiToken(db, token);
  return verifyOAuthRequest(auth, db, new Request(mcpResourceFor(auth), { method: "POST", headers }));
}

/** For /mcp: every team the token reaches. A personal token reaches its one team. */
export async function bearerAccess(auth: Auth, db: Db, headers: Headers): Promise<BearerAccess | null> {
  const token = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  if (token.startsWith(API_TOKEN_PREFIX)) {
    const identity = await verifyApiToken(db, token);
    return identity ? { userId: identity.userId, clientId: null, teams: [{ ...identity, name: await teamName(db, identity.accountId) }] } : null;
  }
  return verifyOAuthAccess(auth, db, new Request(mcpResourceFor(auth), { method: "POST", headers }));
}
