"use server";

import { nameMatches } from "@/components/delete-workspace";
import { deleteAccountForGood, deleteTeamForGood, plans, requestInvoiceFor } from "@/lib/core";
import { emailMatches } from "@/lib/plan-text";
import type { Result } from "@/lib/result";
import { currentSession } from "@/lib/session";
import { fileInvoiceRequest } from "@/lib/support";
import { isOwnerRole } from "@/lib/team-caller";
import { callerForTeam, listTeams, memberRoleIn } from "@/lib/teams";
import { toFailure } from "@/lib/to-failure";

// The plan screen's and Settings' Server Functions. None is
// an action, so a locked team can use them; each checks the session and the membership here, and never throws.

const ENDED = { ok: false, code: "unauthorized", message: "Your session ended. Sign in again." } as const;
const NO_TEAM = { ok: false, code: "not_found", message: "That team wasn't found." } as const;

/**
 * An invoice request for one of the person's teams (the one the plan screen shows). Core reads their role again. Once
 * the email is sent, it is also filed on the support board (Plans and invoices); that never fails the request.
 */
export async function requestInvoice(teamId: string, input: unknown): Promise<Result<{ requestedAt: string }>> {
  try {
    if (plans !== "cloud") return NO_TEAM;
    const session = await currentSession();
    if (!session) return ENDED;
    const caller = typeof teamId === "string" && teamId ? await callerForTeam(teamId) : null;
    if (!caller) return NO_TEAM;
    const data = await requestInvoiceFor(caller, input);
    const name = (await listTeams().catch(() => [])).find((t) => t.id === teamId)?.name ?? "Team";
    await fileInvoiceRequest({ userId: session.user.id, email: session.user.email, name: session.user.name ?? "" }, { caller, name }, input);
    return { ok: true, data };
  } catch (err) {
    return toFailure(err);
  }
}

/** Deletes a team for good. Owners only, read from the membership here; the typed name must be the team's. */
export async function deleteTeam(teamId: string, typedName: string): Promise<Result<null>> {
  try {
    if (!(await currentSession())) return ENDED;
    if (typeof teamId !== "string" || !teamId) return NO_TEAM;
    const [role, teams] = await Promise.all([memberRoleIn(teamId), listTeams()]);
    const team = teams.find((t) => t.id === teamId);
    if (!role || !team) return NO_TEAM;
    if (!isOwnerRole(role)) return { ok: false, code: "forbidden", message: "Only an owner can delete the team." };
    if (typeof typedName !== "string" || !nameMatches(typedName, team.name)) {
      return { ok: false, code: "invalid", message: "Type the team's name exactly to confirm." };
    }
    await deleteTeamForGood(teamId);
    return { ok: true, data: null };
  } catch (err) {
    return toFailure(err);
  }
}

/** Deletes the signed-in person's account. The typed address must be theirs; core refuses an only owner (conflict). */
export async function deleteAccount(typedEmail: string): Promise<Result<null>> {
  try {
    const session = await currentSession();
    if (!session) return ENDED;
    if (!emailMatches(typedEmail, session.user.email)) return { ok: false, code: "invalid", message: "Type your email address to confirm." };
    await deleteAccountForGood(session.user.id);
    return { ok: true, data: null };
  } catch (err) {
    return toFailure(err);
  }
}
