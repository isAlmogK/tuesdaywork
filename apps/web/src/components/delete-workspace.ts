// Copy and checks for deleting a workspace.
// No imports: tested on its own and used by the client dialog.

export interface WorkspaceCounts { boards: number; folders: number; docs: number; files: number }
/** What a delete needs to know to leave the workspace's pages: its own id and those of its boards, folders and docs. */
export interface WorkspaceIds { id: string; boards: { id: string }[]; folders: { id: string }[]; docs: { id: string }[] }

const UNDONE = "This can't be undone.";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const joinAnd = (parts: string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** "Its 4 boards, 2 folders, 3 docs and 5 files go with it, with every item and update inside. This can't be undone."
 *  Zero counts are left out; the items clause needs a board, since only boards hold items. */
export function deleteWorkspaceDescription(c: WorkspaceCounts): string {
  const parts = ([["board", c.boards], ["folder", c.folders], ["doc", c.docs], ["file", c.files]] as const)
    .filter(([, n]) => n > 0)
    .map(([word, n]) => plural(n, word));
  if (parts.length === 0) return UNDONE;
  const single = parts.length === 1 && parts[0]!.startsWith("1 ");
  const inside = c.boards > 0 ? ", with every item and update inside" : "";
  return `Its ${joinAnd(parts)} ${single ? "goes" : "go"} with it${inside}. ${UNDONE}`;
}

/** The typed name must be the workspace's, case and all; spaces at the ends don't count. */
export function nameMatches(typed: string, name: string): boolean {
  const t = typed.trim();
  return t.length > 0 && t === name.trim();
}

/** Whether the page at `pathname` is the workspace's page or one of its boards, folders or docs. */
export function pageInWorkspace(pathname: string, ws: WorkspaceIds): boolean {
  const [, kind, id] = pathname.split("/");
  if (!id) return false;
  if (kind === "workspaces") return id === ws.id;
  const list = kind === "boards" ? ws.boards : kind === "folders" ? ws.folders : kind === "docs" ? ws.docs : null;
  return list?.some((x) => x.id === id) ?? false;
}

export function countsOf(ws: { boards: unknown[]; folders: unknown[]; docs: unknown[]; files: unknown[] }): WorkspaceCounts {
  return { boards: ws.boards.length, folders: ws.folders.length, docs: ws.docs.length, files: ws.files.length };
}
