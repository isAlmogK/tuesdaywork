import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, max } from "drizzle-orm";
import { nextPosition } from "../actions/folders.ts";
import { listMembers } from "../actions/members.ts";
import { type ColumnType, parseSettings } from "../columns/types.ts";
import { splitTimestamps, validateValues } from "../columns/validate.ts";
import { boards, columns, groups, items } from "../db/schema/work.ts";
import { TuesdayError } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { type AppendPlan, type CheckedBoard, type CheckedColumn, type CheckedItem, type CheckedRow, IMPORT_LIMITS } from "./description.ts";

export const STEP_ROWS = IMPORT_LIMITS.stepRows;
/** Subitems per insert statement, so one item with thousands of subitems isn't one huge statement. */
const INSERT_CHUNK = 500;
type ColumnRow = typeof columns.$inferSelect;

/** A row the engine couldn't create, with its path in the description (items[3], items[3].subitems[1]). */
export class RowError extends Error {
  constructor(readonly path: string, message: string) {
    super(message);
    this.name = "RowError";
  }
}

export interface ImportFailure { path: string; message: string }
export interface RowsResult { next: number; created: { items: number; subitems: number }; unmatched: string[]; failure: ImportFailure | null }

/** A new column's settings. Labels get fresh ids; a status label named Done is the done label. */
export function columnSettings(col: CheckedColumn): Record<string, unknown> {
  const labels = col.labels.map((l) => ({ id: randomUUID(), name: l.name, color: l.color }));
  switch (col.type) {
    case "status": {
      const done = labels.find((l) => l.name.toLowerCase() === "done");
      return parseSettings("status", { labels, ...(done ? { doneLabelIds: [done.id] } : {}) });
    }
    case "priority":
      return parseSettings("priority", { labels });
    case "dropdown":
      return parseSettings("dropdown", { options: labels });
    case "rating":
      return parseSettings("rating", { max: col.max ?? 5 });
    default:
      return parseSettings(col.type, col.readOnly ? { readOnly: true, importedType: col.importedType } : undefined);
  }
}

/** The board, its groups (in order) and its item and subitem columns. Returns the board id. */
export async function createStructure(ctx: ActionContext, board: CheckedBoard): Promise<string> {
  const [row] = await ctx.tx.insert(boards).values({
    accountId: ctx.accountId, workspaceId: board.workspaceId, name: board.name, position: await nextPosition(ctx, board.workspaceId, null),
  }).returning({ id: boards.id });
  const boardId = row!.id;
  await ctx.tx.insert(groups).values(board.groups.map((g, i) => ({ accountId: ctx.accountId, boardId, name: g.name, color: g.color, position: i + 1 })));
  const cols = [
    ...board.columns.map((c, i) => ({ c, scope: "item" as const, position: i + 1 })),
    ...board.subitemColumns.map((c, i) => ({ c, scope: "subitem" as const, position: i + 1 })),
  ];
  if (cols.length) {
    await ctx.tx.insert(columns).values(cols.map(({ c, scope, position }) => ({
      accountId: ctx.accountId, boardId, scope, type: c.type, title: c.title, position, settings: columnSettings(c),
    })));
  }
  return boardId;
}

/**
 * The first step of an append: adds the groups (at the end) and labels the board still lacks, by name, so a plan checked
 * before another chunk ran adds nothing twice. Existing labels keep their ids and done labels. Returns the groups added.
 */
