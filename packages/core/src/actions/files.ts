import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { MAX_FILES_PER_CELL } from "../columns/types.ts";
import { files, folders } from "../db/schema/docs.ts";
import { columns, items } from "../db/schema/work.ts";
import { fileKind, isTextKind, MAX_EDIT_CHARS, MAX_TEXT_BYTES } from "../file-kind.ts";
import { defineAction } from "../runtime/define.ts";
import { TuesdayError, conflict, invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { readText, type StoredText } from "../storage/read-text.ts";
import { MAX_BASE64_UPLOAD_BYTES, MAX_UPLOAD_BYTES, fileKey } from "../storage/storage.ts";
import { loadBoard } from "./boards.ts";
import { loadDoc } from "./docs.ts";
import { loadFolder } from "./folders.ts";
import { ItemSchema, loadItem, toItemWithCount } from "./items.ts";
import { loadWorkspace } from "./workspaces.ts";

const Id = z.uuid();
type FileRow = typeof files.$inferSelect;

export const FileSchema = z.object({
  id: z.string(), workspaceId: z.string(), itemId: z.string().nullable(), columnId: z.string().nullable(),
  docId: z.string().nullable(), folderId: z.string().nullable(), commentId: z.string().nullable(), emailMessageId: z.string().nullable(), name: z.string(), mime: z.string(), size: z.number(),
  uploadedBy: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(), downloadPath: z.string(),
});
export type FileInfo = z.infer<typeof FileSchema>;
export const toFile = (r: FileRow): FileInfo => ({
  id: r.id, workspaceId: r.workspaceId, itemId: r.itemId, columnId: r.columnId, docId: r.docId, folderId: r.folderId,
  commentId: r.commentId, emailMessageId: r.emailMessageId, name: r.name, mime: r.mime, size: r.size, uploadedBy: r.uploadedBy, createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  downloadPath: `/api/files/${r.id}`,
});

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif",
  svg: "image/svg+xml", pdf: "application/pdf", txt: "text/plain", md: "text/markdown", csv: "text/csv",
  json: "application/json", zip: "application/zip",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export function guessMime(name: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return (ext && MIME[ext]) || "application/octet-stream";
}
const MIME_TYPE = /^[\w.+-]+\/[\w.+-]+$/;
const cleanMime = (mime: string | undefined, name: string) => (mime && MIME_TYPE.test(mime.trim()) ? mime.trim().toLowerCase() : guessMime(name));

/** No path separators or control characters; at most 255 characters. */
export function cleanFileName(name: string): string {
  return name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 255) || "file";
}

/** A draft attachment: uploaded with forUpdate for an update that isn't posted yet. */
export const isDraft = () => isNotNull(files.draftAt);

const Place = {
  workspaceId: Id.optional(), itemId: Id.optional(), columnId: Id.optional(), docId: Id.optional(), folderId: Id.optional(),
  forUpdate: z.boolean().optional(),
};
interface PlaceInput { workspaceId?: string; itemId?: string; columnId?: string; docId?: string; folderId?: string; forUpdate?: boolean }
interface Placed {
  workspaceId: string; itemId: string | null; columnId: string | null; docId: string | null; folderId: string | null; boardId: string | null;
  /** A draft attachment for an update on the item. */
  draft: boolean;
}

const nowhere = { itemId: null, columnId: null, docId: null, folderId: null, boardId: null, draft: false };

async function resolvePlace(ctx: ActionContext, input: PlaceInput): Promise<Placed> {
  if ([input.itemId, input.docId, input.folderId].filter(Boolean).length > 1) {
    throw invalid("Attach a file to one place: itemId with columnId, itemId with forUpdate, docId, folderId, or only workspaceId");
  }
  let placed: Placed;
  if (input.forUpdate) {
    if (!input.itemId || input.columnId) throw invalid("forUpdate takes itemId and no columnId");
    const item = await loadItem(ctx, input.itemId);
    const board = await loadBoard(ctx, item.boardId);
    placed = { ...nowhere, workspaceId: board.workspaceId, itemId: item.id, boardId: board.id, draft: true };
  } else if (input.itemId || input.columnId) {
    if (!input.itemId || !input.columnId) throw invalid("Pass itemId with columnId (a Files column), or itemId with forUpdate: true (for an update)");
    const item = await loadItem(ctx, input.itemId);
    const [col] = await ctx.tx.select().from(columns)
      .where(and(ctx.own(columns), eq(columns.id, input.columnId), eq(columns.boardId, item.boardId)));
    if (!col) throw notFound("Column");
    if (col.type !== "files") throw invalid(`${col.title} is not a Files column`);
    if (col.scope !== (item.parentId ? "subitem" : "item")) throw invalid(`${col.title} is a ${col.scope} column`);
    const board = await loadBoard(ctx, item.boardId);
    placed = { ...nowhere, workspaceId: board.workspaceId, itemId: item.id, columnId: col.id, boardId: board.id };
  } else if (input.docId) {
    const doc = await loadDoc(ctx, input.docId);
    placed = { ...nowhere, workspaceId: doc.workspaceId, docId: doc.id };
  } else if (input.folderId) {
    const folder = await loadFolder(ctx, input.folderId);
    placed = { ...nowhere, workspaceId: folder.workspaceId, folderId: folder.id };
  } else {
    if (!input.workspaceId) throw invalid("Pass workspaceId, folderId, docId, itemId with columnId, or itemId with forUpdate");
    placed = { ...nowhere, workspaceId: (await loadWorkspace(ctx, input.workspaceId)).id };
  }
  if (input.workspaceId && input.workspaceId !== placed.workspaceId) throw invalid("workspaceId doesn't match where the file goes");
  return placed;
}

