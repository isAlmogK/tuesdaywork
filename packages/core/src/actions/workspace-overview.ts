import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { activity, boards, columns, items } from "../db/schema/work.ts";
import { assigneesOf, doneLabelIds, itemDate, labels, stuckLabelIds } from "../my-work/assignment.ts";
import { defineAction } from "../runtime/define.ts";
import type { ActionContext } from "../runtime/types.ts";
import { ruleLabels } from "./automations.ts";
import { boardColumns, boardSummariesWithAttention, callerToday } from "./board-summaries.ts";
import { loadWorkspace } from "./workspaces.ts";

const ATTENTION_ROWS = 50;
const ATTENTION_CANDIDATES = 500;
const ACTIVITY_ROWS = 15;

const SummarySchema = z.object({
  boards: z.number(), items: z.number(), withStatus: z.number(),
  done: z.number(), overdue: z.number(), dueThisWeek: z.number(), stuck: z.number(),
});

const AttentionItemSchema = z.object({
  id: z.string(), name: z.string(), boardId: z.string(), boardName: z.string(),
  date: z.string().nullable(), overdue: z.boolean(),
  status: z.object({ id: z.string(), name: z.string(), color: z.string() }).nullable(),
  stuck: z.boolean(), assigneeIds: z.array(z.string()), mine: z.boolean(),
});
type AttentionItem = z.infer<typeof AttentionItemSchema>;

const OverviewActivitySchema = z.object({
  id: z.string(), actorId: z.string().nullable(), via: z.string(), automationLabel: z.string().nullable(),
  action: z.string(), createdAt: z.string(), undoneAt: z.string().nullable(),
  before: z.record(z.string(), z.unknown()).nullable(), after: z.record(z.string(), z.unknown()).nullable(),
  boardId: z.string(), boardName: z.string(),
  item: z.object({ id: z.string(), name: z.string() }).nullable(),
  columnTitles: z.record(z.string(), z.string()),
});

type BoardRow = typeof boards.$inferSelect;

