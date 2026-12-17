import { randomUUID } from "node:crypto";
import { and, asc, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { member, oauthConsent, organization } from "../db/schema/auth.ts";
import { roleFromMemberRole } from "../runtime/roles.ts";
import type { GrantTeam } from "./identity.ts";

/**
 * The teams an app's grant reaches for a user: a consent row for the team AND current membership, oldest
 * membership first, with `home` moved to the front. Owner connection.
 */
export async function grantTeams(db: Db, grant: { clientId: string; userId: string }, home?: string): Promise<GrantTeam[]> {
  const rows = await db
    .select({ accountId: member.organizationId, role: member.role, name: organization.name })
    .from(oauthConsent)
    .innerJoin(member, and(eq(member.organizationId, oauthConsent.referenceId), eq(member.userId, oauthConsent.userId)))
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(and(eq(oauthConsent.clientId, grant.clientId), eq(oauthConsent.userId, grant.userId)))
    .orderBy(asc(member.createdAt));
  const unique = [...new Map(rows.map((r) => [r.accountId, r])).values()];
  const teams = unique.map((r) => ({ userId: grant.userId, accountId: r.accountId, role: roleFromMemberRole(r.role), name: r.name }));
  return [...teams.filter((t) => t.accountId === home), ...teams.filter((t) => t.accountId !== home)];
}

/** A team's display name. Owner connection. */
export async function teamName(db: Db, accountId: string): Promise<string> {
  const [row] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, accountId)).limit(1);
  return row?.name ?? "";
}

/** The user's oldest team, the home team when none is active. Owner connection. */
export async function firstTeam(db: Db, userId: string): Promise<string | undefined> {
  const [row] = await db.select({ id: member.organizationId }).from(member)
    .where(eq(member.userId, userId)).orderBy(asc(member.createdAt)).limit(1);
  return row?.id;
}

/**
 * After Approve: copies the home team's consent (Better Auth's row) to every other team the user is in now, and
 * drops rows for teams they left. Each team's row is what its Settings lists and its Disconnect removes. Owner
 * connection.
 */
export async function syncGrantTeams(db: Db, grant: { clientId: string; userId: string; home: string }): Promise<void> {
  await db.transaction(async (tx) => {
    const mine = and(eq(oauthConsent.clientId, grant.clientId), eq(oauthConsent.userId, grant.userId));
    const [home] = await tx.select().from(oauthConsent).where(and(mine, eq(oauthConsent.referenceId, grant.home))).limit(1);
    if (!home) return;
    const teams = await tx.select({ id: member.organizationId }).from(member).where(eq(member.userId, grant.userId));
    await tx.delete(oauthConsent).where(and(mine, ne(oauthConsent.referenceId, grant.home)));
    const others = teams.map((t) => t.id).filter((id) => id !== grant.home);
    if (others.length) await tx.insert(oauthConsent).values(others.map((referenceId) => ({ ...home, id: randomUUID(), referenceId })));
  });
}
