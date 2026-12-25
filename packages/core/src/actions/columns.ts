import { and, eq, max } from "drizzle-orm";
import { z } from "zod";
import { checkFormula, checkRollup } from "../computed/index.ts";
import { COLUMN_TYPES, isColumnType, parseSettings } from "../columns/types.ts";
import { columns } from "../db/schema/work.ts";
import { dropColumnFromDrafts, syncLabelsFromColumn } from "../forms/drafts.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { ColumnSchema, loadBoard, toColumn } from "./boards.ts";

const Id = z.uuid();
export type ColumnRow = typeof columns.$inferSelect;
export interface NewColumn { scope: "item" | "subitem"; type: string; title: string; settings?: Record<string, unknown> }

async function loadColumn(ctx: ActionContext, columnId: string) {
  const [row] = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.id, columnId)));
  if (!row) throw notFound("Column");
  await loadBoard(ctx, row.boardId);
  return row;
}

/** Create: the input over the type's defaults. Update: the input over the column's stored settings. */
function settingsFor(type: string, settings: unknown, stored?: Record<string, unknown>) {
  if (!isColumnType(type)) throw invalid(`Unknown column type ${type}. Valid types: ${COLUMN_TYPES.join(", ")}`);
  try {
    return parseSettings(type, settings, stored);
  } catch (err) {
    throw invalid(`Invalid settings for a ${type} column`, err);
  }
}

/**
 * Rollup and Formula settings that depend on the board's other columns: a rollup's source is a subitem column of this
 * board and its function fits it; a formula's references name columns of its scope (stored as ids) with no cycle.
 * On an update, only when the input changes those keys: the board sends every key back with a width change, and that
 * never fails on a deleted source.
 */
async function checkComputed(
  ctx: ActionContext, boardId: string, scope: string, type: string, settings: Record<string, unknown>,
  input: Record<string, unknown> | undefined, before?: { id: string; settings: Record<string, unknown> },
): Promise<Record<string, unknown>> {
  const columnId = before?.id;
  const touched = (...keys: string[]) => !before
    || keys.some((k) => input !== undefined && k in input && JSON.stringify(input[k]) !== JSON.stringify(before.settings[k]));
  if (type === "rollup" && scope !== "item") throw invalid("A rollup is an item column: it sums up each item's subitems");
  if (!(type === "rollup" && touched("sourceColumnId", "function")) && !(type === "formula" && touched("expression"))) return settings;
  const board = (await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId))))
    .map((c) => ({ id: c.id, type: c.type, title: c.title, scope: c.scope, settings: c.settings }));
  if (type === "rollup") {
    const error = checkRollup(settings, board);
    if (error) throw invalid(`Rollup: ${error}`);
    return settings;
  }
  const checked = checkFormula(String(settings.expression ?? ""), { id: columnId, scope }, board);
  if (!checked.ok) throw invalid(`Formula: ${checked.error}`);
  return { ...settings, expression: checked.expression };
}

/** columns.create's work, shared with forms.addQuestion: checks the type and settings, adds the column last, logs and emits. The caller loads the board. */
export async function createColumn(ctx: ActionContext, boardId: string, input: NewColumn): Promise<ColumnRow> {
  const settings = await checkComputed(ctx, boardId, input.scope, input.type, settingsFor(input.type, input.settings), input.settings);
  const [{ top } = { top: 0 }] = await ctx.tx.select({ top: max(columns.position) }).from(columns)
    .where(and(ctx.own(columns), eq(columns.boardId, boardId), eq(columns.scope, input.scope)));
  const [row] = await ctx.tx.insert(columns)
    .values({ accountId: ctx.accountId, boardId, scope: input.scope, type: input.type, title: input.title, settings, position: (top ?? 0) + 1 })
    .returning();
  await ctx.log({ action: "columns.create", targetType: "column", targetId: row!.id, after: { title: row!.title, type: row!.type } });
  ctx.emit("column.created", { boardId, columnId: row!.id });
  return row!;
}

