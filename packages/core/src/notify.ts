// packages/core/src/notify.ts
import { and, eq } from "drizzle-orm";
import { columns } from "./db/schema/work.ts";
import { notifications, type NotificationKind } from "./db/schema/my-work.ts";
import { assigneesOf, type ColumnLike } from "./my-work/assignment.ts";
import type { ActionContext } from "./runtime/types.ts";

interface ItemRef { id: string; boardId: string; parentId: string | null; name: string }

const SNIPPET = 140;
const snippet = (text: string) => (text.length > SNIPPET ? `${text.slice(0, SNIPPET - 1)}…` : text);

async function scopeColumns(ctx: ActionContext, item: ItemRef): Promise<ColumnLike[]> {
  const rows = await ctx.tx.select().from(columns)
    .where(and(ctx.own(columns), eq(columns.boardId, item.boardId), eq(columns.scope, item.parentId ? "subitem" : "item")));
  return rows.map((r) => ({ id: r.id, type: r.type, scope: r.scope, position: r.position, settings: r.settings }));
}

async function insert(ctx: ActionContext, rows: { userId: string; kind: NotificationKind; itemId: string; commentId?: string; summary: string }[]) {
  const others = rows.filter((r) => r.userId !== ctx.actor.userId);
  if (others.length === 0) return;
  await ctx.tx.insert(notifications).values(others.map((r) => ({
    accountId: ctx.accountId, userId: r.userId, kind: r.kind, itemId: r.itemId,
    actorId: ctx.actor.userId, commentId: r.commentId ?? null, summary: r.summary, emailState: "pending" as const,
  })));
  for (const userId of new Set(others.map((r) => r.userId))) ctx.emit("my_work.changed", { myWorkUserId: userId });
}

/** Everyone newly added to a counted People column gets "assigned". Assignees before and after hear about the change. */
export async function notifyAssignments(ctx: ActionContext, item: ItemRef, before: Record<string, unknown>, after: Record<string, unknown>) {
  const cols = await scopeColumns(ctx, item);
  const was = assigneesOf(before, cols);
  const now = assigneesOf(after, cols);
  const added = [...now].filter((u) => !was.has(u));
  await insert(ctx, added.map((userId) => ({ userId, kind: "assigned", itemId: item.id, summary: item.name })));
  for (const userId of new Set([...was, ...now])) if (!added.includes(userId)) ctx.emit("my_work.changed", { myWorkUserId: userId });
}

/** Mentioned users get "mention"; the item's other assignees get "comment". An update with only files reads "attached N files". */
export async function notifyComment(
  ctx: ActionContext, item: ItemRef, comment: { id: string; body: string; mentions: string[]; values: Record<string, unknown>; fileCount?: number },
) {
  const cols = await scopeColumns(ctx, item);
  const mentioned = new Set(comment.mentions);
  const assignees = [...assigneesOf(comment.values, cols)].filter((u) => !mentioned.has(u));
  const files = comment.fileCount ?? 0;
  const summary = comment.body.trim() || files === 0 ? snippet(comment.body) : `attached ${files} file${files === 1 ? "" : "s"}`;
  await insert(ctx, [
    ...[...mentioned].map((userId) => ({ userId, kind: "mention" as const, itemId: item.id, commentId: comment.id, summary })),
    ...assignees.map((userId) => ({ userId, kind: "comment" as const, itemId: item.id, commentId: comment.id, summary })),
  ]);
}
