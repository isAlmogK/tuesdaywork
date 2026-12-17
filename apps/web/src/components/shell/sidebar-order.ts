// The sidebar's one order: a workspace's folders and boards in one parent (a folder, or null for the top) share a
// position space. These helpers merge them, plan a drop or a Move up/down/to folder, and apply it optimistically.
import { buildTree, type TreeFolder } from "@/docs/tree";
import type { SidebarBoard, SidebarDoc, SidebarFile, SidebarFolder, SidebarWorkspace } from "@/lib/types";

export const MAX_FOLDER_DEPTH = 3; // core's FOLDER_MAX_DEPTH

export type EntryKind = "folder" | "board";
export interface EntryRef { kind: EntryKind; id: string }
export interface Entry extends EntryRef { parentId: string | null; position: number; createdAt: string }

export interface FolderNode { kind: "folder"; folder: SidebarFolder; children: SidebarNode[]; docs: SidebarDoc[]; files: SidebarFile[] }
export interface BoardNode { kind: "board"; board: SidebarBoard }
export type SidebarNode = FolderNode | BoardNode;
export interface SidebarOrderTree { children: SidebarNode[]; docs: SidebarDoc[]; files: SidebarFile[] }

export type DropZone = "before" | "after" | "inside";
/** The dragged entry goes to parentFolderId at position; renumber lists its new siblings whose position changes too. */
export interface DropPlan { parentFolderId: string | null; position: number; renumber: { kind: EntryKind; id: string; position: number }[] }
export type DropError = { error: "too_deep" | "into_itself" };

