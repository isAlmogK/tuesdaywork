import { and, asc, count, desc, eq, ilike, inArray, isNull, max } from "drizzle-orm";
import { z } from "zod";
import { splitTimestamps, validateValues } from "../columns/validate.ts";
import { boards, columns, comments, groups, items } from "../db/schema/work.ts";
import { emitSubitemsDone } from "../automations/subitems.ts";
import { labels, statusColumnOf, type ColumnLike } from "../my-work/assignment.ts";
import { notifyAssignments } from "../notify.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext, Via } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";
import { checkDocIds } from "./docs.ts";
import { checkGoalRefs } from "./goals.ts";
import { loadGroup } from "./groups.ts";
import { memberIds } from "./members.ts";

const Id = z.uuid();
const Values = z.record(z.string(), z.unknown());

export const ItemSchema = z.object({
  id: z.string(), boardId: z.string(), groupId: z.string(), parentId: z.string().nullable(), name: z.string(),
  position: z.number(), values: z.record(z.string(), z.unknown()), createdAt: z.string(), updatedAt: z.string(),
  /** Who created the item (null when unknown or the person was removed). */
  createdBy: z.string().nullable(),
  /** How many comments (updates) the item has; a subitem counts its own only. Read-only: derived from comments. */
  commentCount: z.number().int().min(0),
});
export type Item = z.infer<typeof ItemSchema>;

type ItemRow = typeof items.$inferSelect;

export const toItem = (r: ItemRow, commentCount: number): Item => ({
  id: r.id, boardId: r.boardId, groupId: r.groupId, parentId: r.parentId, name: r.name, position: r.position,
  values: r.values, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), createdBy: r.createdBy, commentCount,
});

/** Comment counts per item id from one grouped count. Items without comments are absent (read them as 0). */
export async function commentCounts(ctx: ActionContext, itemIds: string[]): Promise<Map<string, number>> {
  if (itemIds.length === 0) return new Map();
  const rows = await ctx.tx.select({ itemId: comments.itemId, n: count() }).from(comments)
    .where(and(ctx.own(comments), inArray(comments.itemId, itemIds))).groupBy(comments.itemId);
  return new Map(rows.map((r) => [r.itemId, r.n]));
}

/** Item rows as output items, each with its comment count. */
export async function toItems(ctx: ActionContext, rows: ItemRow[]): Promise<Item[]> {
  const counts = await commentCounts(ctx, rows.map((r) => r.id));
  return rows.map((r) => toItem(r, counts.get(r.id) ?? 0));
}

/** One item row as an output item, with its comment count. */
export const toItemWithCount = async (ctx: ActionContext, row: ItemRow): Promise<Item> => (await toItems(ctx, [row]))[0]!;

export async function loadItem(ctx: ActionContext, itemId: string) {
  const [row] = await ctx.tx.select().from(items).where(and(ctx.own(items), eq(items.id, itemId), isNull(items.deletedAt)));
  if (!row) throw notFound("Item");
  if (row.parentId) {
    const [parent] = await ctx.tx.select({ id: items.id }).from(items)
      .where(and(ctx.own(items), eq(items.id, row.parentId), isNull(items.deletedAt)));
    if (!parent) throw notFound("Item");
  }
  await loadBoard(ctx, row.boardId);
  return row;
}

async function columnsFor(ctx: ActionContext, boardId: string, scope: "item" | "subitem") {
  return ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId), eq(columns.scope, scope)));
}

/** Validated values, with Created / Last updated values split out as the item's timestamps. */
async function cleanValues(ctx: ActionContext, boardId: string, isSubitem: boolean, values: Record<string, unknown>, current: Record<string, unknown> = {}) {
  if (Object.keys(values).length === 0) return { values: {} };
  const cols = await columnsFor(ctx, boardId, isSubitem ? "subitem" : "item");
  const cleaned = validateValues(cols, values, await memberIds(ctx), { allowTimestamps: true });
  await checkDocIds(ctx, cols, cleaned, current);
  await checkGoalRefs(ctx, cols, cleaned, current);
  return splitTimestamps(cols, cleaned);
}

/** Who acts without creating anything themselves: a form or a rule runs as the person who made it. */
const UNATTENDED: ReadonlySet<Via> = new Set(["form", "automation", "email"]);

