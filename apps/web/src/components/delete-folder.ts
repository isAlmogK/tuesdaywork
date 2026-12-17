// Copy and checks for deleting a folder from the sidebar. No imports: tested on its own and used by the client dialog.

export interface FolderCounts { folders: number; boards: number; docs: number; files: number }
/** A folder as the sidebar holds it (sidebar-order.ts FolderNode), reduced to ids. */
export interface FolderTree {
  folder: { id: string };
  children: ({ kind: "board"; board: { id: string } } | ({ kind: "folder" } & FolderTree))[];
  docs: { id: string }[];
  files: { id: string }[];
}
/** The ids of the folder's pages: itself and every subfolder, board and doc inside it. */
export interface FolderIds { folders: Set<string>; boards: Set<string>; docs: Set<string> }

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const joinAnd = (parts: string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const UNDO = "You can undo this right after.";

/** What a delete takes with it (subfolders, boards, docs, files at any depth) and the ids of the pages it removes. */
export function folderContents(tree: FolderTree): { counts: FolderCounts; ids: FolderIds } {
  const ids: FolderIds = { folders: new Set(), boards: new Set(), docs: new Set() };
  let files = 0;
  const walk = (t: FolderTree) => {
    ids.folders.add(t.folder.id);
    for (const d of t.docs) ids.docs.add(d.id);
    files += t.files.length;
    for (const c of t.children) {
      if (c.kind === "board") ids.boards.add(c.board.id);
      else walk(c);
    }
  };
  walk(tree);
  return { counts: { folders: ids.folders.size - 1, boards: ids.boards.size, docs: ids.docs.size, files }, ids };
}

/** Whether the page at `pathname` is the folder, or a subfolder, board (any of its sub-pages) or doc inside it. */
export function pageInFolder(pathname: string, ids: FolderIds): boolean {
  const [, kind, id] = pathname.split("/");
  if (!id) return false;
  const set = kind === "folders" ? ids.folders : kind === "boards" ? ids.boards : kind === "docs" ? ids.docs : null;
  return set?.has(id) ?? false;
}

/** "Its 1 subfolder, 2 boards and 1 doc go with it. You can undo this right after." Zero counts are left out. */
export function deleteFolderDescription(c: FolderCounts): string {
  const parts = ([["subfolder", c.folders], ["board", c.boards], ["doc", c.docs], ["file", c.files]] as const)
    .filter(([, n]) => n > 0)
    .map(([word, n]) => plural(n, word));
  if (parts.length === 0) return UNDO;
  const single = parts.length === 1 && parts[0]!.startsWith("1 ");
  return `Its ${joinAnd(parts)} ${single ? "goes" : "go"} with it. ${UNDO}`;
}