/** Changes an item's Files cell with the item row locked, so parallel uploads can't drop each other's ids. */
async function changeCell(ctx: ActionContext, itemId: string, columnId: string, change: (ids: string[]) => string[]) {
  const [row] = await ctx.tx.select().from(items).where(and(ctx.own(items), eq(items.id, itemId))).for("update");
  if (!row) throw notFound("Item");
  const current = Array.isArray(row.values[columnId]) ? (row.values[columnId] as string[]) : [];
  const next = change(current);
  if (next.length > MAX_FILES_PER_CELL) throw invalid(`A Files cell holds at most ${MAX_FILES_PER_CELL} files`);
  const values = { ...row.values };
  if (next.length) values[columnId] = next;
  else delete values[columnId];
  const [updated] = await ctx.tx.update(items).set({ values, updatedAt: new Date() })
    .where(and(ctx.own(items), eq(items.id, itemId))).returning();
  ctx.emit("item.updated", { itemId, boardId: row.boardId, changed: [columnId], nameChanged: false });
  return updated!;
}

async function insertFile(ctx: ActionContext, fileId: string, placed: Placed, meta: { name: string; mime: string; size: number }) {
  const [row] = await ctx.tx.insert(files).values({
    id: fileId, accountId: ctx.accountId, workspaceId: placed.workspaceId, itemId: placed.itemId, columnId: placed.columnId,
    docId: placed.docId, folderId: placed.folderId, draftAt: placed.draft ? new Date() : null, name: cleanFileName(meta.name), mime: meta.mime, size: meta.size,
    storageKey: fileKey(fileId), uploadedBy: ctx.actor.userId,
  }).returning();
  const item = placed.itemId && placed.columnId ? await changeCell(ctx, placed.itemId, placed.columnId, (ids) => [...ids, fileId]) : null;
  await ctx.log({
    action: "files.create", targetType: "file", targetId: fileId,
    after: { name: row!.name, size: row!.size, itemId: placed.itemId, docId: placed.docId, folderId: placed.folderId },
  });
  ctx.emit("file.created", { fileId, workspaceId: placed.workspaceId, itemId: placed.itemId, boardId: placed.boardId, docId: placed.docId, folderId: placed.folderId });
  return { file: toFile(row!), item: item ? await toItemWithCount(ctx, item) : null };
}

/** A live file whose item, doc or folder is live too. */
export async function loadFile(ctx: ActionContext, fileId: string): Promise<FileRow> {
  const [row] = await ctx.tx.select().from(files).where(and(ctx.own(files), eq(files.id, fileId), isNull(files.deletedAt)));
  if (!row) throw notFound("File");
  try {
    if (row.itemId) await loadItem(ctx, row.itemId);
    else if (row.docId) await loadDoc(ctx, row.docId);
    else if (row.folderId) await loadFolder(ctx, row.folderId);
  } catch (err) {
    if (err instanceof TuesdayError && err.code === "not_found") throw notFound("File");
    throw err;
  }
  return row;
}

const Created = z.object({ file: FileSchema, item: ItemSchema.nullable() });
const PLACE_HELP = "Attach it to an item's Files cell (itemId with columnId), an update you're about to post on an item " +
  "(itemId with forUpdate: true, then pass the file's id in comments.create fileIds), a doc (docId), a folder (folderId), " +
  "or a workspace's root (only workspaceId).";