/** The creator, in each People column set to it (defaultToCreator) that the caller said nothing about. */
async function creatorValues(ctx: ActionContext, boardId: string, isSubitem: boolean, given: Record<string, unknown>) {
  if (UNATTENDED.has(ctx.actor.via)) return {};
  const cols = await columnsFor(ctx, boardId, isSubitem ? "subitem" : "item");
  return Object.fromEntries(cols
    .filter((c) => c.type === "people" && c.settings.defaultToCreator === true && !(c.id in given))
    .map((c) => [c.id, [ctx.actor.userId]]));
}

function merge(current: Record<string, unknown>, changes: Record<string, unknown | null>) {
  const next = { ...current };
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  return next;
}

export async function nextPosition(ctx: ActionContext, groupId: string, parentId: string | null) {
  const [{ top } = { top: 0 }] = await ctx.tx.select({ top: max(items.position) }).from(items)
    .where(and(ctx.own(items), eq(items.groupId, groupId), parentId ? eq(items.parentId, parentId) : isNull(items.parentId)));
  return (top ?? 0) + 1;
}

async function applyUpdate(ctx: ActionContext, row: typeof items.$inferSelect, input: { name?: string; values?: Record<string, unknown> }) {
  const { values: cleaned, createdAt, updatedAt } = await cleanValues(ctx, row.boardId, row.parentId !== null, input.values ?? {}, row.values as Record<string, unknown>);
  const nextValues = merge(row.values, cleaned);
  const [updated] = await ctx.tx.update(items)
    .set({ name: input.name ?? row.name, values: nextValues, updatedAt: updatedAt ?? new Date(), ...(createdAt ? { createdAt } : {}) })
    .where(and(ctx.own(items), eq(items.id, row.id))).returning();
  const changed = Object.keys(cleaned);
  // A backfilled Created / Last updated time is logged with the values it came with.
  const times = (r: typeof row) => ({ ...(createdAt ? { createdAt: r.createdAt.toISOString() } : {}), ...(updatedAt ? { updatedAt: r.updatedAt.toISOString() } : {}) });
  const activityId = await ctx.log({ action: "items.update", targetType: "item", targetId: row.id, before: { name: row.name, values: row.values, ...times(row) }, after: { name: updated!.name, values: updated!.values, ...times(updated!) } });
  await notifyAssignments(ctx, { id: row.id, boardId: row.boardId, parentId: row.parentId, name: updated!.name }, row.values, updated!.values);
  // Only columns whose value really changed; null means empty. Automations match column_changed rules on these.
  const changes = Object.fromEntries(changed
    .filter((k) => JSON.stringify(row.values[k] ?? null) !== JSON.stringify(updated!.values[k] ?? null))
    .map((k) => [k, { from: row.values[k] ?? null, to: updated!.values[k] ?? null }]));
  ctx.emit("item.updated", {
    itemId: row.id, boardId: row.boardId, groupId: row.groupId, parentId: row.parentId, changed, changes, activityId,
    nameChanged: input.name !== undefined && input.name !== row.name,
  });
  if (row.parentId && Object.keys(changes).length > 0) {
    await emitSubitemsDone(ctx, { parentId: row.parentId, boardId: row.boardId, before: row.values, activityId });
  }
  return updated!;
}