/** Renames a column (forms.update, for questions with syncTitle on) and keeps synced question labels in step. */
export async function renameColumn(ctx: ActionContext, before: ColumnRow, title: string): Promise<ColumnRow> {
  const [row] = await ctx.tx.update(columns).set({ title, updatedAt: new Date() })
    .where(and(ctx.own(columns), eq(columns.id, before.id))).returning();
  await ctx.log({ action: "columns.update", targetType: "column", targetId: before.id, before: { title: before.title }, after: { title } });
  await syncLabelsFromColumn(ctx, before.boardId, before.id, title);
  return row!;
}

const FORMULA_HELP = "Formula expressions read the item's own columns as {Title} (stored as {column id}, so renames are safe), " +
  "{Title#Start} / {Title#End} for a timeline. Operators + - * / & (join text) = <> < > <= >=; functions IF, AND, OR, NOT, " +
  "DAYS(end, start) (end minus start), TODAY, ROUND, ROUNDUP, ROUNDDOWN, ABS, MIN, MAX, SUM, AVERAGE, CONCATENATE. An " +
  "empty value counts as 0 in arithmetic. Example: IF(AND({Timeline#Start}, {Timeline#End}), DAYS({Timeline#End}, " +
  "{Timeline#Start}), \"N/A\").";

const GOAL_HELP = "goal: on items, each item is one goal; on subitems, each subitem is a target of its parent goal. Its " +
  "value says how the goal is measured, never the result; goals.progress reads the result. Value { measure, target?, start?, " +
  "unit?, unitPosition?, status? }. measure is one of " +
  "{ kind: \"board_done\", boardId, groupId? } (share of a board's items done), { kind: \"count\", boardId, groupId?, where? } " +
  "(how many items), { kind: \"sum\", boardId, groupId?, columnId, where? } (a Numbers or Rating column added up), " +
  "{ kind: \"item\", itemId, where? } (one item done, or matching where), { kind: \"subitems\" } (this item's own subitems done), " +
  "{ kind: \"targets\" } (the mean progress of this item's subitems, each measured by its own subitem Goal cell) " +
  "or { kind: \"manual\", current } (a number sent in: update current with items.update). subitems and targets are for items " +
  "only. target is required for count, sum and manual and left out for the others; start (default 0) must differ from target, and a target below the start works. " +
  "unit (up to 12 characters) is for manual only. where is { columnId, values: [label or option ids] } for a Status, Priority or " +
  "Dropdown column of the source board, or { columnId, checked: true } for a Checkbox. status (on_track, behind, achieved, " +
  "dropped) overrides the automatic status; leave it out to keep it automatic.";

export const columnsCreate = defineAction({
  name: "columns.create",
  description: `Add a column to a board. scope is "item" (default) or "subitem". Types: ${COLUMN_TYPES.join(", ")}. ` +
    "progress, item_id, rollup and formula are computed and read-only. rollup (item scope): settings { sourceColumnId: " +
    "<subitem column id>, function } summarizes the item's subitems. formula: settings { expression } computes from the " +
    "item's columns. created / last_updated show the item's creation / last change time; write one with items.update " +
    "(an ISO date-time or YYYY-MM-DD HH:MM:SS UTC) to backfill it. See columns.update for every setting. " + FORMULA_HELP + " " + GOAL_HELP,
  input: z.object({ boardId: Id, scope: z.enum(["item", "subitem"]).default("item"), type: z.string(), title: z.string().min(1).max(100), settings: z.record(z.string(), z.unknown()).optional() }),
  output: ColumnSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const board = await loadBoard(ctx, input.boardId);
    return toColumn(await createColumn(ctx, board.id, input));
  },
});

