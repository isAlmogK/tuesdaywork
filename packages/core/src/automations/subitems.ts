import { and, eq, isNull } from "drizzle-orm";
import { columns, items } from "../db/schema/work.ts";
import { chosenDoneLabelIds } from "../my-work/assignment.ts";
import type { ActionContext } from "../runtime/types.ts";

interface Col { id: string; type: string; position: number; settings: Record<string, unknown> }

/** How a subitem counts as done: one of the done labels a subitem Status column chooses (doneLabelIds, or the older
 *  doneLabelId), else a checked Checkbox column. Null: neither. */
export function subitemDoneTest(cols: Col[]): ((values: Record<string, unknown>) => boolean) | null {
  const sorted = [...cols].sort((a, b) => a.position - b.position);
  for (const c of sorted) {
    if (c.type !== "status") continue;
    const done = chosenDoneLabelIds({ ...c, scope: "subitem" });
    if (done && done.size > 0) return (v) => typeof v[c.id] === "string" && done.has(v[c.id] as string);
  }
  const box = sorted.find((c) => c.type === "checkbox");
  if (box) return (v) => v[box.id] === true;
  return null;
}

/**
 * Emits item.subitems_done for the parent when a subitem change leaves every live subitem done. `before` is the changed
 * (or deleted) subitem's values before the change: if it was already done, nothing became done.
 */
export async function emitSubitemsDone(ctx: ActionContext, change: { parentId: string; boardId: string; before: Record<string, unknown>; activityId: string }): Promise<void> {
  const cols = await ctx.tx.select().from(columns)
    .where(and(ctx.own(columns), eq(columns.boardId, change.boardId), eq(columns.scope, "subitem")));
  const done = subitemDoneTest(cols);
  if (!done || done(change.before)) return;
  const subs = await ctx.tx.select({ values: items.values }).from(items)
    .where(and(ctx.own(items), eq(items.parentId, change.parentId), isNull(items.deletedAt)));
  if (subs.length === 0 || !subs.every((s) => done(s.values))) return;
  ctx.emit("item.subitems_done", { itemId: change.parentId, boardId: change.boardId, parentId: null, activityId: change.activityId });
}
