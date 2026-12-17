"use server";

import type { Result } from "@/lib/result";
import { currentSession } from "@/lib/session";
import { parseSupportInput, sendSupportRequest, type SupportTeam } from "@/lib/support";
import { callerForTeam, listTeams } from "@/lib/teams";
import { toFailure } from "@/lib/to-failure";

// Help → Contact support. Not an action, so a locked team
// can use it, and nothing else opens up: it only sends through the owner's support form, whose own team's plan applies
// as it does to any public form. Checks the session here and never throws.

const ENDED = { ok: false, code: "unauthorized", message: "Your session ended. Sign in again." } as const;

/** The team the person is looking at, if they are a member of it; any other id is dropped. */
async function teamFor(teamId: string | null): Promise<SupportTeam | null> {
  if (!teamId) return null;
  const caller = await callerForTeam(teamId);
  if (!caller) return null;
  const name = (await listTeams()).find((t) => t.id === teamId)?.name ?? "Team";
  return { caller, name };
}

/**
 * Sends a support request. The browser sends teamId (the team on screen), topic, message, the page's path and screenshot
 * upload tokens; email, name, team and plan come from the session and the server.
 */
export async function sendSupport(raw: unknown): Promise<Result<{ email: string }>> {
  try {
    const session = await currentSession();
    if (!session) return ENDED;
    const parsed = parseSupportInput(raw);
    if (!parsed.ok) return parsed;
    const team = await teamFor(parsed.teamId);
    return await sendSupportRequest({ userId: session.user.id, email: session.user.email, name: session.user.name ?? "" }, team, parsed.input);
  } catch (err) {
    return toFailure(err);
  }
}
