import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { GOAL_KINDS, GOAL_SUM_TYPES, GOAL_WHERE_TYPES, type GoalValue, GoalValueSchema, type GoalWhere, type Label } from "../columns/types.ts";
import { boards, columns, groups, items } from "../db/schema/work.ts";
import { type GoalProblem, goalExpected, goalRatio, goalStatus } from "../goals/status.ts";
import { type ColumnLike, doneLabelIds, isDone, itemDate, myWorkDate, statusColumnOf } from "../my-work/assignment.ts";
import { localDay } from "../my-work/days.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";
import { effectiveTimeZone, loadPrefs } from "./prefs.ts";

const Id = z.uuid();
/** goals.progress answers for at most this many goals on one board, and at most this many targets besides. */
export const MAX_GOALS = 500;

export const GoalProgressSchema = z.object({
  itemId: z.string(), columnId: z.string(),
  /** null for a goal; for a target (a subitem's Goal cell), the id of its goal item. */
  parentId: z.string().nullable(),
  /** The item's name. */
  name: z.string(),
  kind: z.enum(GOAL_KINDS),
  current: z.number().nullable(), target: z.number().nullable(), start: z.number(),
  /** 0 to 1 and beyond; null when it cannot be worked out. */
  ratio: z.number().nullable(),
  /** ratio >= 1, or the one item is done. */
  done: z.boolean(),
  unit: z.string().nullable(), unitPosition: z.enum(["left", "right"]),
  source: z.object({
    boardId: z.string().nullable(), boardName: z.string().nullable(), groupName: z.string().nullable(),
    columnTitle: z.string().nullable(), itemName: z.string().nullable(), whereText: z.string().nullable(),
  }),
  /** The item's date by the board's own date rule (itemDate); a target without one takes its goal's. */
  due: z.string().nullable(),
  /** 0 to 1: where a straight line from the start day to the due date says the goal should be today. */
  expected: z.number().nullable(),
  status: z.enum(["achieved", "on_track", "behind", "overdue", "dropped"]).nullable(),
  /** False when the status is a person's override. */
  statusAuto: z.boolean(),
  problem: z.enum(["source_missing", "no_status_column", "column_missing"]).nullable(),
});
export type GoalProgress = z.infer<typeof GoalProgressSchema>;

type ColumnRow = typeof columns.$inferSelect;
type Fields = Record<string, string>;
const choicesOf = (col: { type: string; settings: Record<string, unknown> }): Label[] => {
  const raw = col.type === "dropdown" ? col.settings.options : col.settings.labels;
  return Array.isArray(raw) ? (raw as Label[]) : [];
};

/** A `where` against its column: on the source board in the right scope, of an allowed type, with ids it has. */
function checkWhere(col: ColumnRow, where: GoalWhere, at: { boardId: string; scope: "item" | "subitem" }, path: string, fields: Fields) {
  if (col.boardId !== at.boardId || col.scope !== at.scope) return void (fields[`${path}.columnId`] = `${col.title} is not a column of the source board`);
  if (!GOAL_WHERE_TYPES.has(col.type)) return void (fields[`${path}.columnId`] = `${col.title} is a ${col.type} column; narrow by a Status, Priority, Dropdown or Checkbox column`);
  if (col.type === "checkbox") {
    if (where.checked !== true) fields[`${path}.checked`] = `${col.title} is a Checkbox: send checked: true`;
    return;
  }
  if (!where.values) return void (fields[`${path}.values`] = `${col.title} takes values (its label or option ids)`);
  const known = new Set(choicesOf(col).map((l) => l.id));
  if (where.values.some((id) => !known.has(id))) fields[`${path}.values`] = `Use ${col.title}'s label or option ids (see boards.get)`;
}

async function liveBoard(ctx: ActionContext, boardId: string): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: boards.id }).from(boards).where(and(ctx.own(boards), eq(boards.id, boardId), isNull(boards.deletedAt)));
  return row !== undefined;
}

async function loadColumns(ctx: ActionContext, ids: string[]): Promise<Map<string, ColumnRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(columns).where(and(ctx.own(columns), inArray(columns.id, ids)));
  return new Map(rows.map((c) => [c.id, c]));
}

/** A target (a subitem's goal) is measured on its own: by a board, an item or a number sent in. */
const TARGET_KIND = "A target is measured by a board, an item or a number sent in";