export const filesCreate = defineAction({
  name: "files.create",
  description: `Record a file the web app's upload route already stored under fileId. ${PLACE_HELP}`,
  uiOnly: "Upload files in Tuesday's web app, or send base64 content to files.upload.",
  // Public form submissions (submitForm, via "form") store their uploads the same way the web upload route does.
  alsoVia: ["form"],
  input: z.object({ fileId: Id, name: z.string().min(1).max(1000), mime: z.string().max(200).optional(), size: z.number().int().min(1).max(MAX_UPLOAD_BYTES), ...Place }),
  output: Created,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const placed = await resolvePlace(ctx, input);
    if (!(await ctx.storage?.exists(fileKey(input.fileId)))) throw invalid("Upload the file first");
    return insertFile(ctx, input.fileId, placed, { name: input.name, mime: cleanMime(input.mime, input.name), size: input.size });
  },
});

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export const filesUpload = defineAction({
  name: "files.upload",
  description: `Upload a file as base64 (at most 3 MB once decoded; bigger files go through the web app). ${PLACE_HELP} Returns the file and, for a Files cell, the updated item.`,
  input: z.object({
    name: z.string().min(1).max(1000), mime: z.string().max(200).optional(),
    contentBase64: z.string().min(1).max(Math.ceil(MAX_BASE64_UPLOAD_BYTES / 3) * 4 + 16), ...Place,
  }),
  output: Created,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const content = input.contentBase64.replace(/\s/g, "");
    if (!BASE64.test(content) || content.length % 4 === 1) throw invalid("contentBase64 is not valid base64");
    const bytes = Buffer.from(content, "base64");
    if (bytes.length === 0) throw invalid("The file is empty");
    if (bytes.length > MAX_BASE64_UPLOAD_BYTES) throw invalid("files.upload takes at most 3 MB. Upload bigger files (up to 25 MB) in the web app.");
    if (!ctx.storage) throw invalid("File storage isn't set up on this server");
    const placed = await resolvePlace(ctx, input);
    const fileId = randomUUID();
    await ctx.storage.put(fileKey(fileId), new Uint8Array(bytes), bytes.length);
    try {
      return await insertFile(ctx, fileId, placed, { name: input.name, mime: cleanMime(input.mime, input.name), size: bytes.length });
    } catch (err) {
      await ctx.storage.delete(fileKey(fileId)).catch(() => undefined);
      throw err;
    }
  },
});

