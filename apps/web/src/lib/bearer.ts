import { bearerAccess, bearerIdentity, type Role, type Via } from "@tuesday/core";
import { auth, type Caller, db } from "@/lib/core";

/** Resolves `Authorization: Bearer` (a personal tue_ token or an OAuth access token) to a caller. */
export async function getCallerFromBearer(headers: Headers, via: Via): Promise<Caller | null> {
  const identity = await bearerIdentity(auth, db, headers);
  if (!identity) return null;
  const client: Via = headers.get("x-tuesday-client") === "cli" ? "cli" : via;
  return { accountId: identity.accountId, actor: { userId: identity.userId, role: identity.role, via: client } };
}

/** For /mcp: the user, the teams the token reaches (the first is tried first) and the OAuth app, if any. */
export interface McpCaller { userId: string; via: Via; clientId: string | null; teams: { id: string; name: string; role: Role }[] }

export async function getMcpCallerFromBearer(headers: Headers): Promise<McpCaller | null> {
  const access = await bearerAccess(auth, db, headers);
  if (!access) return null;
  const via: Via = headers.get("x-tuesday-client") === "cli" ? "cli" : "mcp";
  return { userId: access.userId, via, clientId: access.clientId, teams: access.teams.map((t) => ({ id: t.accountId, name: t.name, role: t.role })) };
}
