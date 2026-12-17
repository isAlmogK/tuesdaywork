import { and, eq } from "drizzle-orm";
import { member, organization } from "../db/schema/auth.ts";
import { roleFromMemberRole } from "../runtime/roles.ts";
import { type RunDeps, runAction } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";
import type { EmailKind } from "./kinds.ts";
import { verifyUnsubscribe } from "./token.ts";

export type UnsubscribeResult = { ok: true; teamName: string; kinds: EmailKind[] } | { ok: false };

/**
 * The team name and the person's role, read with the team set (organization and member have no RLS: filtered by id).
 * A team deleted after the email was sent finds no rows, so it answers as for someone who left.
 */
async function lookUp(deps: Pick<RunDeps, "db">, accountId: string, userId: string) {
  return withAccount(deps.db, accountId, async (tx) => {
    const [team] = await tx.select({ name: organization.name }).from(organization).where(eq(organization.id, accountId));
    const [row] = await tx.select({ role: member.role }).from(member).where(and(eq(member.organizationId, accountId), eq(member.userId, userId)));
    return { teamName: team?.name ?? "your team", role: row?.role ?? null };
  });
}

/** What an unsubscribe link would turn off, without changing anything (the page shows this before the button). */
export async function describeUnsubscribe(deps: Pick<RunDeps, "db">, secret: string, token: string): Promise<UnsubscribeResult> {
  const claims = verifyUnsubscribe(secret, token);
  if (!claims) return { ok: false };
  const { teamName } = await lookUp(deps, claims.accountId, claims.userId);
  return { ok: true, teamName, kinds: claims.kinds };
}

/**
 * Turns off the kinds an unsubscribe link names, through prefs.update as that person (via "email"). Someone who left
 * the team gets the same answer and nothing is written, so the link reveals nothing.
 */
export async function unsubscribeWithToken(deps: RunDeps, secret: string, token: string): Promise<UnsubscribeResult> {
  const claims = verifyUnsubscribe(secret, token);
  if (!claims) return { ok: false };
  const { teamName, role } = await lookUp(deps, claims.accountId, claims.userId);
  if (role) {
    await runAction(deps, {
      name: "prefs.update", input: { email: Object.fromEntries(claims.kinds.map((k) => [k, false])) },
      accountId: claims.accountId, actor: { userId: claims.userId, role: roleFromMemberRole(role), via: "email" },
    });
  }
  return { ok: true, teamName, kinds: claims.kinds };
}
