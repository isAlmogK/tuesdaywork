import type { TeamRef } from "@tuesday/core/my-work-merge";
import { headers } from "next/headers";
import { cache } from "react";
import { auth, type Caller } from "./core";
import { currentSession } from "./session";
import { teamCaller } from "./team-caller";

/** The user's teams in Better Auth's order (the team menu's order). */
export const listTeams = cache(async (): Promise<TeamRef[]> =>
  (await auth.api.listOrganizations({ headers: await headers() })).map((t) => ({ id: t.id, name: t.name })));

/** The user's member role in a team, as Better Auth stores it ("owner", "admin,owner"…); null when not a member or
 *  no such team. */
export async function memberRoleIn(teamId: string): Promise<string | null> {
  return auth.api.getActiveMemberRole({ headers: await headers(), query: { organizationId: teamId } })
    .then((r) => (typeof r.role === "string" ? r.role : null)).catch(() => null);
}

/** A caller for one of the user's teams, checked against Better Auth's membership; null when not a member. */
export async function callerForTeam(teamId: string): Promise<Caller | null> {
  const session = await currentSession();
  if (!session) return null;
  return teamCaller(session.user.id, teamId, await memberRoleIn(teamId));
}

/** One caller per team the user belongs to. */
export async function teamCallers(): Promise<{ team: TeamRef; caller: Caller }[]> {
  const teams = await listTeams();
  const callers = await Promise.all(teams.map(async (team) => ({ team, caller: await callerForTeam(team.id) })));
  return callers.filter((c): c is { team: TeamRef; caller: Caller } => c.caller !== null);
}
