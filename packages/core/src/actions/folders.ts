import { and, asc, eq, inArray, isNotNull, isNull, max, or } from "drizzle-orm";
import { z } from "zod";
import { FOLDER_MAX_DEPTH, docs, files, folders } from "../db/schema/docs.ts";
import { boards, workspaces } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { conflict, invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { ColorInput, IconInput, loadWorkspace } from "./workspaces.ts";

const Id = z.uuid();
type FolderRow = typeof folders.$inferSelect;

export const FolderSchema = z.object({
  id: z.string(), workspaceId: z.string(), parentId: z.string().nullable(), name: z.string(), icon: z.string(), color: z.string(),
  position: z.number(), createdAt: z.string(), updatedAt: z.string(),
});
export type Folder = z.infer<typeof FolderSchema>;
export const toFolder = (r: FolderRow): Folder => ({
  id: r.id, workspaceId: r.workspaceId, parentId: r.parentId, name: r.name, icon: r.icon, color: r.color, position: r.position,
  createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
});

export async function loadFolder(ctx: ActionContext, folderId: string): Promise<FolderRow> {
  const [row] = await ctx.tx.select().from(folders).where(and(ctx.own(folders), eq(folders.id, folderId), isNull(folders.deletedAt)));
  if (!row) throw notFound("Folder");
  return row;
}

async function workspaceFolders(ctx: ActionContext, workspaceId: string): Promise<FolderRow[]> {
  return ctx.tx.select().from(folders)
    .where(and(ctx.own(folders), eq(folders.workspaceId, workspaceId), isNull(folders.deletedAt)))
    .orderBy(asc(folders.position), asc(folders.createdAt));
}

/** 1 for a top-level folder. */
function depthOf(all: FolderRow[], id: string): number {
  const byId = new Map(all.map((f) => [f.id, f]));
  let depth = 0;
  for (let cur: string | null = id; cur && depth <= FOLDER_MAX_DEPTH + 1; cur = byId.get(cur)?.parentId ?? null) depth += 1;
  return depth;
}

/** 1 for a folder with no subfolders. A folder seen before (a cycle in bad data) counts as 0, so this always ends. */
function heightOf(all: FolderRow[], id: string, seen = new Set<string>()): number {
  if (seen.has(id)) return 0;
  seen.add(id);
  const kids = all.filter((f) => f.parentId === id);
  return 1 + Math.max(0, ...kids.map((k) => heightOf(all, k.id, seen)));
}

/** The folder and every folder below it, each once (so a cycle in bad data can't loop forever). */
export function subtreeIds(all: { id: string; parentId: string | null }[], id: string): string[] {
  const out = [id];
  const seen = new Set(out);
  for (let i = 0; i < out.length; i++) {
    for (const f of all) {
      if (f.parentId === out[i] && !seen.has(f.id)) {
        seen.add(f.id);
        out.push(f.id);
      }
    }
  }
  return out;
}

/** Locks the workspace row, so folder moves in one workspace run one at a time and two can't make a cycle together. */
async function lockWorkspaceFolders(ctx: ActionContext, workspaceId: string): Promise<void> {
  await ctx.tx.select({ id: workspaces.id }).from(workspaces).where(and(ctx.own(workspaces), eq(workspaces.id, workspaceId))).for("update");
}

/** The folder's ancestors and itself, top first. */
export async function folderPath(ctx: ActionContext, folder: FolderRow): Promise<{ id: string; name: string }[]> {
  const path = [{ id: folder.id, name: folder.name }];
  let parentId = folder.parentId;
  while (parentId && path.length <= FOLDER_MAX_DEPTH) {
    const [parent] = await ctx.tx.select().from(folders).where(and(ctx.own(folders), eq(folders.id, parentId)));
    if (!parent) break;
    path.unshift({ id: parent.id, name: parent.name });
    parentId = parent.parentId;
  }
  return path;
}

/** The position after the last folder or board in a parent (a folder, or null for the workspace root): they share one order. */
export async function nextPosition(ctx: ActionContext, workspaceId: string, parentId: string | null) {
  const [{ top: folderTop } = { top: 0 }] = await ctx.tx.select({ top: max(folders.position) }).from(folders)
    .where(and(ctx.own(folders), eq(folders.workspaceId, workspaceId), isNull(folders.deletedAt),
      parentId ? eq(folders.parentId, parentId) : isNull(folders.parentId)));
  const [{ top: boardTop } = { top: 0 }] = await ctx.tx.select({ top: max(boards.position) }).from(boards)
    .where(and(ctx.own(boards), eq(boards.workspaceId, workspaceId), isNull(boards.deletedAt),
      parentId ? eq(boards.folderId, parentId) : isNull(boards.folderId)));
  return Math.max(folderTop ?? 0, boardTop ?? 0) + 1;
}

/** A folder for a board in this workspace: not_found for a folder this account can't see, invalid for another workspace's. */
export async function boardFolder(ctx: ActionContext, workspaceId: string, folderId: string): Promise<FolderRow> {
  const folder = await loadFolder(ctx, folderId);
  if (folder.workspaceId !== workspaceId) throw invalid("folderId must be a folder in the board's workspace");
  return folder;
}

const tooDeep = () => invalid(`Folders nest at most ${FOLDER_MAX_DEPTH} levels deep`);

export const foldersCreate = defineAction({
  name: "folders.create",
  description: `Create a folder in a workspace, at the top or inside parentId, after what is already there. Folders hold boards, docs and files and nest at most ${FOLDER_MAX_DEPTH} levels deep. icon and color default to folder and gray.`,
  input: z.object({
    workspaceId: Id, name: z.string().trim().min(1).max(200), parentId: Id.optional(), icon: IconInput.optional(), color: ColorInput.optional(),
  }),
  output: FolderSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const ws = await loadWorkspace(ctx, input.workspaceId);
    let parentId: string | null = null;
    if (input.parentId) {
      const parent = await loadFolder(ctx, input.parentId);
      if (parent.workspaceId !== ws.id) throw invalid("parentId must be a folder in the same workspace");
      if (depthOf(await workspaceFolders(ctx, ws.id), parent.id) + 1 > FOLDER_MAX_DEPTH) throw tooDeep();
      parentId = parent.id;
    }
    const [row] = await ctx.tx.insert(folders).values({
      accountId: ctx.accountId, workspaceId: ws.id, parentId, name: input.name, icon: input.icon, color: input.color,
      position: await nextPosition(ctx, ws.id, parentId),
    }).returning();
    await ctx.log({ action: "folders.create", targetType: "folder", targetId: row!.id, after: { name: row!.name, parentId, icon: row!.icon, color: row!.color } });
    ctx.emit("folder.created", { folderId: row!.id, workspaceId: ws.id });
    return toFolder(row!);
  },
});

