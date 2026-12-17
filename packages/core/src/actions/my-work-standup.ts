import { and, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { activity } from "../db/schema/work.ts";
import { doneLabelIds, isDone, itemDate, statusColumnOf, type ColumnLike } from "../my-work/assignment.ts";
import { addDays, localDay, zonedTime } from "../my-work/days.ts";
import { boardColumns, loadMyItems, type MyItemRow } from "../my-work/load.ts";
import { standupWindow } from "../my-work/standup.ts";
import { defineAction } from "../runtime/define.ts";
import { buildMyWork } from "./my-work.ts";
import { effectiveTimeZone, loadPrefs } from "./prefs.ts";

const Line = z.object({
  id: z.string(), name: z.string(), boardId: z.string(), boardName: z.string(), parentName: z.string().nullable(), date: z.string().nullable(),
});

export const myWorkStandup = defineAction({
  name: "myWork.standup",
  description: "Your standup report for a day (date, YYYY-MM-DD; default today). done: your items whose first Status column changed to a done label between the start of your previous standup day and now (or the end of a past date), and that are still done. planned: your open items in today's plan or Focus, or dated on or before your next standup day (overdue included). blocked: your On hold items. Standup days are prefs.standupDays (ISO weekdays, 1 = Monday); days overrides them for this call. With none set, it covers the last 7 days and plans 7 days ahead. Hidden boards are left out.",
  input: z.object({ date: z.iso.date().optional(), days: z.array(z.number().int().min(1).max(7)).max(7).optional() }),
  output: z.object({
    from: z.string(), to: z.string(), next: z.string(),
    done: z.array(Line.extend({ doneAt: z.string() })), planned: z.array(Line), blocked: z.array(Line),
  }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const now = new Date();
    const prefs = await loadPrefs(ctx);
    const timeZone = effectiveTimeZone(prefs);
    const today = localDay(now, timeZone);
    const day = input.date ?? today;
    const { from, next } = standupWindow(input.days ?? prefs.standupDays, day);
    const start = zonedTime(from, 0, timeZone);
    const end = day >= today ? now : zonedTime(addDays(day, 1), 0, timeZone);

    const hidden = new Set(prefs.hiddenBoardIds);
    const rows = (await loadMyItems(ctx, ctx.actor.userId)).filter((r) => !hidden.has(r.item.boardId));
    const colsByBoard = await boardColumns(ctx, [...new Set(rows.map((r) => r.item.boardId))]);
    const colsOf = (r: MyItemRow) =>
      (colsByBoard.get(r.item.boardId) ?? []).filter((c) => c.scope === (r.item.parentId ? "subitem" : "item")) as ColumnLike[];
    const line = (r: MyItemRow) => ({
      id: r.item.id, name: r.item.name, boardId: r.item.boardId, boardName: r.boardName, parentName: r.parentName,
      date: itemDate(r.item.values, colsOf(r)),
    });

    // Done: an items.update in the window that moved the first Status column from a non-done label to a done one, on
    // an item that is still done. items.bulkUpdate and automations log items.update per item. A status change bumps
    // updatedAt, so only items updated since the window opened can have one.
    const doneNow = new Map(rows.filter((r) => r.item.updatedAt >= start && isDone(r.item.values, colsOf(r))).map((r) => [r.item.id, r]));
    const entries = doneNow.size
      ? await ctx.tx.select({ targetId: activity.targetId, before: activity.before, after: activity.after, createdAt: activity.createdAt })
        .from(activity)
        .where(and(
          ctx.own(activity), eq(activity.action, "items.update"), inArray(activity.targetId, [...doneNow.keys()]),
          isNull(activity.undoneAt), gte(activity.createdAt, start), lt(activity.createdAt, end),
        ))
      : [];
    const doneAt = new Map<string, Date>();
    for (const e of entries) {
      const r = doneNow.get(e.targetId)!;
      const status = statusColumnOf(colsOf(r));
      if (!status) continue;
      const done = doneLabelIds(status);
      const labelIn = (rec: Record<string, unknown> | null) => (rec?.values as Record<string, unknown> | undefined)?.[status.id];
      const was = labelIn(e.before);
      const is = labelIn(e.after);
      if (typeof is !== "string" || !done.has(is) || (typeof was === "string" && done.has(was))) continue;
      const seen = doneAt.get(e.targetId);
      if (!seen || e.createdAt > seen) doneAt.set(e.targetId, e.createdAt);
    }
    const doneLines = [...doneAt.entries()]
      .sort((x, y) => x[1].getTime() - y[1].getTime())
      .map(([id, at]) => ({ ...line(doneNow.get(id)!), doneAt: at.toISOString() }));

    // Planned and blocked: My Work's own open items (hidden boards already left out there).
    const work = await buildMyWork(ctx, now);
    const held = new Set(work.onHold);
    const chosen = new Set([...(work.plan.itemIds ?? []), ...work.focus.map((f) => f.itemId)]);
    const toLine = (i: (typeof work.items)[number]) => ({ id: i.id, name: i.name, boardId: i.boardId, boardName: i.boardName, parentName: i.parentName, date: i.date });
    const planned = work.items
      .filter((i) => !held.has(i.id) && (chosen.has(i.id) || (i.date !== null && i.date <= next)))
      .sort((x, y) => (x.date ?? "9999").localeCompare(y.date ?? "9999") || x.name.localeCompare(y.name))
      .map(toLine);
    const blocked = work.items.filter((i) => held.has(i.id)).map(toLine);
    return { from, to: end.toISOString(), next, done: doneLines, planned, blocked };
  },
});