export const columnsUpdate = defineAction({
  name: "columns.update",
  description: "Rename a column, change its settings or reorder it. settings is merged over the stored settings, so send only " +
    "the keys you change (for example { width: 200 }); send a key as null to remove it (doneLabelIds, decimals, width). " +
    "Settings per type: status/priority labels and doneLabelIds (labels that count as done, for progress, overdue dates " +
    "and My Work; [] for none; replaces the older single doneLabelId, which is still read); status holdLabelIds (labels that count as on hold in My Work; [] for none); dropdown options and multiple; numbers unit, unitPosition " +
    "(left|right), decimals (0-4) and summary (sum|avg|min|max|count|none); date includeTime and highlightOverdue; date and " +
    "timeline myWorkDateRank (1-100: My Work dates items by the ranked columns in rank order, the first with a value " +
    "winning; null stops it counting; with none ranked, My Work reads the first Date column, then the first Timeline); people " +
    "multiple and defaultToCreator (true: a new item is assigned to the person who creates it); rating max (5-10); timeline showDuration; rollup sourceColumnId (a subitem column of the board) and function " +
    "(numbers, rating or formula sources: sum|avg|min|max|count; timeline: span|days|count, days counting both ends; date: " +
    "span|earliest|latest|count; any other: count); formula expression (see below); rollup and formula unit, unitPosition " +
    "and decimals for number results, and summary (sum|avg|min|max|count|none: how a group's line brings the items' numbers " +
    "together; unset, an avg, min or max rollup keeps its function and the rest are summed); every type width (80-600 px). A new title also becomes the label " +
    "of form questions that have syncTitle on (in their drafts). " + FORMULA_HELP,
  input: z.object({ columnId: Id, title: z.string().min(1).max(100).optional(), settings: z.record(z.string(), z.unknown()).optional(), position: z.number().optional() }),
  output: ColumnSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const before = await loadColumn(ctx, input.columnId);
    const settings = input.settings
      ? await checkComputed(ctx, before.boardId, before.scope, before.type, settingsFor(before.type, input.settings, before.settings), input.settings, before)
      : before.settings;
    const [row] = await ctx.tx.update(columns)
      .set({ title: input.title ?? before.title, settings, position: input.position ?? before.position, updatedAt: new Date() })
      .where(and(ctx.own(columns), eq(columns.id, before.id))).returning();
    await ctx.log({ action: "columns.update", targetType: "column", targetId: before.id, before: { title: before.title, settings: before.settings, position: before.position }, after: { title: row!.title, settings: row!.settings, position: row!.position } });
    if (row!.title !== before.title) await syncLabelsFromColumn(ctx, row!.boardId, row!.id, row!.title);
    return toColumn(row!);
  },
});

export const columnsConvertToPriority = defineAction({
  name: "columns.convertToPriority",
  description: "Turn a Status column into a Priority column (boards copied from monday keep Priority as a Status). Its " +
    "labels and every item's value stay; it stops counting for done and on hold, so the board's next Status column " +
    "(if any) takes over. Only Status columns convert.",
  input: z.object({ columnId: Id }),
  output: ColumnSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const before = await loadColumn(ctx, input.columnId);
    if (before.type !== "status") throw invalid("Only a Status column converts to Priority");
    // Label ids don't change, so item values (label ids) stay valid. Priority has no done or on-hold labels.
    const { doneLabelId: _done, doneLabelIds: _dones, holdLabelIds: _hold, ...rest } = before.settings as Record<string, unknown>;
    const settings = settingsFor("priority", rest);
    const [row] = await ctx.tx.update(columns).set({ type: "priority", settings, updatedAt: new Date() })
      .where(and(ctx.own(columns), eq(columns.id, before.id))).returning();
    await ctx.log({
      action: "columns.convertToPriority", targetType: "column", targetId: before.id,
      before: { type: before.type, settings: before.settings }, after: { type: row!.type, settings: row!.settings },
    });
    return toColumn(row!);
  },
});

export const columnsDelete = defineAction({
  name: "columns.delete",
  description: "Delete a column from a board. Ask the user to confirm first.",
  input: z.object({ columnId: Id }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const col = await loadColumn(ctx, input.columnId);
    await ctx.tx.delete(columns).where(and(ctx.own(columns), eq(columns.id, col.id)));
    // Its questions leave every draft at once; live forms keep them ("Needs fixing") until the next publish.
    await dropColumnFromDrafts(ctx, col.boardId, col.id);
    await ctx.log({ action: "columns.delete", targetType: "column", targetId: col.id, before: { title: col.title, type: col.type } });
    return { deleted: true as const };
  },
});