export const itemsCreate = defineAction({
  name: "items.create",
  description: "Create an item on a board, or a subitem when parentId is given. values is keyed by column id (see boards.get). A People column with defaultToCreator gets you unless you send a value for it (null for nobody).",
  input: z.object({ boardId: Id, groupId: Id.optional(), parentId: Id.optional(), name: z.string().min(1).max(500), values: Values.optional() }),
  output: ItemSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const board = await loadBoard(ctx, input.boardId);
    let groupId: string;
    let parentId: string | null = null;
    if (input.parentId) {
      const parent = await loadItem(ctx, input.parentId);
      if (parent.boardId !== board.id) throw invalid("parentId must be an item on the same board");
      if (parent.parentId) throw invalid("Subitems can only be one level deep");
      parentId = parent.id;
      groupId = parent.groupId;
    } else if (input.groupId) {
      const group = await loadGroup(ctx, input.groupId);
      if (group.boardId !== board.id) throw invalid("groupId must be a group on the same board");
      groupId = group.id;
    } else {
      const [first] = await ctx.tx.select().from(groups).where(and(ctx.own(groups), eq(groups.boardId, board.id))).orderBy(asc(groups.position)).limit(1);
      if (!first) throw invalid("Board has no groups. Create one with groups.create first.");
      groupId = first.id;
    }
    const given = input.values ?? {};
    const { values: cleaned, createdAt, updatedAt } = await cleanValues(ctx, board.id, parentId !== null, given);
    const values = merge(await creatorValues(ctx, board.id, parentId !== null, given), cleaned);
    const [row] = await ctx.tx.insert(items).values({
      accountId: ctx.accountId, boardId: board.id, groupId, parentId, name: input.name,
      position: await nextPosition(ctx, groupId, parentId), values, createdBy: ctx.actor.userId,
      ...(createdAt ? { createdAt } : {}), ...(updatedAt ? { updatedAt } : {}),
    }).returning();
    await ctx.log({ action: "items.create", targetType: "item", targetId: row!.id, after: { name: row!.name, values } });
    await notifyAssignments(ctx, { id: row!.id, boardId: board.id, parentId, name: row!.name }, {}, values);
    ctx.emit("item.created", { itemId: row!.id, boardId: board.id, groupId, parentId, ...(ctx.actor.formId ? { formId: ctx.actor.formId } : {}) });
    return toItem(row!, 0); // a new item has no comments yet
  },
});