async function checkGoal(ctx: ActionContext, columnId: string, value: GoalValue, fields: Fields, scope: string) {
  const m = value.measure;
  const path = (key: string) => `${columnId}.measure.${key}`;
  if (scope === "subitem" && (m.kind === "subitems" || m.kind === "targets")) return void (fields[path("kind")] = TARGET_KIND);
  if (m.kind === "board_done" || m.kind === "count" || m.kind === "sum") {
    if (!(await liveBoard(ctx, m.boardId))) throw notFound("Board");
    if (m.groupId) {
      const [group] = await ctx.tx.select({ boardId: groups.boardId }).from(groups).where(and(ctx.own(groups), eq(groups.id, m.groupId)));
      if (!group) throw notFound("Group");
      if (group.boardId !== m.boardId) fields[path("groupId")] = "That group is on another board";
    }
    const where = m.kind === "board_done" ? undefined : m.where;
    const cols = await loadColumns(ctx, [...(m.kind === "sum" ? [m.columnId] : []), ...(where ? [where.columnId] : [])]);
    if (m.kind === "sum") {
      const col = cols.get(m.columnId);
      if (!col) throw notFound("Column");
      if (col.boardId !== m.boardId || col.scope !== "item") fields[path("columnId")] = `${col.title} is not a column of the source board`;
      else if (!GOAL_SUM_TYPES.has(col.type)) fields[path("columnId")] = `${col.title} is a ${col.type} column; a sum adds up a Numbers or Rating column`;
    }
    if (where) {
      const col = cols.get(where.columnId);
      if (!col) throw notFound("Column");
      checkWhere(col, where, { boardId: m.boardId, scope: "item" }, path("where"), fields);
    }
    return;
  }
  if (m.kind === "item") {
    const [row] = await ctx.tx.select({ boardId: items.boardId, parentId: items.parentId }).from(items)
      .where(and(ctx.own(items), eq(items.id, m.itemId), isNull(items.deletedAt)));
    if (!row || !(await liveBoard(ctx, row.boardId))) throw notFound("Item");
    if (m.where) {
      const col = (await loadColumns(ctx, [m.where.columnId])).get(m.where.columnId);
      if (!col) throw notFound("Column");
      checkWhere(col, m.where, { boardId: row.boardId, scope: row.parentId ? "subitem" : "item" }, path("where"), fields);
    }
  }
}

/**
 * Every id newly written in a Goal cell must belong to this team: the board is live, the group is in that board, the
 * column is in that board with an allowed type, the labels or options exist, the item is live, and a subitem's goal is
 * not measured by subitems or targets. Another team's id is not_found; a wrong fit is invalid with details.fields. A value the cell already holds (current) passes unchecked, so
 * a goal whose source was deleted later doesn't block other changes to the row.
 */
export async function checkGoalRefs(
  ctx: ActionContext, cols: { id: string; type: string; scope: string }[], values: Record<string, unknown>, current: Record<string, unknown> = {},
): Promise<void> {
  const fields: Fields = {};
  for (const col of cols) {
    const value = values[col.id];
    if (col.type !== "goal" || value === null || value === undefined) continue;
    if (JSON.stringify(value) === JSON.stringify(current[col.id] ?? null)) continue;
    await checkGoal(ctx, col.id, value as GoalValue, fields, col.scope);
  }
  refuse(fields, "saved");
}