export const filesList = defineAction({
  name: "files.list",
  description: "List files by one of: workspaceId (its root and folder files), folderId, docId, itemId (every attached file on the item, newest first: columnId set means a Files cell, commentId a posted update, emailMessageId an email's attachment, none of them a file items.moveToBoard found no Files column for; drafts not posted yet are left out), or boardId (the files in the board's Files cells).",
  input: z.object({ workspaceId: Id.optional(), folderId: Id.optional(), docId: Id.optional(), itemId: Id.optional(), boardId: Id.optional() })
    .refine((i) => [i.workspaceId, i.folderId, i.docId, i.itemId, i.boardId].filter(Boolean).length === 1, { message: "Pass one of workspaceId, folderId, docId, itemId or boardId" }),
  output: z.object({ files: z.array(FileSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    if (input.boardId) {
      const board = await loadBoard(ctx, input.boardId);
      const rows = await ctx.tx.select({ file: files }).from(files).innerJoin(items, eq(items.id, files.itemId))
        // Files on updates and unposted drafts belong to the item panel, not the board's cells.
        .where(and(ctx.own(files), ctx.own(items), eq(items.boardId, board.id), isNull(files.deletedAt), isNull(items.deletedAt),
          isNull(files.commentId), isNull(files.draftAt)))
        .orderBy(asc(files.createdAt));
      return { files: rows.map((r) => toFile(r.file)) };
    }
    if (input.itemId) {
      const item = await loadItem(ctx, input.itemId);
      const rows = await ctx.tx.select().from(files)
        .where(and(ctx.own(files), eq(files.itemId, item.id), isNull(files.deletedAt), isNull(files.draftAt)))
        .orderBy(desc(files.createdAt));
      return { files: rows.map(toFile) };
    }
    let where;
    if (input.docId) where = eq(files.docId, (await loadDoc(ctx, input.docId)).id);
    else if (input.folderId) where = eq(files.folderId, (await loadFolder(ctx, input.folderId)).id);
    else {
      const ws = await loadWorkspace(ctx, input.workspaceId!);
      const liveFolders = ctx.tx.select({ id: folders.id }).from(folders)
        .where(and(ctx.own(folders), eq(folders.workspaceId, ws.id), isNull(folders.deletedAt)));
      where = and(eq(files.workspaceId, ws.id), isNull(files.itemId), isNull(files.docId),
        or(isNull(files.folderId), inArray(files.folderId, liveFolders)));
    }
    const rows = await ctx.tx.select().from(files).where(and(ctx.own(files), where, isNull(files.deletedAt))).orderBy(asc(files.createdAt));
    return { files: rows.map(toFile) };
  },
});

export const filesGet = defineAction({
  name: "files.get",
  description: "Get a file's details and its downloadPath (GET it on the Tuesday server with the same sign-in or Bearer token).",
  input: z.object({ fileId: Id }),
  output: FileSchema,
  kind: "read",
  role: "member",
  async run(ctx, input) {
    return toFile(await loadFile(ctx, input.fileId));
  },
});

async function storedText(ctx: ActionContext, file: FileRow): Promise<StoredText> {
  if (!isTextKind(fileKind(file.mime, file.name))) throw invalid("This file isn't text. Download it instead.");
  if (!ctx.storage) throw invalid("File storage isn't set up on this server");
  const stream = await ctx.storage.get(file.storageKey);
  if (!stream) throw notFound("File");
  const stored = await readText(stream, MAX_TEXT_BYTES);
  if (!stored) throw invalid("This file isn't text. Download it instead.");
  return stored;
}

/** Why a file's text can't be saved, or null when it can. */
function readOnly(file: FileRow, stored: StoredText): string | null {
  if (fileKind(file.mime, file.name) !== "markdown") return "Only Markdown files can be edited.";
  if (file.commentId) return "Files on a posted update can't be edited.";
  if (file.emailMessageId) return "This file came with an email and can't be edited.";
  if (!stored.utf8) return "This file isn't UTF-8 text, so it can't be edited here.";
  if (stored.truncated || stored.text.length > MAX_EDIT_CHARS) return "This file is over 200,000 characters, so it can't be edited here.";
  return null;
}

export const filesGetText = defineAction({
  name: "files.getText",
  description: "Read a text file's content: Markdown, CSV, JSON, logs and other plain text. At most the first 1 MB (truncated is true when there is more). editable says whether files.updateText can save it.",
  input: z.object({ fileId: Id }),
  output: z.object({ file: FileSchema, text: z.string(), truncated: z.boolean(), editable: z.boolean() }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const file = await loadFile(ctx, input.fileId);
    const stored = await storedText(ctx, file);
    return { file: toFile(file), text: stored.text, truncated: stored.truncated, editable: readOnly(file, stored) === null };
  },
});

/** A storage key's id. The activity log keeps it in place of the key, for undo. */
const versionOf = (key: string) => key.slice(key.indexOf("/") + 1);
/** Strictly later than the stored time, so two saves within one millisecond still differ. */
const after = (previous: Date) => new Date(Math.max(Date.now(), previous.getTime() + 1));

export const filesUpdateText = defineAction({
  name: "files.updateText",
  description: "Replace a Markdown file's whole content (read it with files.getText first). Pass expectedUpdatedAt (the updatedAt you read) to fail with conflict if someone changed it since; leave it out to overwrite. Files on a posted update or from an email can't be changed. activity.undo restores the previous content.",
  input: z.object({ fileId: Id, text: z.string().min(1).max(MAX_EDIT_CHARS), expectedUpdatedAt: z.iso.datetime({ offset: true }).optional() }),
  output: FileSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    await loadFile(ctx, input.fileId);
    // Locked, so two saves at once can't both pass the check.
    const [file] = await ctx.tx.select().from(files).where(and(ctx.own(files), eq(files.id, input.fileId), isNull(files.deletedAt))).for("update");
    if (!file) throw notFound("File");
    if (input.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== file.updatedAt.getTime()) {
      throw conflict("This file changed since you opened it");
    }
    const stored = await storedText(ctx, file);
    const refused = readOnly(file, stored);
    if (refused) throw invalid(refused);
    // readText takes a file with a NUL for something other than text.
    if (input.text.includes("\0")) throw invalid("The text has a NUL character, which a text file can't hold.");

    // New bytes under a new key: a save that fails leaves the file as it was, and undo points the row back.
    const bytes = new TextEncoder().encode(stored.bom ? `\uFEFF${input.text}` : input.text);
    const key = fileKey(randomUUID());
    await ctx.storage!.put(key, bytes, bytes.length);
    try {
      const [row] = await ctx.tx.update(files).set({ storageKey: key, size: bytes.length, updatedAt: after(file.updatedAt) })
        .where(and(ctx.own(files), eq(files.id, file.id))).returning();
      await ctx.log({
        action: "files.updateText", targetType: "file", targetId: file.id,
        before: { version: versionOf(file.storageKey), size: file.size }, after: { version: versionOf(key), size: bytes.length, name: file.name },
      });
      ctx.emit("file.updated", { fileId: file.id, workspaceId: file.workspaceId, itemId: file.itemId, docId: file.docId, folderId: file.folderId });
      return toFile(row!);
    } catch (err) {
      await ctx.storage!.delete(key).catch(() => undefined);
      throw err;
    }
  },
});

/** Undo of files.updateText. False when the file is gone or its previous bytes are deleted; conflict when it was saved again since. */
export async function restoreText(ctx: ActionContext, fileId: string, from: Record<string, unknown>, to: Record<string, unknown>): Promise<boolean> {
  if (typeof from.version !== "string" || typeof to.version !== "string" || typeof to.size !== "number") return false;
  if (!(await exists(() => loadFile(ctx, fileId)))) return false;
  const [file] = await ctx.tx.select().from(files).where(and(ctx.own(files), eq(files.id, fileId))).for("update");
  if (!file) return false;
  if (file.commentId) throw conflict("This file is on a posted update now, so it can't be changed.");
  if (file.storageKey !== fileKey(from.version)) throw conflict("This file was saved again after that. Undo the later save first.");
  const key = fileKey(to.version);
  if (!(await ctx.storage?.exists(key))) return false;
  await ctx.tx.update(files).set({ storageKey: key, size: to.size, updatedAt: after(file.updatedAt) }).where(and(ctx.own(files), eq(files.id, fileId)));
  return true;
}

export const filesDelete = defineAction({
  name: "files.delete",
  description: "Delete a file and take it out of its Files cell, or remove a draft attachment before its update is posted (files on a posted update can't be deleted). activity.undo restores it. Ask the user to confirm first.",
  input: z.object({ fileId: Id }),
  output: z.object({ deleted: z.literal(true), item: ItemSchema.nullable() }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const file = await loadFile(ctx, input.fileId);
    if (file.commentId) throw invalid("Files on a posted update can't be removed yet.");
    if (file.emailMessageId) throw invalid("This file came with an email and stays with it.");
    await ctx.tx.update(files).set({ deletedAt: new Date() }).where(and(ctx.own(files), eq(files.id, file.id)));
    const item = file.itemId && file.columnId ? await changeCell(ctx, file.itemId, file.columnId, (ids) => ids.filter((id) => id !== file.id)) : null;
    await ctx.log({
      action: "files.delete", targetType: "file", targetId: file.id,
      before: { deletedAt: null, itemId: file.itemId, columnId: file.columnId }, after: { deletedAt: "now" },
    });
    ctx.emit("file.deleted", {
      fileId: file.id, workspaceId: file.workspaceId, itemId: file.itemId, boardId: item?.boardId ?? null, docId: file.docId, folderId: file.folderId,
    });
    return { deleted: true as const, item: item ? await toItemWithCount(ctx, item) : null };
  },
});

/** True when `load` finds its row, false when it throws not_found. */
async function exists(load: () => Promise<unknown>): Promise<boolean> {
  try {
    await load();
    return true;
  } catch (err) {
    if (err instanceof TuesdayError && err.code === "not_found") return false;
    throw err;
  }
}

/**
 * Undo of files.delete. A file whose folder is gone comes back at the workspace root. A file whose doc or item is
 * gone, or whose Files cell is full, can't come back (false), so the undo fails and can be tried again later.
 */
export async function restoreFile(ctx: ActionContext, fileId: string): Promise<boolean> {
  const [row] = await ctx.tx.select().from(files).where(and(ctx.own(files), eq(files.id, fileId), isNotNull(files.deletedAt)));
  if (!row) return false;
  let folderId = row.folderId;
  if (row.itemId && row.columnId) {
    if (!(await exists(() => loadItem(ctx, row.itemId!)))) return false;
    const [item] = await ctx.tx.select().from(items).where(and(ctx.own(items), eq(items.id, row.itemId))).for("update");
    const cell = Array.isArray(item?.values[row.columnId]) ? (item!.values[row.columnId] as string[]) : [];
    if (!cell.includes(row.id) && cell.length >= MAX_FILES_PER_CELL) return false;
    if (!cell.includes(row.id)) await changeCell(ctx, row.itemId, row.columnId, (ids) => [...ids, row.id]);
  } else if (row.docId) {
    if (!(await exists(() => loadDoc(ctx, row.docId!)))) return false;
  } else if (folderId && !(await exists(() => loadFolder(ctx, folderId!)))) {
    folderId = null;
  }
  await ctx.tx.update(files).set({ deletedAt: null, folderId }).where(and(ctx.own(files), eq(files.id, fileId)));
  return true;
}
