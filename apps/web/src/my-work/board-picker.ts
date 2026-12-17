/** A board from any of the user's teams; New task runs as that team. */
export interface BoardOption { id: string; name: string; workspaceName: string; teamId: string; teamName: string }

/** "Workspace / Board", the picker's row. */
export const boardLabel = (b: BoardOption) => `${b.workspaceName} / ${b.name}`;

/** Boards whose board, workspace or team name holds every word of the query (any case). */
export function filterBoards(boards: BoardOption[], query: string): BoardOption[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return boards.filter((b) => words.every((w) => [b.name, b.workspaceName, b.teamName].some((n) => n.toLowerCase().includes(w))));
}

/** The picker's groups: one per team when the user has 2+ teams (headed by its name), else one without a heading.
 *  Boards keep their order (team, then workspace, as in the sidebar). */
export function boardGroups(boards: BoardOption[], manyTeams = new Set(boards.map((b) => b.teamId)).size > 1): { heading?: string; boards: BoardOption[] }[] {
  if (!manyTeams) return boards.length ? [{ heading: undefined, boards }] : [];
  const groups = new Map<string, { heading?: string; boards: BoardOption[] }>();
  for (const b of boards) {
    const g = groups.get(b.teamId) ?? { heading: b.teamName, boards: [] };
    g.boards.push(b);
    groups.set(b.teamId, g);
  }
  return [...groups.values()];
}

/** A board in My Work's Boards tab: hidden boards are left out of your own My Work. color and icon are the board's. */
export interface MyWorkBoard extends BoardOption { hidden: boolean; color: string; icon: string }
