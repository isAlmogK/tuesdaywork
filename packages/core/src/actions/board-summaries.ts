import { and, eq, inArray, isNull, max, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { type boards, columns, items } from "../db/schema/work.ts";
import { type ColumnLike, doneLabelIds, labels, myWorkDateColumns, statusColumnOf, stuckLabelIds } from "../my-work/assignment.ts";
import { addDays, localDay, weekday } from "../my-work/days.ts";
import type { ActionContext } from "../runtime/types.ts";
import { effectiveTimeZone, loadPrefs } from "./prefs.ts";

export const StatusSummarySchema = z.object({
  columnId: z.string(),
  labels: z.array(z.object({ id: z.string(), name: z.string(), color: z.string(), count: z.number() })),
  none: z.number(),
});

export const BoardSummarySchema = z.object({
  id: z.string(), name: z.string(), icon: z.string(), color: z.string(), itemCount: z.number(), updatedAt: z.string(),
  status: StatusSummarySchema.nullable(),
  overdue: z.number(),
  /** On a Done label of the Status column (the first status column not titled "Priority"). */
  done: z.number(),
  /** On a red label of the Status column that isn't Done. */
  stuck: z.number(),
  /** Not done, dated today through Sunday. */
  dueThisWeek: z.number(),
});
export type BoardSummary = z.infer<typeof BoardSummarySchema>;
/** A board summary plus how many of its overdue items are also stuck (for an exact Needs attention total). */
export type BoardSummaryWithAttention = BoardSummary & { overdueStuck: number };

type BoardRow = typeof boards.$inferSelect;

/** Today in the caller's time zone, as My Work counts it. */
export async function callerToday(ctx: ActionContext): Promise<string> {
  return localDay(new Date(), effectiveTimeZone(await loadPrefs(ctx)));
}

/** The Sunday ending today's week (My Work's "This week" end). */
export const weekEnd = (today: string) => addDays(today, 6 - weekday(today));

export interface PickedColumns { status?: ColumnLike; dates: ColumnLike[]; highlight: boolean }

/** The columns the done rule and My Work's dates read (`isDone`, `myWorkDateColumns` in my-work/assignment.ts): the
 *  item Status (`statusColumnOf`: the first status column not titled "Priority"), and the date columns in order. When the first Date column read has highlightOverdue off, the
 *  board shows no overdue. */
export function pickColumns(cols: ColumnLike[]): PickedColumns {
  const dates = myWorkDateColumns(cols);
  return {
    status: statusColumnOf(cols),
    dates,
    highlight: dates.find((c) => c.type === "date")?.settings.highlightOverdue !== false,
  };
}

/** `case items.board_id when <board> then <column id> … end`: each board's column id, null for boards without one. */
export function caseByBoard(list: { boardId: string; columnId: string | undefined }[]): SQL {
  const whens = list.filter((b) => b.columnId).map((b) => sql`when ${b.boardId}::uuid then ${b.columnId}::text`);
  return whens.length ? sql`(case ${items.boardId} ${sql.join(whens, sql` `)} end)` : sql`null::text`;
}

/** Each board's item columns and picked columns, and SQL for an item's status value and date on its own board. One query. */
export async function boardColumns(ctx: ActionContext, ids: string[]) {
  const colRows = await ctx.tx.select().from(columns)
    .where(and(ctx.own(columns), inArray(columns.boardId, ids), eq(columns.scope, "item")));
  const colsByBoard = new Map<string, ColumnLike[]>(ids.map((id) => [id, colRows.filter((c) => c.boardId === id)]));
  const picked = new Map(ids.map((id) => [id, pickColumns(colsByBoard.get(id)!)]));
  const statusKey = caseByBoard(ids.map((id) => ({ boardId: id, columnId: picked.get(id)!.status?.id })));
  const label = sql<string | null>`${items.values} ->> ${statusKey}`;
  // The i-th date column of each board: a Date's 'date' or a Timeline's 'to' (a value has only one of them).
  const depth = Math.max(0, ...ids.map((id) => picked.get(id)!.dates.length));
  const parts = Array.from({ length: depth }, (_, i) => {
    const key = caseByBoard(ids.map((id) => ({ boardId: id, columnId: picked.get(id)!.dates[i]?.id })));
    return sql`coalesce(${items.values} -> ${key} ->> 'date', ${items.values} -> ${key} ->> 'to')`;
  });
  const day = parts.length ? sql<string | null>`coalesce(${sql.join(parts, sql`, `)})` : sql<string | null>`null::text`;
  return { colsByBoard, picked, label, day };
}

/**
 * Board rows for the folder and workspace pages: item count (top-level items), when an item or the board last
 * changed, the Status column's counts per label, and the overdue, done, stuck and due-this-week counts. Two
 * queries whatever the number of boards; no item rows are loaded.
 */
export async function boardSummariesWithAttention(ctx: ActionContext, boardRows: BoardRow[], today: string): Promise<BoardSummaryWithAttention[]> {
  if (boardRows.length === 0) return [];
  const ids = boardRows.map((b) => b.id);
  const { picked, label, day } = await boardColumns(ctx, ids);

  // Grouped by board, top-level or not, status value, whether the date has passed and whether it falls today through
  // Sunday (ordinals: the expressions carry parameters, so they can't be repeated in GROUP BY).
  const rows = await ctx.tx.select({
    boardId: items.boardId,
    top: sql<boolean>`${items.parentId} is null`,
    label,
    past: sql<boolean | null>`${day} < ${today}::text`,
    week: sql<boolean | null>`${day} >= ${today}::text and ${day} <= ${weekEnd(today)}::text`,
    n: sql<number>`count(*)`.mapWith(Number),
    latest: max(items.updatedAt),
  }).from(items)
    .where(and(ctx.own(items), inArray(items.boardId, ids), isNull(items.deletedAt)))
    .groupBy(sql`1, 2, 3, 4, 5`);

  type Acc = { count: number; latest: Date | null; byLabel: Map<string, number>; past: { label: string | null; n: number }[]; week: { label: string | null; n: number }[] };
  const acc = new Map<string, Acc>(ids.map((id) => [id, { count: 0, latest: null, byLabel: new Map(), past: [], week: [] }]));
  for (const r of rows) {
    const a = acc.get(r.boardId)!;
    if (r.latest && (!a.latest || r.latest > a.latest)) a.latest = r.latest;
    if (!r.top) continue; // subitems only move "last changed"
    a.count += r.n;
    if (r.label !== null) a.byLabel.set(r.label, (a.byLabel.get(r.label) ?? 0) + r.n);
    if (r.past) a.past.push({ label: r.label, n: r.n });
    if (r.week) a.week.push({ label: r.label, n: r.n });
  }

  const sum = (list: { n: number }[]) => list.reduce((total, x) => total + x.n, 0);
  return boardRows.map((b) => {
    const p = picked.get(b.id)!;
    const a = acc.get(b.id)!;
    const done = p.status ? doneLabelIds(p.status) : new Set<string>();
    const stuck = p.status ? stuckLabelIds(p.status) : new Set<string>();
    const counted = p.status ? labels(p.status).map((l) => ({ id: l.id, name: l.name, color: l.color, count: a.byLabel.get(l.id) ?? 0 })) : [];
    const known = counted.reduce((total, l) => total + l.count, 0);
    const notDone = (x: { label: string | null }) => x.label === null || !done.has(x.label);
    const overdueRows = p.highlight ? a.past.filter(notDone) : [];
    const latest = a.latest && a.latest > b.updatedAt ? a.latest : b.updatedAt;
    return {
      id: b.id, name: b.name, icon: b.icon, color: b.color, itemCount: a.count, updatedAt: latest.toISOString(),
      status: p.status ? { columnId: p.status.id, labels: counted, none: a.count - known } : null,
      overdue: sum(overdueRows),
      done: counted.filter((l) => done.has(l.id)).reduce((total, l) => total + l.count, 0),
      stuck: counted.filter((l) => stuck.has(l.id)).reduce((total, l) => total + l.count, 0),
      dueThisWeek: sum(a.week.filter(notDone)),
      overdueStuck: sum(overdueRows.filter((x) => x.label !== null && stuck.has(x.label))),
    };
  });
}

/** `boardSummariesWithAttention` without the internal count. */
export async function boardSummaries(ctx: ActionContext, boardRows: BoardRow[], today: string): Promise<BoardSummary[]> {
  return (await boardSummariesWithAttention(ctx, boardRows, today)).map(({ overdueStuck: _, ...rest }) => rest);
}