export const foldersUpdate = defineAction({
  name: "folders.update",
  description: "Rename a folder, change its icon or color, or move it: parentId is another folder in the same workspace, or null for the top (it goes last there unless position is given). position orders it among the folders and boards in its parent. A folder can't move into its own subfolders or deeper than 3 levels.",
  input: z.object({
    folderId: Id, name: z.string().trim().min(1).max(200).optional(), icon: IconInput.optional(), color: ColorInput.optional(),
    parentId: Id.nullable().optional(), position: z.number().optional(),
  }),
  output: FolderSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const before = await loadFolder(ctx, input.folderId);
    let parentId = before.parentId;
    if (input.parentId !== undefined && input.parentId !== before.parentId) {
      if (input.parentId === null) parentId = null;
      else {
        if (input.parentId === before.id) throw invalid("A folder can't be moved into itself");
        // Locked before the checks: they read the workspace's folders, which a concurrent move could otherwise change.
        await lockWorkspaceFolders(ctx, before.workspaceId);
        const parent = await loadFolder(ctx, input.parentId);
        if (parent.workspaceId !== before.workspaceId) throw invalid("parentId must be a folder in the same workspace");
        const all = await workspaceFolders(ctx, before.workspaceId);
        if (subtreeIds(all, before.id).includes(parent.id)) throw invalid("A folder can't be moved into its own subfolder");
        if (depthOf(all, parent.id) + heightOf(all, before.id) > FOLDER_MAX_DEPTH) throw tooDeep();
        parentId = parent.id;
      }
    }
    const position = input.position ?? (parentId !== before.parentId ? await nextPosition(ctx, before.workspaceId, parentId) : before.position);
    const [row] = await ctx.tx.update(folders)
      .set({ name: input.name ?? before.name, icon: input.icon ?? before.icon, color: input.color ?? before.color, parentId, position, updatedAt: new Date() })
      .where(and(ctx.own(folders), eq(folders.id, before.id))).returning();
    await ctx.log({
      action: "folders.update", targetType: "folder", targetId: before.id,
      before: { name: before.name, icon: before.icon, color: before.color, parentId: before.parentId, position: before.position },
      after: { name: row!.name, icon: row!.icon, color: row!.color, parentId, position },
    });
    ctx.emit("folder.updated", { folderId: before.id, workspaceId: before.workspaceId });
    return toFolder(row!);
  },
});