export async function prepareAppend(ctx: ActionContext, plan: AppendPlan): Promise<{ groups: number }> {
  const groupRows = await ctx.tx.select().from(groups).where(and(ctx.own(groups), eq(groups.boardId, plan.boardId))).orderBy(asc(groups.position));
  const have = new Set(groupRows.map((g) => g.name.toLowerCase()));
  const newGroups = plan.groups.filter((g) => !have.has(g.name.toLowerCase()));
  const top = groupRows.reduce((n, g) => Math.max(n, g.position), 0);
  if (newGroups.length) {
    await ctx.tx.insert(groups).values(newGroups.map((g, i) => ({ accountId: ctx.accountId, boardId: plan.boardId, name: g.name, color: g.color, position: top + i + 1 })));
  }
  const colRows = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, plan.boardId))).orderBy(asc(columns.position));
  for (const want of plan.labels) {
    const col = colRows.find((c) => c.scope === want.scope && c.title.toLowerCase() === want.title.toLowerCase());
    // A column removed since the preview: the rows that use it fail with their path.
    if (!col) continue;
    const field = col.type === "dropdown" ? "options" : "labels";
    const stored = (col.settings[field] ?? []) as { id: string; name: string; color: string }[];
    const known = new Set(stored.map((l) => l.name.toLowerCase()));
    const fresh = want.labels.filter((l) => !known.has(l.name.toLowerCase())).map((l) => ({ id: randomUUID(), name: l.name, color: l.color }));
    if (!fresh.length) continue;
    // As on a new board, a status label named Done counts as done, unless the column has a done setting ([] means none).
    const unset = col.settings.doneLabelIds === undefined && !col.settings.doneLabelId;
    const done = col.type === "status" && unset ? fresh.find((l) => l.name.toLowerCase() === "done") : undefined;
    const settings = parseSettings(col.type as ColumnType, { [field]: [...stored, ...fresh], ...(done ? { doneLabelIds: [done.id] } : {}) }, col.settings);
    await ctx.tx.update(columns).set({ settings }).where(and(ctx.own(columns), eq(columns.id, col.id)));
  }
  return { groups: newGroups.length };
}

interface Lookup {
  groups: Map<string, string>;
  item: Map<string, ColumnRow>;
  subitem: Map<string, ColumnRow>;
  emails: Map<string, string>;
  memberIds: Set<string>;
  unmatched: Set<string>;
}

/** Lower-case name to row; rows come in position order, and the first of a repeated name wins. */
function firstByName<T>(rows: T[], name: (r: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const r of rows) if (!out.has(name(r).toLowerCase())) out.set(name(r).toLowerCase(), r);
  return out;
}
const byTitle = (cols: ColumnRow[]) => firstByName(cols, (c) => c.title);

function labelId(col: ColumnRow, name: string, at: string): string {
  const labels = ((col.type === "dropdown" ? col.settings.options : col.settings.labels) ?? []) as { id: string; name: string }[];
  const hit = labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (!hit) throw new RowError(at, `"${name}" is not a label of ${col.title} any more`);
  return hit.id;
}

/** A checked plain value as the Tuesday value for this column. undefined leaves the cell empty. */
function tuesdayValue(col: ColumnRow, value: unknown, lookup: Lookup, at: string): unknown {
  switch (col.type) {
    case "status":
    case "priority":
      return labelId(col, value as string, at);
    case "dropdown":
      return (value as string[]).map((name) => labelId(col, name, at));
    case "people": {
      const ids = (value as string[]).flatMap((email) => {
        const id = lookup.emails.get(email.toLowerCase());
        if (!id) lookup.unmatched.add(email);
        return id ? [id] : [];
      });
      return ids.length ? [...new Set(ids)] : undefined;
    }
    case "date":
      return { date: value as string };
    default:
      return value;
  }
}

/** A row's values for items.values, and the created_at / updated_at its Created / Last updated cells set. */
function tuesdayValues(cols: Map<string, ColumnRow>, row: CheckedRow, lookup: Lookup, at: string): { values: Record<string, unknown>; createdAt?: Date; updatedAt?: Date } {
  const out: Record<string, unknown> = {};
  for (const [title, value] of Object.entries(row.values)) {
    const col = cols.get(title.toLowerCase());
    if (!col) throw new RowError(at, `Column "${title}" is missing on the board`);
    const v = tuesdayValue(col, value, lookup, `${at}.values.${title}`);
    if (v !== undefined) out[col.id] = v;
  }
  try {
    // The checker already checked these; this keeps whatever lands in items.values a valid Tuesday value.
    const list = [...cols.values()];
    return splitTimestamps(list, validateValues(list, out, lookup.memberIds, { allowReadOnly: true, allowTimestamps: true })) as { values: Record<string, unknown>; createdAt?: Date; updatedAt?: Date };
  } catch (err) {
    throw new RowError(at, err instanceof Error ? err.message : String(err));
  }
}