/** Overdue or stuck top-level items, the caller's first, then overdue before stuck-only, oldest date, name. */
async function needsAttention(ctx: ActionContext, boardRows: BoardRow[], today: string): Promise<AttentionItem[]> {
  if (boardRows.length === 0) return [];
  const ids = boardRows.map((b) => b.id);
  const { colsByBoard, picked, label, day } = await boardColumns(ctx, ids);
  const stuckByBoard = new Map(ids.map((id) => [id, picked.get(id)!.status ? stuckLabelIds(picked.get(id)!.status!) : new Set<string>()]));
  const stuckIds = [...new Set(ids.flatMap((id) => [...stuckByBoard.get(id)!]))];
  const highlighted = ids.filter((id) => picked.get(id)!.highlight);
  // Done items are left out in SQL too, so old finished work can't fill the candidate cap.
  const doneIds = [...new Set(ids.flatMap((id) => (picked.get(id)!.status ? [...doneLabelIds(picked.get(id)!.status!)] : [])))];
  const notDone = doneIds.length ? sql`(${label} is null or ${label} not in (${sql.join(doneIds.map((id) => sql`${id}`), sql`, `)}))` : undefined;

  const late = highlighted.length ? and(inArray(items.boardId, highlighted), sql`${day} < ${today}::text`) : undefined;
  const stuck = stuckIds.length ? sql`${label} in (${sql.join(stuckIds.map((id) => sql`${id}`), sql`, `)})` : undefined;
  if (!late && !stuck) return [];
  const rows = await ctx.tx.select({ id: items.id, name: items.name, boardId: items.boardId, values: items.values }).from(items)
    .where(and(ctx.own(items), inArray(items.boardId, ids), isNull(items.parentId), isNull(items.deletedAt), notDone, or(late, stuck)))
    .orderBy(sql`${day} asc nulls last`, asc(items.name))
    .limit(ATTENTION_CANDIDATES);

  const boardName = new Map(boardRows.map((b) => [b.id, b.name]));
  const userId = ctx.actor.userId;
  const out: AttentionItem[] = [];
  for (const r of rows) {
    const cols = colsByBoard.get(r.boardId)!;
    const p = picked.get(r.boardId)!;
    const values = r.values as Record<string, unknown>;
    const v = p.status ? values[p.status.id] : undefined;
    const label = p.status && typeof v === "string" ? labels(p.status).find((l) => l.id === v) : undefined;
    if (label && doneLabelIds(p.status!).has(label.id)) continue; // a Done label id shared by another board
    const date = itemDate(values, cols);
    const overdue = p.highlight && date !== null && date < today;
    const isStuck = label !== undefined && stuckByBoard.get(r.boardId)!.has(label.id);
    if (!overdue && !isStuck) continue;
    const assigneeIds = [...assigneesOf(values, cols)];
    out.push({
      id: r.id, name: r.name, boardId: r.boardId, boardName: boardName.get(r.boardId)!,
      date, overdue, status: label ? { id: label.id, name: label.name, color: label.color } : null,
      stuck: isStuck, assigneeIds, mine: userId !== null && userId !== undefined && assigneeIds.includes(userId),
    });
  }
  return out.sort((a, b) =>
    Number(b.mine) - Number(a.mine)
    || Number(b.overdue) - Number(a.overdue)
    || (a.date ?? "9999") .localeCompare(b.date ?? "9999")
    || a.name.localeCompare(b.name));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const valueKeys = (rec: Record<string, unknown> | null) =>
  Object.keys((rec?.values ?? {}) as Record<string, unknown>).filter((k) => UUID.test(k));

/** The latest changes to the workspace's items and boards (not deleted boards), newest first. */
async function recentActivity(ctx: ActionContext, workspaceId: string) {
  const rows = await ctx.tx.select({ entry: activity, itemName: items.name, boardId: boards.id, boardName: boards.name })
    .from(activity)
    .leftJoin(items, and(eq(activity.targetType, "item"), eq(items.id, activity.targetId), ctx.own(items)))
    .innerJoin(boards, and(eq(boards.id, sql`coalesce(${items.boardId}, ${activity.targetId})`), ctx.own(boards)))
    .where(and(ctx.own(activity), inArray(activity.targetType, ["item", "board"]), eq(boards.workspaceId, workspaceId), isNull(boards.deletedAt)))
    .orderBy(desc(activity.createdAt))
    .limit(ACTIVITY_ROWS);

  const keys = [...new Set(rows.flatMap((r) => [...valueKeys(r.entry.before ?? null), ...valueKeys(r.entry.after ?? null)]))];
  const titles = keys.length
    ? new Map((await ctx.tx.select({ id: columns.id, title: columns.title }).from(columns)
      .where(and(ctx.own(columns), inArray(columns.id, keys)))).map((c) => [c.id, c.title]))
    : new Map<string, string>();
  const rules = await ruleLabels(ctx, [...new Set(rows.flatMap((r) => (r.entry.automationId ? [r.entry.automationId] : [])))]);

  return rows.map(({ entry: e, itemName, boardId, boardName }) => {
    const touched = [...new Set([...valueKeys(e.before ?? null), ...valueKeys(e.after ?? null)])];
    return {
      id: e.id, actorId: e.actorId, via: e.via, automationLabel: e.automationId ? (rules.get(e.automationId) ?? null) : null,
      action: e.action, createdAt: e.createdAt.toISOString(), undoneAt: e.undoneAt?.toISOString() ?? null,
      before: e.before ?? null, after: e.after ?? null,
      boardId, boardName,
      item: e.targetType === "item" && itemName !== null ? { id: e.targetId, name: itemName } : null,
      columnTitles: Object.fromEntries(touched.flatMap((k) => (titles.has(k) ? [[k, titles.get(k)!]] : []))),
    };
  });
}

export const workspacesOverview = defineAction({
  name: "workspaces.overview",
  description: "How a workspace is doing: totals over its boards (items, done, overdue, due this week, stuck), overdue and stuck items (the caller's first, up to 50, with the total), and the 15 latest changes to its items and boards. Use it to answer what's late, stuck or recently changed in a workspace. Stuck means a red, not-Done label on the board's Status column (its first status column not titled Priority).",
  input: z.object({ workspaceId: z.uuid() }),
  output: z.object({
    summary: SummarySchema,
    needsAttention: z.object({ total: z.number(), items: z.array(AttentionItemSchema) }),
    activity: z.array(OverviewActivitySchema),
  }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const ws = await loadWorkspace(ctx, input.workspaceId);
    const boardRows = await ctx.tx.select().from(boards)
      .where(and(ctx.own(boards), eq(boards.workspaceId, ws.id), isNull(boards.deletedAt)))
      .orderBy(asc(boards.position), asc(boards.createdAt));
    const today = await callerToday(ctx);
    const summaries = await boardSummariesWithAttention(ctx, boardRows, today);
    const total = (pick: (s: (typeof summaries)[number]) => number) => summaries.reduce((sum, s) => sum + pick(s), 0);
    const attention = await needsAttention(ctx, boardRows, today);
    return {
      summary: {
        boards: boardRows.length, items: total((s) => s.itemCount), withStatus: total((s) => (s.status ? s.itemCount : 0)),
        done: total((s) => s.done), overdue: total((s) => s.overdue), dueThisWeek: total((s) => s.dueThisWeek), stuck: total((s) => s.stuck),
      },
      needsAttention: { total: total((s) => s.overdue + s.stuck - s.overdueStuck), items: attention.slice(0, ATTENTION_ROWS) },
      activity: await recentActivity(ctx, ws.id),
    };
  },
});