export const foldersDelete = defineAction({
  name: "folders.delete",
  description: "Delete a folder. A folder with subfolders, boards, docs or files needs recursive: true, which deletes everything in it. activity.undo restores what was deleted. Ask the user to confirm first.",
  input: z.object({ folderId: Id, recursive: z.boolean().default(false) }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const folder = await loadFolder(ctx, input.folderId);
    const folderIds = subtreeIds(await workspaceFolders(ctx, folder.workspaceId), folder.id);
    const boardIds = (await ctx.tx.select({ id: boards.id }).from(boards)
      .where(and(ctx.own(boards), inArray(boards.folderId, folderIds), isNull(boards.deletedAt)))).map((b) => b.id);
    const docIds = (await ctx.tx.select({ id: docs.id }).from(docs)
      .where(and(ctx.own(docs), inArray(docs.folderId, folderIds), isNull(docs.deletedAt)))).map((d) => d.id);
    const fileIds = (await ctx.tx.select({ id: files.id }).from(files)
      .where(and(ctx.own(files), isNull(files.deletedAt),
        or(inArray(files.folderId, folderIds), docIds.length ? inArray(files.docId, docIds) : undefined)))).map((f) => f.id);
    if (!input.recursive && (folderIds.length > 1 || boardIds.length || docIds.length || fileIds.length)) {
      throw conflict(`Folder "${folder.name}" has ${folderIds.length - 1} subfolders, ${boardIds.length} boards, ${docIds.length} docs and ${fileIds.length} files. Pass recursive: true to delete everything in it.`);
    }
    const now = new Date();
    await ctx.tx.update(folders).set({ deletedAt: now }).where(and(ctx.own(folders), inArray(folders.id, folderIds)));
    if (boardIds.length) await ctx.tx.update(boards).set({ deletedAt: now }).where(and(ctx.own(boards), inArray(boards.id, boardIds)));
    if (docIds.length) await ctx.tx.update(docs).set({ deletedAt: now }).where(and(ctx.own(docs), inArray(docs.id, docIds)));
    if (fileIds.length) await ctx.tx.update(files).set({ deletedAt: now }).where(and(ctx.own(files), inArray(files.id, fileIds)));
    await ctx.log({
      action: "folders.delete", targetType: "folder", targetId: folder.id,
      before: { deletedAt: null }, after: { deletedAt: "now", folderIds, boardIds, docIds, fileIds },
    });
    ctx.emit("folder.deleted", { folderId: folder.id, workspaceId: folder.workspaceId });
    for (const boardId of boardIds) ctx.emit("board.deleted", { boardId });
    return { deleted: true as const };
  },
});

export const foldersList = defineAction({
  name: "folders.list",
  description: "List all folders in a workspace (a flat list with parentId; null is the top), in their order.",
  input: z.object({ workspaceId: Id }),
  output: z.object({ folders: z.array(FolderSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const ws = await loadWorkspace(ctx, input.workspaceId);
    return { folders: (await workspaceFolders(ctx, ws.id)).map(toFolder) };
  },
});

/** Undo of folders.delete: restores exactly what it deleted. A folder whose parent is gone comes back at the top. */
export async function restoreFolder(ctx: ActionContext, folderId: string, after: Record<string, unknown>): Promise<boolean> {
  const list = (key: string) => (Array.isArray(after[key]) ? (after[key] as string[]) : []);
  const [row] = await ctx.tx.select().from(folders).where(and(ctx.own(folders), eq(folders.id, folderId), isNotNull(folders.deletedAt)));
  if (!row) return false;
  let parentId = row.parentId;
  if (parentId) {
    const [parent] = await ctx.tx.select({ id: folders.id }).from(folders).where(and(ctx.own(folders), eq(folders.id, parentId), isNull(folders.deletedAt)));
    if (!parent) parentId = null;
  }
  const now = new Date();
  const folderIds = list("folderIds").length ? list("folderIds") : [folderId];
  await ctx.tx.update(folders).set({ deletedAt: null, updatedAt: now }).where(and(ctx.own(folders), inArray(folders.id, folderIds)));
  await ctx.tx.update(folders).set({ parentId }).where(and(ctx.own(folders), eq(folders.id, folderId)));
  if (list("boardIds").length) await ctx.tx.update(boards).set({ deletedAt: null, updatedAt: now }).where(and(ctx.own(boards), inArray(boards.id, list("boardIds"))));
  if (list("docIds").length) await ctx.tx.update(docs).set({ deletedAt: null }).where(and(ctx.own(docs), inArray(docs.id, list("docIds"))));
  if (list("fileIds").length) await ctx.tx.update(files).set({ deletedAt: null }).where(and(ctx.own(files), inArray(files.id, list("fileIds"))));
  return true;
}
