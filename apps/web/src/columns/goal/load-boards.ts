import type { UiCaller } from "@/lib/call-context";
import type { BoardOption } from "@/my-work/board-picker";
import { teamBoards } from "@/server/team-boards";

/** Every board of the team the form writes to: the active team's in one call, another team's (My Work) through its caller. */
export async function loadBoards(call: UiCaller, otherTeam: string | null): Promise<BoardOption[] | null> {
  if (!otherTeam) {
    const res = await teamBoards();
    return res.ok ? res.data : null;
  }
  const spaces = await call("workspaces.list", {});
  if (!spaces.ok) return null;
  const lists = await Promise.all(spaces.data.workspaces.map((ws) => call("boards.list", { workspaceId: ws.id })));
  return spaces.data.workspaces.flatMap((ws, i) => {
    const res = lists[i]!;
    return res.ok ? res.data.boards.map((b) => ({ id: b.id, name: b.name, workspaceName: ws.name, teamId: "", teamName: otherTeam })) : [];
  });
}
