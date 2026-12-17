import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { user } from "../db/schema/auth.ts";
import { docs, folders } from "../db/schema/docs.ts";
import { boards, columns, items } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { conflict, invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";
import { folderPath, loadFolder } from "./folders.ts";
import { loadWorkspace } from "./workspaces.ts";

const Id = z.uuid();
const MAX_BODY = 200_000;
const MAX_LINKS = 100;
type DocRow = typeof docs.$inferSelect;

export const DocSummarySchema = z.object({
  id: z.string(), workspaceId: z.string(), folderId: z.string().nullable(), title: z.string(),
  createdBy: z.string().nullable(), updatedBy: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
});
export const ItemLinkSchema = z.object({
  itemId: z.string(), name: z.string(), boardId: z.string(), boardName: z.string(),
  status: z.object({ name: z.string(), color: z.string() }).nullable(),
});
export type ItemLink = z.infer<typeof ItemLinkSchema>;
export const DocSchema = DocSummarySchema.extend({
  body: z.string(), updatedByName: z.string().nullable(), path: z.array(z.object({ id: z.string(), name: z.string() })),
  links: z.array(ItemLinkSchema),
});

export const toDocSummary = (r: DocRow) => ({
  id: r.id, workspaceId: r.workspaceId, folderId: r.folderId, title: r.title, createdBy: r.createdBy, updatedBy: r.updatedBy,
  createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
});

export async function loadDoc(ctx: ActionContext, docId: string): Promise<DocRow> {
  const [row] = await ctx.tx.select().from(docs).where(and(ctx.own(docs), eq(docs.id, docId), isNull(docs.deletedAt)));
  if (!row) throw notFound("Doc");
  return row;
}

/**
 * Every doc id newly put in a Doc cell must be a live doc of this account; another account's id is not_found. Ids the
 * cell already holds (current) pass, so a doc deleted since doesn't block other changes to the cell.
 */
export async function checkDocIds(
  ctx: ActionContext, cols: { id: string; type: string }[], values: Record<string, unknown>, current: Record<string, unknown> = {},
): Promise<void> {
  const ids = new Set<string>();
  for (const col of cols) {
    if (col.type !== "doc" || !Array.isArray(values[col.id])) continue;
    const had = new Set(Array.isArray(current[col.id]) ? (current[col.id] as string[]) : []);
    for (const id of values[col.id] as string[]) if (!had.has(id)) ids.add(id);
  }
  if (ids.size === 0) return;
  const rows = await ctx.tx.select({ id: docs.id }).from(docs)
    .where(and(ctx.own(docs), inArray(docs.id, [...ids]), isNull(docs.deletedAt)));
  if (rows.length !== ids.size) throw notFound("Doc");
}

/** The distinct ids in a board's Doc cells (items and subitems), in no particular order; docs.list sorts by title. */
async function boardDocIds(ctx: ActionContext, boardId: string): Promise<string[]> {
  const docCols = await ctx.tx.select({ id: columns.id }).from(columns)
    .where(and(ctx.own(columns), eq(columns.boardId, boardId), eq(columns.type, "doc")));
  if (docCols.length === 0) return [];
  const rows = await ctx.tx.select({ values: items.values }).from(items)
    .where(and(ctx.own(items), eq(items.boardId, boardId), isNull(items.deletedAt)));
  const ids = new Set<string>();
  for (const row of rows) for (const col of docCols) {
    const v = (row.values as Record<string, unknown>)[col.id];
    if (Array.isArray(v)) for (const id of v) if (typeof id === "string") ids.add(id);
  }
  return [...ids];
}

/** loadDoc with a row lock, so a concurrent update waits for this transaction and then sees its updatedAt. */
async function loadDocForUpdate(ctx: ActionContext, docId: string): Promise<DocRow> {
  const [row] = await ctx.tx.select().from(docs).where(and(ctx.own(docs), eq(docs.id, docId), isNull(docs.deletedAt))).for("update");
  if (!row) throw notFound("Doc");
  return row;
}

const ITEM_URI = /tuesday:\/\/item\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

/** Item ids linked from markdown as tuesday://item/{id}, first appearance first, without repeats. */
export function itemIdsIn(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(ITEM_URI)].map((m) => m[1]!.toLowerCase()))].slice(0, MAX_LINKS);
}