export const itemsGet = defineAction({
  name: "items.get",
  description: "Get one item with its subitems.",
  input: z.object({ itemId: Id }),
  output: ItemSchema.extend({ subitems: z.array(ItemSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const row = await loadItem(ctx, input.itemId);
    const subs = await ctx.tx.select().from(items)
      .where(and(ctx.own(items), eq(items.parentId, row.id), isNull(items.deletedAt))).orderBy(asc(items.position));
    const [out, ...subitems] = await toItems(ctx, [row, ...subs]);
    return { ...out!, subitems };
  },
});

export const itemsList = defineAction({
  name: "items.list",
  description: "List a board's items (optionally one group), sorted by group then position. Set includeSubitems to include subitems.",
  input: z.object({ boardId: Id, groupId: Id.optional(), includeSubitems: z.boolean().default(false) }),
  output: z.object({ items: z.array(ItemSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    await loadBoard(ctx, input.boardId);
    const rows = await ctx.tx.select({ item: items }).from(items)
      .innerJoin(groups, eq(groups.id, items.groupId))
      .where(and(
        ctx.own(items), eq(items.boardId, input.boardId), isNull(items.deletedAt),
        input.groupId ? eq(items.groupId, input.groupId) : undefined,
        input.includeSubitems ? undefined : isNull(items.parentId),
      ))
      .orderBy(asc(groups.position), asc(items.position));
    return { items: await toItems(ctx, rows.map((r) => r.item)) };
  },
});

const StatusLabelSchema = z.object({ name: z.string(), color: z.string() });

export const itemsSearch = defineAction({
  name: "items.search",
  description: "Find items by name (case-insensitive), across all boards or one board. " +
    "Each result carries its board's name and its status label. order: oldest (default, by creation) or recent (last changed first).",
  input: z.object({
    query: z.string().min(1).max(200), boardId: Id.optional(), limit: z.number().int().min(1).max(200).default(50),
    order: z.enum(["oldest", "recent"]).default("oldest"),
  }),
  output: z.object({ items: z.array(ItemSchema.extend({ boardName: z.string(), status: StatusLabelSchema.nullable() })) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    if (input.boardId) await loadBoard(ctx, input.boardId);
    const pattern = `%${input.query.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const rows = await ctx.tx.select({ item: items, boardName: boards.name }).from(items)
      .innerJoin(boards, eq(boards.id, items.boardId))
      .where(and(
        ctx.own(items), ctx.own(boards), isNull(items.deletedAt), isNull(boards.deletedAt), ilike(items.name, pattern),
        input.boardId ? eq(items.boardId, input.boardId) : undefined,
      ))
      .orderBy(input.order === "recent" ? desc(items.updatedAt) : asc(items.createdAt)).limit(input.limit);
    const boardIds = [...new Set(rows.map((r) => r.item.boardId))];
    const cols = boardIds.length
      ? await ctx.tx.select().from(columns).where(and(ctx.own(columns), inArray(columns.boardId, boardIds)))
      : [];
    // A subitem reads the board's subitem columns, as the board shows it; the first status column not titled "Priority".
    const statusCol = new Map<string, ColumnLike | undefined>();
    for (const boardId of boardIds) {
      for (const scope of ["item", "subitem"] as const) {
        statusCol.set(`${boardId}:${scope}`, statusColumnOf(cols.filter((c) => c.boardId === boardId && c.scope === scope)));
      }
    }
    const statusOf = (r: ItemRow): z.infer<typeof StatusLabelSchema> | null => {
      const col = statusCol.get(`${r.boardId}:${r.parentId ? "subitem" : "item"}`);
      const v = col ? r.values[col.id] : undefined;
      const label = typeof v === "string" ? labels(col!).find((l) => l.id === v) : undefined;
      return label ? { name: label.name, color: label.color } : null;
    };
    const out = await toItems(ctx, rows.map((r) => r.item));
    return { items: out.map((item, i) => ({ ...item, boardName: rows[i]!.boardName, status: statusOf(rows[i]!.item) })) };
  },
});

export const itemsUpdate = defineAction({
  name: "items.update",
  description: "Rename an item and/or set column values. values is keyed by column id; null clears a value. Status uses the label id. " +
    "A value for a created or last_updated column (an ISO date-time, YYYY-MM-DD HH:MM:SS UTC or YYYY-MM-DD) sets the " +
    "item's creation or last-change time instead, for example to keep the times of items migrated from another tool. " +
    "A Goal cell's value is how the goal is measured (see columns.create); goals.progress reads its progress.",
  input: z.object({ itemId: Id, name: z.string().min(1).max(500).optional(), values: Values.optional() }),
  output: ItemSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    return toItemWithCount(ctx, await applyUpdate(ctx, await loadItem(ctx, input.itemId), input));
  },
});

export const itemsBulkUpdate = defineAction({
  name: "items.bulkUpdate",
  description: "Set the same column values on many items (up to 500). Ask the user to confirm when more than 20 items change.",
  input: z.object({ itemIds: z.array(Id).min(1).max(500), values: Values }),
  output: z.object({ items: z.array(ItemSchema) }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const rows = await ctx.tx.select().from(items).where(and(ctx.own(items), inArray(items.id, input.itemIds), isNull(items.deletedAt)));
    if (rows.length !== new Set(input.itemIds).size) throw notFound("One or more items");
    for (const boardId of new Set(rows.map((r) => r.boardId))) await loadBoard(ctx, boardId);
    const updated = [];
    for (const row of rows) updated.push(await applyUpdate(ctx, row, { values: input.values }));
    return { items: await toItems(ctx, updated) };
  },
});

/**
 * Live item rows for many ids, in the order given (duplicates dropped), each checked as loadItem checks one: the
 * row, a subitem's parent and the board must be live and this account's. Any miss is not_found for the whole call.
 */
async function loadRows(ctx: ActionContext, itemIds: string[]): Promise<ItemRow[]> {
  const ids = [...new Set(itemIds)];
  const rows = await ctx.tx.select().from(items).where(and(ctx.own(items), inArray(items.id, ids), isNull(items.deletedAt)));
  if (rows.length !== ids.length) throw notFound("One or more items");
  const parentIds = [...new Set(rows.flatMap((r) => (r.parentId ? [r.parentId] : [])))];
  if (parentIds.length) {
    const parents = await ctx.tx.select({ id: items.id }).from(items)
      .where(and(ctx.own(items), inArray(items.id, parentIds), isNull(items.deletedAt)));
    if (parents.length !== parentIds.length) throw notFound("One or more items");
  }
  for (const boardId of new Set(rows.map((r) => r.boardId))) await loadBoard(ctx, boardId);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)!);
}

/** Moves one checked row: its subitems follow it to the group. Logs items.move (undoable) and emits item.moved. */
async function moveRow(ctx: ActionContext, row: ItemRow, to: { groupId: string; position: number }): Promise<ItemRow> {
  const { groupId, position } = to;
  const [updated] = await ctx.tx.update(items).set({ groupId, position, updatedAt: new Date() }).where(and(ctx.own(items), eq(items.id, row.id))).returning();
  if (groupId !== row.groupId) {
    await ctx.tx.update(items).set({ groupId }).where(and(ctx.own(items), eq(items.parentId, row.id)));
  }
  const activityId = await ctx.log({ action: "items.move", targetType: "item", targetId: row.id, before: { groupId: row.groupId, position: row.position }, after: { groupId, position } });
  ctx.emit("item.moved", { itemId: row.id, boardId: row.boardId, fromGroupId: row.groupId, toGroupId: groupId, activityId });
  return updated!;
}

/** Deletes one checked row and its live subitems. Logs items.delete (undo restores both) and emits item.deleted. */
async function deleteRow(ctx: ActionContext, row: ItemRow): Promise<void> {
  const now = new Date();
  await ctx.tx.update(items).set({ deletedAt: now }).where(and(ctx.own(items), eq(items.id, row.id)));
  const subs = await ctx.tx.update(items).set({ deletedAt: now })
    .where(and(ctx.own(items), eq(items.parentId, row.id), isNull(items.deletedAt))).returning({ id: items.id });
  const subitemIds = subs.map((s) => s.id);
  const activityId = await ctx.log({ action: "items.delete", targetType: "item", targetId: row.id, before: { deletedAt: null }, after: { deletedAt: "now", subitemIds } });
  ctx.emit("item.deleted", { itemId: row.id, boardId: row.boardId });
  if (row.parentId) await emitSubitemsDone(ctx, { parentId: row.parentId, boardId: row.boardId, before: row.values, activityId });
}

export const itemsMove = defineAction({
  name: "items.move",
  description: "Move an item to another group on the same board and/or a new position.",
  input: z.object({ itemId: Id, groupId: Id.optional(), position: z.number().optional() }),
  output: ItemSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const row = await loadItem(ctx, input.itemId);
    if (row.parentId && input.groupId) throw invalid("Subitems move with their parent item");
    let groupId = row.groupId;
    if (input.groupId) {
      const group = await loadGroup(ctx, input.groupId);
      if (group.boardId !== row.boardId) throw invalid("Items can only move within their board in v1");
      groupId = group.id;
    }
    const position = input.position ?? (groupId === row.groupId ? row.position : await nextPosition(ctx, groupId, row.parentId));
    return toItemWithCount(ctx, await moveRow(ctx, row, { groupId, position }));
  },
});

export const itemsBulkMove = defineAction({
  name: "items.bulkMove",
  description: "Move many items (up to 500) to a group on their board, after its existing items. Ask the user to confirm when more than 20 items move.",
  input: z.object({ itemIds: z.array(Id).min(1).max(500), groupId: Id }),
  output: z.object({ items: z.array(ItemSchema) }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    // Everything is checked before anything moves, so a call moves every item or none.
    const rows = await loadRows(ctx, input.itemIds);
    if (rows.some((r) => r.parentId)) throw invalid("Subitems move with their parent item");
    const boardIds = new Set(rows.map((r) => r.boardId));
    if (boardIds.size > 1) throw invalid("Move items from one board at a time");
    const group = await loadGroup(ctx, input.groupId);
    if (!boardIds.has(group.boardId)) throw invalid("Items can only move within their board in v1");
    const start = await nextPosition(ctx, group.id, null);
    const moved: ItemRow[] = [];
    for (const [i, row] of rows.entries()) moved.push(await moveRow(ctx, row, { groupId: group.id, position: start + i }));
    return { items: await toItems(ctx, moved) };
  },
});

export const itemsDelete = defineAction({
  name: "items.delete",
  description: "Delete an item and its subitems. activity.undo restores the item and the subitems deleted with it. Ask the user to confirm first.",
  input: z.object({ itemId: Id }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    await deleteRow(ctx, await loadItem(ctx, input.itemId));
    return { deleted: true as const };
  },
});

export const itemsBulkDelete = defineAction({
  name: "items.bulkDelete",
  description: "Delete many items (up to 500) and their subitems. activity.undo restores each one. Ask the user to confirm first.",
  input: z.object({ itemIds: z.array(Id).min(1).max(500) }),
  output: z.object({ deleted: z.number().int() }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const rows = await loadRows(ctx, input.itemIds);
    // A subitem listed with its parent is deleted with the parent (one entry, whose undo restores both).
    const ids = new Set(rows.map((r) => r.id));
    for (const row of rows) if (!row.parentId || !ids.has(row.parentId)) await deleteRow(ctx, row);
    return { deleted: rows.length };
  },
});