/** Position, then folders before boards (old root folders and boards can share a number), then the older one. */
function compare(a: Omit<Entry, "id" | "parentId">, b: Omit<Entry, "id" | "parentId">): number {
  if (a.position !== b.position) return a.position - b.position;
  if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

/** Every folder and board as an entry; one whose folder is missing counts as at the top, as the tree shows it. */
function entries(ws: SidebarWorkspace): Entry[] {
  const known = new Set(ws.folders.map((f) => f.id));
  const parent = (id: string | null) => (id && known.has(id) ? id : null);
  return [
    ...ws.folders.map((f) => ({ kind: "folder" as const, id: f.id, parentId: parent(f.parentId), position: f.position, createdAt: f.createdAt })),
    ...ws.boards.map((b) => ({ kind: "board" as const, id: b.id, parentId: parent(b.folderId), position: b.position, createdAt: b.createdAt })),
  ];
}

const same = (a: EntryRef, b: EntryRef) => a.kind === b.kind && a.id === b.id;

/** One parent's folders and boards, in order. */
export function siblings(ws: SidebarWorkspace, parentId: string | null): Entry[] {
  return entries(ws).filter((e) => e.parentId === parentId).sort(compare);
}

/** The workspace's folders and boards nested in their order, with each folder's docs and files (as `buildTree`). */
export function sidebarTree(ws: SidebarWorkspace): SidebarOrderTree {
  const docsTree = buildTree(ws);
  const folderById = new Map(ws.folders.map((f) => [f.id, f]));
  const boardsIn = new Map<string | null, SidebarBoard[]>();
  for (const b of ws.boards) {
    const key = b.folderId && folderById.has(b.folderId) ? b.folderId : null;
    boardsIn.set(key, [...(boardsIn.get(key) ?? []), b]);
  }
  const merge = (folders: FolderNode[], boards: SidebarBoard[] = []): SidebarNode[] => {
    const nodes: SidebarNode[] = [...folders, ...boards.map((board) => ({ kind: "board" as const, board }))];
    const key = (n: SidebarNode) => (n.kind === "folder" ? { kind: n.kind, ...n.folder } : { kind: n.kind, ...n.board });
    return nodes.sort((a, b) => compare(key(a), key(b)));
  };
  const convert = (t: TreeFolder): FolderNode => ({
    kind: "folder", folder: folderById.get(t.id)!, docs: t.docs, files: t.files,
    children: merge(t.folders.map(convert), boardsIn.get(t.id)),
  });
  return { children: merge(docsTree.folders.map(convert), boardsIn.get(null)), docs: docsTree.docs, files: docsTree.files };
}

/** Every folder in tree order with its depth (1 at the top), for the Move to folder dialog. */
export function folderOptions(ws: SidebarWorkspace): { id: string; name: string; depth: number }[] {
  const out: { id: string; name: string; depth: number }[] = [];
  const walk = (nodes: SidebarNode[], depth: number) => {
    for (const n of nodes) {
      if (n.kind !== "folder") continue;
      out.push({ id: n.folder.id, name: n.folder.name, depth });
      walk(n.children, depth + 1);
    }
  };
  walk(sidebarTree(ws).children, 1);
  return out;
}

/** Where a drop lands on a row: halves for a board; a folder's middle half means inside it. */
export function dropZone(y: number, rect: { top: number; height: number }, kind: EntryKind): DropZone {
  const at = (y - rect.top) / rect.height;
  if (kind === "board") return at < 0.5 ? "before" : "after";
  return at < 0.25 ? "before" : at > 0.75 ? "after" : "inside";
}

/** 0 for the top, 1 for a top-level folder. */
function depthOf(ws: SidebarWorkspace, folderId: string | null): number {
  const byId = new Map(ws.folders.map((f) => [f.id, f]));
  let depth = 0;
  for (let cur = folderId; cur && depth <= MAX_FOLDER_DEPTH + 1; cur = byId.get(cur)?.parentId ?? null) depth += 1;
  return depth;
}

/** The folder and every folder below it. */
function subtree(ws: SidebarWorkspace, folderId: string): string[] {
  const out = [folderId];
  for (let i = 0; i < out.length; i++) {
    for (const f of ws.folders) if (f.parentId === out[i] && !out.includes(f.id)) out.push(f.id);
  }
  return out;
}

/** 1 for a folder with no subfolders. A folder seen before (a cycle in bad data) counts as 0. */
function heightOf(ws: SidebarWorkspace, folderId: string, seen = new Set<string>()): number {
  if (seen.has(folderId)) return 0;
  seen.add(folderId);
  return 1 + Math.max(0, ...ws.folders.filter((f) => f.parentId === folderId).map((f) => heightOf(ws, f.id, seen)));
}

/** A folder can't go inside itself, or so deep that its own subfolders pass level 3. */
function checkParent(ws: SidebarWorkspace, dragged: EntryRef, parentId: string | null): DropError | null {
  if (dragged.kind !== "folder") return null;
  if (parentId && subtree(ws, dragged.id).includes(parentId)) return { error: "into_itself" };
  return depthOf(ws, parentId) + heightOf(ws, dragged.id) > MAX_FOLDER_DEPTH ? { error: "too_deep" } : null;
}

function find(ws: SidebarWorkspace, ref: EntryRef): Entry | undefined {
  return entries(ws).find((e) => same(e, ref));
}

/** Last in parentId (after everything but the dragged entry); null when it is already there and last. */
function planLast(ws: SidebarWorkspace, dragged: Entry, parentId: string | null): DropPlan | null {
  const all = siblings(ws, parentId);
  if (dragged.parentId === parentId && same(all[all.length - 1] ?? dragged, dragged)) return null;
  const rest = all.filter((e) => !same(e, dragged));
  return { parentFolderId: parentId, position: rest.length ? rest[rest.length - 1]!.position + 1 : 1, renumber: [] };
}

/**
 * Dropping `dragged` before, after or inside `target`. The new position sits halfway between the new neighbours; when
 * they tie, the parent renumbers 1, 2, 3. Null when nothing moves.
 */
export function planDrop(ws: SidebarWorkspace, draggedRef: EntryRef, targetRef: EntryRef, zone: DropZone): DropPlan | DropError | null {
  const dragged = find(ws, draggedRef);
  const target = find(ws, targetRef);
  if (!dragged || !target || same(dragged, target)) return null;
  if (zone === "inside") {
    if (target.kind !== "folder") return null;
    return checkParent(ws, dragged, target.id) ?? planLast(ws, dragged, target.id);
  }
  const parentId = target.parentId;
  const refused = checkParent(ws, dragged, parentId);
  if (refused) return refused;
  const all = siblings(ws, parentId);
  const rest = all.filter((e) => !same(e, dragged));
  const at = rest.findIndex((e) => same(e, target)) + (zone === "after" ? 1 : 0);
  if (dragged.parentId === parentId && all.findIndex((e) => same(e, dragged)) === at) return null;
  const before = rest[at - 1];
  const after = rest[at];
  if (!before) return { parentFolderId: parentId, position: after!.position - 1, renumber: [] };
  if (!after) return { parentFolderId: parentId, position: before.position + 1, renumber: [] };
  const mid = (before.position + after.position) / 2;
  if (mid > before.position && mid < after.position) return { parentFolderId: parentId, position: mid, renumber: [] };
  const order = [...rest.slice(0, at), dragged, ...rest.slice(at)];
  return {
    parentFolderId: parentId,
    position: at + 1,
    renumber: order.flatMap((e, i) => (same(e, dragged) || e.position === i + 1 ? [] : [{ kind: e.kind, id: e.id, position: i + 1 }])),
  };
}

/** Move up (-1) or down (1) past the neighbour in the same parent; null at the ends. */
export function planStep(ws: SidebarWorkspace, ref: EntryRef, dir: -1 | 1): DropPlan | null {
  const entry = find(ws, ref);
  if (!entry) return null;
  const list = siblings(ws, entry.parentId);
  const next = list[list.findIndex((e) => same(e, entry)) + dir];
  if (!next) return null;
  const plan = planDrop(ws, ref, next, dir < 0 ? "before" : "after");
  return plan && !("error" in plan) ? plan : null;
}

/** Move to folder (or null for the top of the workspace): last there. Null when the board is already in it. */
export function planMoveTo(ws: SidebarWorkspace, boardId: string, folderId: string | null): DropPlan | null {
  const entry = find(ws, { kind: "board", id: boardId });
  if (!entry || entry.parentId === folderId) return null;
  return planLast(ws, entry, folderId);
}

/** The workspace after the plan, for the optimistic sidebar. */
export function applyDrop(ws: SidebarWorkspace, dragged: EntryRef, plan: DropPlan): SidebarWorkspace {
  const renumbered = (kind: EntryKind, id: string) => plan.renumber.find((r) => r.kind === kind && r.id === id)?.position;
  return {
    ...ws,
    folders: ws.folders.map((f) => (dragged.kind === "folder" && f.id === dragged.id
      ? { ...f, parentId: plan.parentFolderId, position: plan.position }
      : { ...f, position: renumbered("folder", f.id) ?? f.position })),
    boards: ws.boards.map((b) => (dragged.kind === "board" && b.id === dragged.id
      ? { ...b, folderId: plan.parentFolderId, position: plan.position }
      : { ...b, position: renumbered("board", b.id) ?? b.position })),
  };
}

export type RailNode = BoardNode | { kind: "folder"; folder: SidebarFolder; children: RailNode[] };

/**
 * The workspace's folders and boards as the sidebar orders and nests them, for the hidden sidebar's workspace menus.
 * Docs and files are left out, and so is a folder with no board anywhere inside it.
 */
export function railTree(ws: SidebarWorkspace): RailNode[] {
  const walk = (nodes: SidebarNode[]): RailNode[] => nodes.flatMap((n): RailNode[] => {
    if (n.kind === "board") return [n];
    const children = walk(n.children);
    return children.length ? [{ kind: "folder", folder: n.folder, children }] : [];
  });
  return walk(sidebarTree(ws).children);
}

/** Whether the page is one of these boards (or a page inside one), at any depth. */
export function railActive(nodes: RailNode[], pathname: string): boolean {
  return nodes.some((n) => {
    if (n.kind === "folder") return railActive(n.children, pathname);
    const href = `/boards/${n.board.id}`;
    return pathname === href || pathname.startsWith(`${href}/`);
  });
}
