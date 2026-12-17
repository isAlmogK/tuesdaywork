import type { Execute } from "./types.ts";

export interface WorkspaceRow { id: string; name: string; description: string; createdAt: string; teamId?: string; teamName?: string }
export interface BoardRow { id: string; workspaceId: string; name: string; teamId?: string }
export interface BoardDetail extends BoardRow {
  groups: { id: string; name: string }[];
  columns: { id: string; title: string; type: string; settings: Record<string, unknown> }[];
}

export async function listWorkspaces(execute: Execute): Promise<WorkspaceRow[]> {
  return ((await execute("workspaces.list", {})) as { workspaces: WorkspaceRow[] }).workspaces;
}

/** `{ teamId }` when the row came from a team-tagged list, so calls skip the search across teams. */
export const inTeam = (teamId?: string): { teamId?: string } => (teamId ? { teamId } : {});

export async function listBoards(execute: Execute): Promise<BoardRow[]> {
  const workspaces = await listWorkspaces(execute);
  const lists = await Promise.all(workspaces.map(async (w) => {
    const { boards } = (await execute("boards.list", { workspaceId: w.id, ...inTeam(w.teamId) })) as { boards: BoardRow[] };
    return boards.map((b) => ({ ...b, ...inTeam(w.teamId) }));
  }));
  return lists.flat();
}

/** Finds a board by id or by name (case-insensitive) and returns its groups and columns. */
export async function findBoard(execute: Execute, ref: string | undefined): Promise<BoardDetail | null> {
  if (!ref) return null;
  const boards = await listBoards(execute);
  const hit = boards.find((b) => b.id === ref) ?? boards.find((b) => b.name.toLowerCase() === ref.toLowerCase());
  if (!hit) return null;
  const detail = (await execute("boards.get", { boardId: hit.id, ...inTeam(hit.teamId) })) as BoardDetail;
  return { ...detail, ...inTeam(hit.teamId) };
}