function refuse(fields: Fields, verb: "saved" | "read") {
  const problems = Object.entries(fields);
  if (problems.length) throw invalid(`This goal can't be ${verb}. ${problems.map(([path, message]) => `${path}: ${message}`).join(" ")}`, { fields });
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading goal values (goals.progress and goals.preview)

const list = (parts: string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} or ${parts.at(-1)}`);

/** "Status is Done or Stuck", "Signed is checked". */
function whereText(col: ColumnRow, where: GoalWhere): string {
  if (col.type === "checkbox") return `${col.title} is checked`;
  const choices = choicesOf(col);
  return `${col.title} is ${list((where.values ?? []).map((id) => choices.find((l) => l.id === id)?.name ?? "a deleted label"))}`;
}

/** Whether one item's values match a `where` (the same rule as the SQL in whereSql). */
function matches(values: Record<string, unknown>, col: ColumnRow, where: GoalWhere): boolean {
  const v = values[col.id];
  if (col.type === "checkbox") return v === true;
  const wanted = new Set(where.values ?? []);
  if (col.type === "dropdown") return Array.isArray(v) && v.some((id) => wanted.has(id as string));
  return typeof v === "string" && wanted.has(v);
}

const valueText = (columnId: string) => sql`${items.values} ->> ${columnId}::text`;
const textIn = (columnId: string, ids: string[]): SQL => (ids.length ? inArray(valueText(columnId), ids) : sql`false`);

/** SQL for "this item matches where": Status and Priority by label id, Dropdown by any option, Checkbox checked. */
function whereSql(col: ColumnRow, where: GoalWhere): SQL {
  if (col.type === "checkbox") return sql`(${items.values} -> ${col.id}::text) = 'true'::jsonb`;
  const ids = where.values ?? [];
  if (col.type === "dropdown") {
    return ids.length ? sql`jsonb_exists_any(${items.values} -> ${col.id}::text, array[${sql.join(ids.map((id) => sql`${id}`), sql`, `)}]::text[])` : sql`false`;
  }
  return textIn(col.id, ids);
}

const filtered = (aggregate: SQL, cond: SQL | undefined) => (cond ? sql`${aggregate} filter (where ${cond})` : aggregate);

interface Source { boardId: string | null; boardName: string | null; groupName: string | null; columnTitle: string | null; itemName: string | null; whereText: string | null }
interface Reading {
  current: number | null; target: number | null; problem: GoalProblem | null; unit: string | null; unitPosition: "left" | "right"; source: Source;
  /** Set for targets, whose ratio is the mean of its targets' rather than current against target. */
  fixed?: { ratio: number | null; done: boolean };
}
const NO_SOURCE: Source = { boardId: null, boardName: null, groupName: null, columnTitle: null, itemName: null, whereText: null };

/**
 * The readings of board_done, count, sum, item and manual values, by their index in `values` (subitems and targets are
 * read by goals.progress, from the goal's own subitems). One query for the items `item` values point at, one for the
 * source boards' names, columns and groups each, and one aggregate query per source board (not one per value).
 */
async function readValues(ctx: ActionContext, values: GoalValue[]): Promise<Map<number, Reading>> {
  const pointed = [...new Set(values.flatMap((v) => (v.measure.kind === "item" ? [v.measure.itemId] : [])))];
  const pointedRows = pointed.length
    ? await ctx.tx.select({ id: items.id, boardId: items.boardId, parentId: items.parentId, name: items.name, values: items.values }).from(items)
      .where(and(ctx.own(items), inArray(items.id, pointed), isNull(items.deletedAt)))
    : [];
  const pointedById = new Map(pointedRows.map((r) => [r.id, r]));
  const sourceIds = [...new Set([
    ...values.flatMap((v) => ("boardId" in v.measure ? [v.measure.boardId] : [])),
    ...pointedRows.map((r) => r.boardId),
  ])];
  const sourceBoards = sourceIds.length
    ? await ctx.tx.select({ id: boards.id, name: boards.name }).from(boards).where(and(ctx.own(boards), inArray(boards.id, sourceIds), isNull(boards.deletedAt)))
    : [];
  const boardName = new Map(sourceBoards.map((b) => [b.id, b.name]));
  const liveIds = [...boardName.keys()];
  const sourceCols = liveIds.length ? await ctx.tx.select().from(columns).where(and(ctx.own(columns), inArray(columns.boardId, liveIds))) : [];
  const sourceGroups = liveIds.length
    ? await ctx.tx.select({ id: groups.id, boardId: groups.boardId, name: groups.name }).from(groups).where(and(ctx.own(groups), inArray(groups.boardId, liveIds)))
    : [];
  const colById = new Map(sourceCols.map((c) => [c.id, c]));
  const colsOf = (boardId: string, scope: "item" | "subitem"): ColumnLike[] => sourceCols.filter((c) => c.boardId === boardId && c.scope === scope);
  const groupOf = (boardId: string, groupId: string) => sourceGroups.find((g) => g.id === groupId && g.boardId === boardId);

  const readings = new Map<number, Reading>();
  const aggregates = new Map<string, { index: number; fields: Record<string, SQL<number>>; finish(row: Record<string, number>): void }[]>();
  values.forEach((value, index) => {
    const m = value.measure;
    const manual = { unit: value.unit ?? null, unitPosition: value.unitPosition ?? "right" } as const;
    const plain = { unit: null, unitPosition: "right" } as const;
    const reading = (r: Omit<Reading, "unit" | "unitPosition"> & Partial<Pick<Reading, "unit" | "unitPosition">>) => readings.set(index, { ...plain, ...r });
    if (m.kind === "manual") return void readings.set(index, { current: m.current, target: value.target ?? null, problem: null, source: NO_SOURCE, ...manual });
    if (m.kind === "subitems" || m.kind === "targets") return; // goals.progress reads these from the goal's subitems
    if (m.kind === "item") {
      const row = pointedById.get(m.itemId);
      const name = row ? boardName.get(row.boardId) : undefined;
      if (!row || name === undefined) return void reading({ current: null, target: 1, problem: "source_missing", source: { ...NO_SOURCE, boardId: row?.boardId ?? null } });
      const source: Source = { ...NO_SOURCE, boardId: row.boardId, boardName: name, itemName: row.name };
      const scopeCols = colsOf(row.boardId, row.parentId ? "subitem" : "item");
      const rowValues = row.values as Record<string, unknown>;
      if (m.where) {
        const col = colById.get(m.where.columnId);
        if (!col || col.boardId !== row.boardId) return void reading({ current: null, target: 1, problem: "column_missing", source });
        return void reading({ current: matches(rowValues, col, m.where) ? 1 : 0, target: 1, problem: null, source: { ...source, whereText: whereText(col, m.where) } });
      }
      if (!statusColumnOf(scopeCols)) return void reading({ current: null, target: 1, problem: "no_status_column", source });
      return void reading({ current: isDone(rowValues, scopeCols) ? 1 : 0, target: 1, problem: null, source });
    }
    // board_done, count, sum
    const name = boardName.get(m.boardId);
    const source: Source = { ...NO_SOURCE, boardId: m.boardId, boardName: name ?? null };
    const target = m.kind === "board_done" ? null : (value.target ?? null);
    if (name === undefined) return void reading({ current: null, target, problem: "source_missing", source });
    const conds: SQL[] = [];
    if (m.groupId) {
      const group = groupOf(m.boardId, m.groupId);
      if (!group) return void reading({ current: null, target, problem: "source_missing", source });
      source.groupName = group.name;
      conds.push(eq(items.groupId, m.groupId));
    }
    const where = m.kind === "board_done" ? undefined : m.where;
    if (where) {
      const col = colById.get(where.columnId);
      if (!col || col.boardId !== m.boardId) return void reading({ current: null, target, problem: "column_missing", source });
      source.whereText = whereText(col, where);
      conds.push(whereSql(col, where));
    }
    const cond = conds.length ? and(...conds) : undefined;
    const fields: Record<string, SQL<number>> = {};
    let finish: (row: Record<string, number>) => void;
    if (m.kind === "board_done") {
      const status = statusColumnOf(colsOf(m.boardId, "item"));
      if (!status) return void reading({ current: null, target: null, problem: "no_status_column", source });
      fields[`t${index}`] = filtered(sql`count(*)`, cond).mapWith(Number);
      fields[`d${index}`] = filtered(sql`count(*)`, and(cond, textIn(status.id, [...doneLabelIds(status)]))).mapWith(Number);
      finish = (row) => reading({ current: row[`d${index}`]!, target: row[`t${index}`]!, problem: null, source });
    } else if (m.kind === "count") {
      fields[`c${index}`] = filtered(sql`count(*)`, cond).mapWith(Number);
      finish = (row) => reading({ current: row[`c${index}`]!, target, problem: null, source });
    } else {
      const col = colById.get(m.columnId);
      if (!col || col.boardId !== m.boardId) return void reading({ current: null, target, problem: "column_missing", source });
      source.columnTitle = col.title;
      const unit = col.type === "numbers" && typeof col.settings.unit === "string" && col.settings.unit !== "" ? col.settings.unit : null;
      const unitPosition = col.settings.unitPosition === "left" ? "left" : "right";
      const number = sql`case when jsonb_typeof(${items.values} -> ${col.id}::text) = 'number' then (${items.values} ->> ${col.id}::text)::numeric end`;
      fields[`s${index}`] = sql`coalesce(${filtered(sql`sum(${number})`, cond)}, 0)`.mapWith(Number);
      finish = (row) => reading({ current: row[`s${index}`]!, target, problem: null, source, unit, unitPosition });
    }
    aggregates.set(m.boardId, [...(aggregates.get(m.boardId) ?? []), { index, fields, finish }]);
  });
  for (const [boardId, parts] of aggregates) {
    const [row] = await ctx.tx.select(Object.assign({}, ...parts.map((p) => p.fields)) as Record<string, SQL<number>>).from(items)
      .where(and(ctx.own(items), eq(items.boardId, boardId), isNull(items.parentId), isNull(items.deletedAt)));
    for (const part of parts) part.finish(row as Record<string, number>);
  }
  return readings;
}

/** ratio and done from a reading: current against target from the start, or one item done (or the targets' own). */
function judge(kind: GoalValue["measure"]["kind"], r: Reading, start: number): { ratio: number | null; done: boolean } {
  if (r.fixed) return r.fixed;
  const ratio = r.problem ? null : goalRatio({ current: r.current, target: r.target, start });
  return { ratio, done: r.problem === null && (kind === "item" ? r.current === 1 : ratio !== null && ratio >= 1) };
}

/** A subitem's goal value, read only when it parses and is measured on its own (never by subitems or targets). */
function targetValue(raw: unknown): GoalValue | null {
  const parsed = GoalValueSchema.safeParse(raw);
  return parsed.success && parsed.data.measure.kind !== "subitems" && parsed.data.measure.kind !== "targets" ? parsed.data : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// goals.progress

export const goalsProgress = defineAction({
  name: "goals.progress",
  description: "Progress of every goal on a board: one entry for each top-level item with a value in a Goal column " +
    `(at most ${MAX_GOALS}), each followed by its targets: one entry for each of its subitems with a value in a subitem ` +
    `Goal column (at most ${MAX_GOALS} targets; parentId is the goal item's id, null for a goal). A goal measured by ` +
    "targets reads the mean progress of its subitems (an unconnected one counts 0). Each entry has name (the item's), " +
    "current, target, start, ratio (0 to 1 and beyond), done, unit, where the number comes from (source), due (the item's " +
    "date; a target without one takes its goal's), expected (where a straight line says it should be today), status " +
    "(achieved, on_track, behind, overdue, dropped or null) with statusAuto (false for a person's override), and problem " +
    "(source_missing, no_status_column or column_missing) when the source is gone.",
  input: z.object({ boardId: Id }),
  output: z.object({ goals: z.array(GoalProgressSchema) }),
  kind: "read",
  role: "member",
  run: (ctx, input) => boardProgress(ctx, input.boardId),
});