/** Name, board and status (the first status column of its scope) of each live item, in the order asked. */
export async function resolveItemLinks(ctx: ActionContext, itemIds: string[]): Promise<ItemLink[]> {
  if (itemIds.length === 0) return [];
  const rows = await ctx.tx.select({ item: items, boardName: boards.name }).from(items)
    .innerJoin(boards, eq(boards.id, items.boardId))
    .where(and(ctx.own(items), ctx.own(boards), inArray(items.id, itemIds), isNull(items.deletedAt), isNull(boards.deletedAt)));
  const boardIds = [...new Set(rows.map((r) => r.item.boardId))];
  const statusCols = boardIds.length
    ? await ctx.tx.select().from(columns)
      .where(and(ctx.own(columns), inArray(columns.boardId, boardIds), eq(columns.type, "status"))).orderBy(asc(columns.position))
    : [];
  const byId = new Map(rows.map((r) => [r.item.id, r]));
  return itemIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const scope = row.item.parentId ? "subitem" : "item";
    const col = statusCols.find((c) => c.boardId === row.item.boardId && c.scope === scope);
    const labels = (col?.settings.labels ?? []) as { id: string; name: string; color: string }[];
    const label = col ? labels.find((l) => l.id === row.item.values[col.id]) : undefined;
    return [{
      itemId: row.item.id, name: row.item.name, boardId: row.item.boardId, boardName: row.boardName,
      status: label ? { name: label.name, color: label.color } : null,
    }];
  });
}

async function docDetail(ctx: ActionContext, row: DocRow) {
  const [editor] = row.updatedBy ? await ctx.tx.select({ name: user.name }).from(user).where(eq(user.id, row.updatedBy)) : [];
  const path = row.folderId ? await folderPath(ctx, await loadFolder(ctx, row.folderId)) : [];
  return { ...toDocSummary(row), body: row.body, updatedByName: editor?.name ?? null, path, links: await resolveItemLinks(ctx, itemIdsIn(row.body)) };
}

export const docsCreate = defineAction({
  name: "docs.create",
  description: "Create a markdown doc in a workspace, at the root or in folderId. Link items in the body with tuesday://item/{itemId}.",
  input: z.object({ workspaceId: Id, folderId: Id.optional(), title: z.string().trim().min(1).max(200), body: z.string().max(MAX_BODY).optional() }),
  output: DocSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const ws = await loadWorkspace(ctx, input.workspaceId);
    let folderId: string | null = null;
    if (input.folderId) {
      const folder = await loadFolder(ctx, input.folderId);
      if (folder.workspaceId !== ws.id) throw invalid("folderId must be a folder in the same workspace");
      folderId = folder.id;
    }
    const [row] = await ctx.tx.insert(docs).values({
      accountId: ctx.accountId, workspaceId: ws.id, folderId, title: input.title, body: input.body ?? "",
      createdBy: ctx.actor.userId, updatedBy: ctx.actor.userId,
    }).returning();
    await ctx.log({ action: "docs.create", targetType: "doc", targetId: row!.id, after: { title: row!.title, folderId } });
    ctx.emit("doc.created", { docId: row!.id, workspaceId: ws.id });
    return docDetail(ctx, row!);
  },
});

export const docsGet = defineAction({
  name: "docs.get",
  description: "Get a doc: title, markdown body, folder path, who changed it last and when, and the items it links to.",
  input: z.object({ docId: Id }),
  output: DocSchema,
  kind: "read",
  role: "member",
  async run(ctx, input) {
    return docDetail(ctx, await loadDoc(ctx, input.docId));
  },
});

