import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { member } from "../db/schema/auth.ts";
import { roleFromMemberRole } from "../runtime/roles.ts";
import type { Role } from "../runtime/types.ts";

/** Who a Bearer token acts as: one user in one account, with their current role. */
export interface BearerIdentity { userId: string; accountId: string; role: Role }

/** One team a Bearer token reaches, with its name for teams_list. */
export interface GrantTeam extends BearerIdentity { name: string }

/**
 * Who an MCP connection acts as: one user, every team it may act in (the first is tried first) and the OAuth app,
 * or null for a personal token.
 */
export interface BearerAccess { userId: string; clientId: string | null; teams: GrantTeam[] }

/** Reads the current membership on the owner connection; null when the user is no longer in the account. */
export async function memberIdentity(db: Db, accountId: string, userId: string): Promise<BearerIdentity | null> {
  const [row] = await db.select({ role: member.role }).from(member)
    .where(and(eq(member.organizationId, accountId), eq(member.userId, userId))).limit(1);
  return row ? { userId, accountId, role: roleFromMemberRole(row.role) } : null;
}
