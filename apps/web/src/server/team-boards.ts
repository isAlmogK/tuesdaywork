"use server";

import { call } from "@/lib/core";
import type { Result } from "@/lib/result";
import { currentCaller } from "@/lib/session";
import { listTeams } from "@/lib/teams";
import { toFailure } from "@/lib/to-failure";
import type { BoardOption } from "@/my-work/board-picker";

/** The active team's boards in the sidebar's order (workspace, then board), for the board page's Move to board
 *  dialog (a board page is always the active team's). */
export async function teamBoards(): Promise<Result<BoardOption[]>> {
  const caller = await currentCaller();
  if (!caller) return { ok: false, code: "unauthorized", message: "Your session ended. Sign in again." };
  try {
    const [{ workspaces }, teams] = await Promise.all([call(caller, "workspaces.list", {}), listTeams()]);
    const teamName = teams.find((t) => t.id === caller.accountId)?.name ?? "";
    const lists = await Promise.all(workspaces.map((ws) => call(caller, "boards.list", { workspaceId: ws.id })));
    return {
      ok: true,
      data: workspaces.flatMap((ws, i) => lists[i]!.boards.map((b) => ({ id: b.id, name: b.name, workspaceName: ws.name, teamId: caller.accountId, teamName }))),
    };
  } catch (err) {
    return toFailure(err);
  }
}