async function insertItem(ctx: ActionContext, boardId: string, index: number, position: number, item: CheckedItem, lookup: Lookup): Promise<void> {
  const at = `items[${index}]`;
  const groupId = lookup.groups.get(item.group.toLowerCase());
  if (!groupId) throw new RowError(at, `Group "${item.group}" is missing on the board`);
  const [row] = await ctx.tx.insert(items).values({
    accountId: ctx.accountId, boardId, groupId, parentId: null, name: item.name, position,
    ...tuesdayValues(lookup.item, item, lookup, at), createdBy: ctx.actor.userId,
  }).returning({ id: items.id });
  for (let start = 0; start < item.subitems.length; start += INSERT_CHUNK) {
    await ctx.tx.insert(items).values(item.subitems.slice(start, start + INSERT_CHUNK).map((sub, k) => {
      const j = start + k;
      return {
        accountId: ctx.accountId, boardId, groupId, parentId: row!.id, name: sub.name, position: j + 1,
        ...tuesdayValues(lookup.subitem, sub, lookup, `${at}.subitems[${j}]`), createdBy: ctx.actor.userId,
      };
    }));
  }
}

/**
 * What to log for an unexpected error: its code and message only. Drizzle wraps database errors in one whose message
 * lists the query's parameters (cell values), so the database error underneath is used instead.
 */
export function errorSummary(err: unknown): { code?: string; message: string } {
  const inner = err instanceof Error && err.cause instanceof Error ? err.cause : err;
  const code = (inner as { code?: unknown } | null)?.code;
  return { ...(typeof code === "string" ? { code } : {}), message: inner instanceof Error ? inner.message : "Unknown error" };
}

export function failureOf(err: unknown, path: string): ImportFailure {
  if (err instanceof RowError) return { path: err.path, message: err.message };
  if (err instanceof TuesdayError) return { path, message: err.message };
  console.error("[tuesday] import row failed", errorSummary(err));
  return { path, message: "Tuesday couldn't save this row" };
}

/**
 * Creates whole items from `from` until about STEP_ROWS rows. Each item and its subitems is one savepoint. Items go after
 * the board's top-level items: a new board's get positions 1, 2, 3...; an append's follow the items already there.
 */
export async function createRows(ctx: ActionContext, board: CheckedBoard, boardId: string, from: number): Promise<RowsResult> {
  const groupRows = await ctx.tx.select().from(groups).where(and(ctx.own(groups), eq(groups.boardId, boardId))).orderBy(asc(groups.position));
  const colRows = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId))).orderBy(asc(columns.position));
  const [{ top } = { top: 0 }] = await ctx.tx.select({ top: max(items.position) }).from(items)
    .where(and(ctx.own(items), eq(items.boardId, boardId), isNull(items.parentId)));
  const base = top ?? 0;
  const members = await listMembers(ctx);
  const lookup: Lookup = {
    groups: new Map([...firstByName(groupRows, (g) => g.name)].map(([name, g]) => [name, g.id])),
    item: byTitle(colRows.filter((c) => c.scope === "item")),
    subitem: byTitle(colRows.filter((c) => c.scope === "subitem")),
    emails: new Map(members.map((m) => [m.email.toLowerCase(), m.userId])),
    memberIds: new Set(members.map((m) => m.userId)),
    unmatched: new Set(),
  };
  const created = { items: 0, subitems: 0 };
  let i = from;
  let rows = 0;
  while (i < board.items.length && rows < STEP_ROWS) {
    const item = board.items[i]!;
    try {
      await ctx.tx.transaction((tx) => insertItem({ ...ctx, tx }, boardId, i, base + (i - from) + 1, item, lookup));
    } catch (err) {
      return { next: i, created, unmatched: [...lookup.unmatched].sort(), failure: failureOf(err, `items[${i}]`) };
    }
    created.items += 1;
    created.subitems += item.subitems.length;
    rows += 1 + item.subitems.length;
    i += 1;
  }
  return { next: i, created, unmatched: [...lookup.unmatched].sort(), failure: null };
}