export const docsList = defineAction({
  name: "docs.list",
  description: "List docs by workspace (every doc in it, any folder), by folder (only that folder's docs) or by board (the docs in its Doc columns), sorted by title. query searches titles; query alone searches every workspace in the team and returns the 20 most recently changed matches.",
  input: z.object({
    workspaceId: Id.optional(), folderId: Id.optional(), boardId: Id.optional(), query: z.string().trim().min(1).max(200).optional(),
    limit: z.number().int().min(1).max(500).default(500),
  }).refine((i) => {
    const scopes = (i.workspaceId ? 1 : 0) + (i.folderId ? 1 : 0) + (i.boardId ? 1 : 0);
    return scopes === 1 || (scopes === 0 && i.query !== undefined);
  }, { message: "Pass one of workspaceId, folderId or boardId, or query alone" }),
  output: z.object({ docs: z.array(DocSummarySchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const pattern = input.query ? `%${input.query.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const titled = pattern ? ilike(docs.title, pattern) : undefined;
    if (!input.workspaceId && !input.folderId && !input.boardId) {
      const rows = await ctx.tx.select().from(docs).where(and(ctx.own(docs), isNull(docs.deletedAt), titled))
        .orderBy(desc(docs.updatedAt)).limit(Math.min(input.limit, 20));
      return { docs: rows.map(toDocSummary) };
    }
    let where;
    if (input.boardId) {
      const ids = await boardDocIds(ctx, (await loadBoard(ctx, input.boardId)).id);
      if (ids.length === 0) return { docs: [] };
      where = inArray(docs.id, ids);
    } else if (input.folderId) {
      where = eq(docs.folderId, (await loadFolder(ctx, input.folderId)).id);
    } else {
      where = eq(docs.workspaceId, (await loadWorkspace(ctx, input.workspaceId!)).id);
    }
    const rows = await ctx.tx.select().from(docs)
      .where(and(ctx.own(docs), where, isNull(docs.deletedAt), titled))
      .orderBy(asc(docs.title)).limit(input.limit);
    return { docs: rows.map(toDocSummary) };
  },
});

export const docsUpdate = defineAction({
  name: "docs.update",
  description: "Change a doc's title and/or markdown body. Pass expectedUpdatedAt (the updatedAt you read) to fail with conflict if someone changed it since; leave it out to overwrite.",
  input: z.object({
    docId: Id, title: z.string().trim().min(1).max(200).optional(), body: z.string().max(MAX_BODY).optional(),
    expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
  }).refine((i) => i.title !== undefined || i.body !== undefined, { message: "Pass title or body" }),
  output: DocSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const before = await loadDocForUpdate(ctx, input.docId);
    if (input.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== before.updatedAt.getTime()) {
      throw conflict("This doc changed since you opened it");
    }
    // Strictly later than the stored time, so two saves within one millisecond still differ.
    const now = new Date(Math.max(Date.now(), before.updatedAt.getTime() + 1));
    const [row] = await ctx.tx.update(docs)
      .set({ title: input.title ?? before.title, body: input.body ?? before.body, updatedBy: ctx.actor.userId, updatedAt: now })
      .where(and(ctx.own(docs), eq(docs.id, before.id))).returning();
    // Bodies can be large and saves frequent: the log keeps the title and whether the body changed.
    await ctx.log({
      action: "docs.update", targetType: "doc", targetId: before.id,
      before: { title: before.title }, after: { title: row!.title, bodyChanged: input.body !== undefined && input.body !== before.body },
    });
    ctx.emit("doc.updated", { docId: before.id, workspaceId: before.workspaceId });
    return docDetail(ctx, row!);
  },
});

export const docsDelete = defineAction({
  name: "docs.delete",
  description: "Delete a doc. activity.undo restores it. Ask the user to confirm first.",
  input: z.object({ docId: Id }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const doc = await loadDoc(ctx, input.docId);
    await ctx.tx.update(docs).set({ deletedAt: new Date() }).where(and(ctx.own(docs), eq(docs.id, doc.id)));
    await ctx.log({ action: "docs.delete", targetType: "doc", targetId: doc.id, before: { deletedAt: null }, after: { deletedAt: "now" } });
    ctx.emit("doc.deleted", { docId: doc.id, workspaceId: doc.workspaceId });
    return { deleted: true as const };
  },
});

export const docsLinks = defineAction({
  name: "docs.links",
  description: "Look up items for tuesday://item/{id} links: name, board and status. Ids that don't exist (or were deleted) are left out.",
  input: z.object({ itemIds: z.array(Id).max(MAX_LINKS) }),
  output: z.object({ links: z.array(ItemLinkSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    return { links: await resolveItemLinks(ctx, [...new Set(input.itemIds.map((id) => id.toLowerCase()))]) };
  },
});

/** Undo of docs.delete. A doc whose folder is gone comes back at the workspace root. */
export async function restoreDoc(ctx: ActionContext, docId: string): Promise<boolean> {
  const [row] = await ctx.tx.select().from(docs).where(and(ctx.own(docs), eq(docs.id, docId), isNotNull(docs.deletedAt)));
  if (!row) return false;
  let folderId = row.folderId;
  if (folderId) {
    const [folder] = await ctx.tx.select({ id: folders.id }).from(folders).where(and(ctx.own(folders), eq(folders.id, folderId), isNull(folders.deletedAt)));
    if (!folder) folderId = null;
  }
  await ctx.tx.update(docs).set({ deletedAt: null, folderId }).where(and(ctx.own(docs), eq(docs.id, docId)));
  return true;
}