/** goals.progress for one board (goals.forBoard reads it for each board that holds a goal counting another). */
export async function boardProgress(ctx: ActionContext, boardId: string): Promise<{ goals: GoalProgress[] }> {
  const board = await loadBoard(ctx, boardId);
  const ownCols = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, board.id)));
  const byPosition = (a: ColumnRow, b: ColumnRow) => a.position - b.position;
  const itemCols = ownCols.filter((c) => c.scope === "item");
  const subitemCols = ownCols.filter((c) => c.scope === "subitem");
  const goalCols = itemCols.filter((c) => c.type === "goal").sort(byPosition);
  const targetCols = subitemCols.filter((c) => c.type === "goal").sort(byPosition);
  if (goalCols.length === 0 && targetCols.length === 0) return { goals: [] };

  const row = { id: items.id, parentId: items.parentId, name: items.name, values: items.values, createdAt: items.createdAt };
  type Row = { id: string; parentId: string | null; name: string; values: unknown; createdAt: Date };
  const hasValueIn = (cols: ColumnRow[]) => sql`jsonb_exists_any(${items.values}, array[${sql.join(cols.map((c) => sql`${c.id}`), sql`, `)}]::text[])`;
  const goalItems: Row[] = goalCols.length
    ? await ctx.tx.select(row).from(items)
      .where(and(ctx.own(items), eq(items.boardId, board.id), isNull(items.parentId), isNull(items.deletedAt), hasValueIn(goalCols)))
      .orderBy(asc(items.position), asc(items.createdAt)).limit(MAX_GOALS)
    : [];
  interface Cell { item: Row; column: ColumnRow; value: GoalValue }
  const cells: Cell[] = [];
  for (const item of goalItems) for (const column of goalCols) {
    const parsed = GoalValueSchema.safeParse((item.values as Record<string, unknown>)[column.id]);
    if (parsed.success && cells.length < MAX_GOALS) cells.push({ item, column, value: parsed.data });
  }
  const goalIds = new Set(cells.map((c) => c.item.id));

  // Targets: subitems with a value in a subitem Goal column (an entry each), and every subitem of a targets goal.
  const withTargets = [...new Set(cells.filter((c) => c.value.measure.kind === "targets").map((c) => c.item.id))];
  let targetItems: Row[] = targetCols.length
    ? await ctx.tx.select(row).from(items)
      .where(and(ctx.own(items), eq(items.boardId, board.id), isNotNull(items.parentId), isNull(items.deletedAt), hasValueIn(targetCols)))
      .orderBy(asc(items.position), asc(items.createdAt)).limit(MAX_GOALS)
    : [];
  const strays = [...new Set(targetItems.flatMap((t) => (goalIds.has(t.parentId!) ? [] : [t.parentId!])))];
  if (strays.length) {
    // A target whose parent is not a goal here still lists, unless its parent was deleted.
    const live = new Set((await ctx.tx.select({ id: items.id }).from(items)
      .where(and(ctx.own(items), inArray(items.id, strays), isNull(items.deletedAt)))).map((r) => r.id));
    targetItems = targetItems.filter((t) => goalIds.has(t.parentId!) || live.has(t.parentId!));
  }
  const steps: Row[] = withTargets.length
    ? await ctx.tx.select(row).from(items)
      .where(and(ctx.own(items), inArray(items.parentId, withTargets), isNull(items.deletedAt)))
      .orderBy(asc(items.position), asc(items.createdAt))
    : [];
  const targetCells: Cell[] = [];
  for (const item of targetItems) for (const column of targetCols) {
    const value = targetValue((item.values as Record<string, unknown>)[column.id]);
    if (value && targetCells.length < MAX_GOALS) targetCells.push({ item, column, value });
  }

  // Every value to read once: the goals, the target entries, and each targets goal's subitems by their first readable cell.
  const toRead: GoalValue[] = [];
  const indexOf = new Map<string, number>();
  const read = (c: Cell) => {
    const key = `${c.item.id}:${c.column.id}`;
    if (!indexOf.has(key)) indexOf.set(key, toRead.push(c.value) - 1);
    return indexOf.get(key)!;
  };
  const firstCell = (item: Row): Cell | undefined => {
    for (const column of targetCols) {
      const value = targetValue((item.values as Record<string, unknown>)[column.id]);
      if (value) return { item, column, value };
    }
    return undefined;
  };
  const goalIndex = cells.map(read);
  const targetIndex = targetCells.map(read);
  // Each targets goal's subitems in order, with the index of the reading of each (null when it is not connected).
  const stepsByParent = new Map<string, ({ cell: Cell; index: number } | null)[]>();
  for (const step of steps) {
    const cell = firstCell(step);
    const list = stepsByParent.get(step.parentId!) ?? stepsByParent.set(step.parentId!, []).get(step.parentId!)!;
    list.push(cell ? { cell, index: read(cell) } : null);
  }
  const readings = await readValues(ctx, toRead);

  // Subitems goals: the goal items' own subitems, done by the goal board's first subitem Status column.
  const subGoals = cells.map((c, i) => ({ c, index: goalIndex[i]! })).filter(({ c }) => c.value.measure.kind === "subitems");
  if (subGoals.length) {
    const subStatus = statusColumnOf(subitemCols);
    if (!subStatus) {
      for (const { index } of subGoals) readings.set(index, { current: null, target: null, problem: "no_status_column", unit: null, unitPosition: "right", source: NO_SOURCE });
    } else {
      const rows = await ctx.tx.select({
        parentId: items.parentId,
        total: sql<number>`count(*)`.mapWith(Number),
        done: sql<number>`count(*) filter (where ${textIn(subStatus.id, [...doneLabelIds(subStatus)])})`.mapWith(Number),
      }).from(items)
        .where(and(ctx.own(items), inArray(items.parentId, [...new Set(subGoals.map(({ c }) => c.item.id))]), isNull(items.deletedAt)))
        .groupBy(items.parentId);
      const byParent = new Map(rows.map((r) => [r.parentId, r]));
      for (const { c, index } of subGoals) {
        const r = byParent.get(c.item.id);
        readings.set(index, { current: r?.done ?? 0, target: r?.total ?? 0, problem: null, unit: null, unitPosition: "right", source: NO_SOURCE });
      }
    }
  }

  // Targets goals: how many targets are done of how many, and the mean of each target's ratio capped at 1 (an
  // unconnected target, or one with a problem, counts 0).
  cells.forEach((c, i) => {
    if (c.value.measure.kind !== "targets") return;
    const scores = (stepsByParent.get(c.item.id) ?? []).map((step) => {
      if (!step) return { ratio: 0, done: false };
      const { ratio, done } = judge(step.cell.value.measure.kind, readings.get(step.index)!, step.cell.value.start ?? 0);
      return { ratio: Math.min(1, ratio ?? 0), done };
    });
    const done = scores.filter((s) => s.done).length;
    readings.set(goalIndex[i]!, {
      current: done, target: scores.length, problem: null, unit: null, unitPosition: "right", source: NO_SOURCE,
      fixed: { ratio: scores.length ? scores.reduce((sum, s) => sum + s.ratio, 0) / scores.length : null, done: scores.length > 0 && done === scores.length },
    });
  });

  // The caller's today and time zone, as callerToday counts them (one prefs read for both).
  const timeZone = effectiveTimeZone(await loadPrefs(ctx));
  const today = localDay(new Date(), timeZone);
  const goalDue = new Map(goalItems.map((item) => [item.id, itemDate(item.values as Record<string, unknown>, itemCols)]));
  const entry = (cell: Cell, index: number, cols: ColumnRow[], parentId: string | null): GoalProgress => {
    const r = readings.get(index)!;
    const kind = cell.value.measure.kind;
    const start = cell.value.start ?? 0;
    const { ratio, done } = judge(kind, r, start);
    const values = cell.item.values as Record<string, unknown>;
    const due = itemDate(values, cols) ?? (parentId && goalIds.has(parentId) ? (goalDue.get(parentId) ?? null) : null);
    // The pace starts at the Timeline's start when the board dates items by a Timeline, else on the day it was created.
    const startDay = myWorkDate(values, cols)?.start ?? localDay(cell.item.createdAt, timeZone);
    const expected = goalExpected({ startDay, due, today });
    const { status, statusAuto } = goalStatus({ override: cell.value.status, problem: r.problem, done, binary: kind === "item", ratio, expected, due, today });
    return {
      itemId: cell.item.id, columnId: cell.column.id, parentId, name: cell.item.name, kind, current: r.current, target: r.target, start, ratio, done,
      unit: r.unit, unitPosition: r.unitPosition, source: r.source, due, expected, status, statusAuto, problem: r.problem,
    };
  };
  // Each goal item's goals, then its targets in subitem order; targets whose parent is not a goal here come last.
  const targetsOf = new Map<string, GoalProgress[]>();
  const strayTargets: GoalProgress[] = [];
  targetCells.forEach((cell, i) => {
    const parentId = cell.item.parentId!;
    const e = entry(cell, targetIndex[i]!, subitemCols, parentId);
    if (goalIds.has(parentId)) (targetsOf.get(parentId) ?? targetsOf.set(parentId, []).get(parentId)!).push(e);
    else strayTargets.push(e);
  });
  const goals: GoalProgress[] = [];
  cells.forEach((cell, i) => {
    goals.push(entry(cell, goalIndex[i]!, itemCols, null));
    if (cells[i + 1]?.item.id !== cell.item.id) goals.push(...(targetsOf.get(cell.item.id) ?? []));
  });
  goals.push(...strayTargets);
  return { goals };
}

