"use server";

import type { ActionInput, ActionName, ActionOutput } from "@tuesday/core";
import type { TeamRef } from "@tuesday/core/my-work-merge";
import { call } from "@/lib/core";
import type { Result } from "@/lib/result";
import { currentCaller } from "@/lib/session";
import { callerForTeam, teamCallers } from "@/lib/teams";
import { toFailure } from "@/lib/to-failure";
import { fanOut } from "./fan-out";

// The one Server Function the browser calls. Every action still checks role, input and account in core.
// Next dispatches Server Functions one at a time per client, so calls from one tab run in order.
export async function uiCall<N extends ActionName>(name: N, input: ActionInput<N>): Promise<Result<ActionOutput<N>>> {
  const caller = await currentCaller();
  if (!caller) return { ok: false, code: "unauthorized", message: "Your session ended. Sign in again." };
  try {
    return { ok: true, data: await call(caller, name, input) };
  } catch (err) {
    return toFailure(err);
  }
}

/** Runs an action as one of the user's teams (not the active one): My Work and Inbox rows write to their own team.
 *  Not a member, or no such team: not_found, the same as another account's ids. */
export async function uiCallAs<N extends ActionName>(teamId: string, name: N, input: ActionInput<N>): Promise<Result<ActionOutput<N>>> {
  if (!(await currentCaller())) return { ok: false, code: "unauthorized", message: "Your session ended. Sign in again." };
  const caller = await callerForTeam(teamId);
  if (!caller) return { ok: false, code: "not_found", message: "That team wasn't found." };
  try {
    return { ok: true, data: await call(caller, name, input) };
  } catch (err) {
    return toFailure(err);
  }
}

/** Runs a read in every team the user belongs to, in parallel, each with its own role. */
export async function uiCallAll<N extends ActionName>(name: N, input: ActionInput<N>): Promise<{ team: TeamRef; result: Result<ActionOutput<N>> }[]> {
  if (!(await currentCaller())) return [];
  return fanOut(await teamCallers(), ({ caller }) => call(caller, name, input));
}