// ---------------------------------------------------------------------------------------------------------------------
// goals.forBoard

/** goals.forBoard reads at most this many boards that hold a goal counting the board, and answers this many goals. */
const MAX_GOAL_BOARDS = 10;
const MAX_BOARD_GOALS = 20;

export const BoardGoalSchema = z.object({
  /** The board the goal is on, and its name. */
  boardId: z.string(), boardName: z.string(),
  /** The goal item (for a target that counts the board, its goal). */
  itemId: z.string(),
  name: z.string(),
  ...GoalProgressSchema.pick({ ratio: true, done: true, status: true, problem: true }).shape,
});
export type BoardGoal = z.infer<typeof BoardGoalSchema>;

export const goalsForBoard = defineAction({
  name: "goals.forBoard",
  description: "The goals that count a board: goals on other boards whose number comes from this one (its items done, a " +
    "count or a sum of its items, or one of its items). A target that counts the board lists its goal, once. Each entry " +
    "has boardId and boardName (the board the goal is on), itemId (the goal item), name, and ratio, done, status and " +
    `problem as goals.progress gives them. At most ${MAX_BOARD_GOALS} goals, from at most ${MAX_GOAL_BOARDS} boards; the ` +
    "board's own Goal cells are not listed.",
  input: z.object({ boardId: Id }),
  output: z.object({ goals: z.array(BoardGoalSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const board = await loadBoard(ctx, input.boardId);
    // The other live boards with a Goal cell that names this board, or one of this board's items (the join to `src`).
    const src = alias(items, "src");
    const measure = sql`${items.values} -> ${columns.id}::text -> 'measure'`;
    const holders = await ctx.tx.selectDistinct({ boardId: boards.id, boardName: boards.name }).from(items)
      .innerJoin(columns, and(eq(columns.boardId, items.boardId), eq(columns.type, "goal")))
      .innerJoin(boards, eq(boards.id, items.boardId))
      .leftJoin(src, and(ctx.own(src), eq(src.boardId, board.id), isNull(src.deletedAt), sql`${src.id}::text = ${measure} ->> 'itemId'`))
      .where(and(
        ctx.own(items), ctx.own(columns), ctx.own(boards), isNull(items.deletedAt), isNull(boards.deletedAt), ne(items.boardId, board.id),
        or(sql`${measure} ->> 'boardId' = ${board.id}`, isNotNull(src.id)),
      ))
      .orderBy(asc(boards.name), asc(boards.id))
      .limit(MAX_GOAL_BOARDS);

    const goals: BoardGoal[] = [];
    for (const { boardId, boardName } of holders) {
      const entries = (await boardProgress(ctx, boardId)).goals;
      const seen = new Set<string>();
      for (const e of entries) {
        if (e.source.boardId !== board.id) continue;
        // A target stands for its goal: the goal's own entry (the one measured by its targets first), else the target's.
        const own = e.parentId === null ? e : (entries.find((g) => g.itemId === e.parentId && g.parentId === null && g.kind === "targets")
          ?? entries.find((g) => g.itemId === e.parentId && g.parentId === null));
        const itemId = e.parentId ?? e.itemId;
        if (seen.has(itemId) || goals.length >= MAX_BOARD_GOALS) continue;
        seen.add(itemId);
        const g = own ?? e;
        goals.push({ boardId, boardName, itemId, name: g.name, ratio: g.ratio, done: g.done, status: g.status, problem: g.problem });
      }
    }
    return { goals };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// goals.preview

export const goalsPreview = defineAction({
  name: "goals.preview",
  description: "Read a Goal value before it is saved, so a person sees the number while connecting a goal. value is a Goal " +
    "value (see columns.create) measured by board_done, count, sum, item or manual; its ids are checked as a save checks " +
    "them. Answers current, target, start, ratio, done, unit, source and problem exactly as goals.progress would for that " +
    "value. Saves nothing.",
  input: z.object({ value: GoalValueSchema }),
  output: GoalProgressSchema.pick({ current: true, target: true, start: true, ratio: true, done: true, unit: true, unitPosition: true, source: true, problem: true }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const { value } = input;
    const kind = value.measure.kind;
    if (kind === "subitems" || kind === "targets") {
      throw invalid("There is nothing to read before this goal is saved", { fields: { "value.measure.kind": "There is nothing to read before this goal is saved" } });
    }
    const fields: Fields = {};
    await checkGoal(ctx, "value", value, fields, "item");
    refuse(fields, "read");
    const r = (await readValues(ctx, [value])).get(0)!;
    const start = value.start ?? 0;
    const { ratio, done } = judge(kind, r, start);
    return { current: r.current, target: r.target, start, ratio, done, unit: r.unit, unitPosition: r.unitPosition, source: r.source, problem: r.problem };
  },
});
