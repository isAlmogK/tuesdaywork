import { and, count, eq, max } from "drizzle-orm";
import { z } from "zod";
import { groups, items } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { conflict, invalid, notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { GroupSchema, loadBoard, toGroup } from "./boards.ts";

const Id = z.uuid();

export async function loadGroup(ctx: ActionContext, groupId: string) {
  const [row] = await ctx.tx.select().from(groups).where(and(ctx.own(groups), eq(groups.id, groupId)));
  if (!row) throw notFound("Group");
  await loadBoard(ctx, row.boardId);
  return row;
}

export const groupsCreate = defineAction({
  name: "groups.create",
  description: "Add a group (section) to a board. It is added at the bottom.",
  input: z.object({ boardId: Id, name: z.string().min(1).max(100), color: z.string().max(20).optional() }),
  output: GroupSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const board = await loadBoard(ctx, input.boardId);
    const [{ top } = { top: 0 }] = await ctx.tx.select({ top: max(groups.position) }).from(groups).where(and(ctx.own(groups), eq(groups.boardId, board.id)));
    const [row] = await ctx.tx.insert(groups).values({ accountId: ctx.accountId, boardId: board.id, name: input.name, color: input.color ?? "gray", position: (top ?? 0) + 1 }).returning();
    await ctx.log({ action: "groups.create", targetType: "group", targetId: row!.id, after: { name: row!.name } });
    return toGroup(row!);
  },
});

export const groupsUpdate = defineAction({
  name: "groups.update",
  description: "Rename, recolor or reorder a group.",
  input: z.object({ groupId: Id, name: z.string().min(1).max(100).optional(), color: z.string().max(20).optional(), position: z.number().optional() }),
  output: GroupSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const before = await loadGroup(ctx, input.groupId);
    const [row] = await ctx.tx.update(groups)
      .set({ name: input.name ?? before.name, color: input.color ?? before.color, position: input.position ?? before.position, updatedAt: new Date() })
      .where(and(ctx.own(groups), eq(groups.id, before.id))).returning();
    await ctx.log({ action: "groups.update", targetType: "group", targetId: before.id, before: { name: before.name, color: before.color, position: before.position }, after: { name: row!.name, color: row!.color, position: row!.position } });
    return toGroup(row!);
  },
});

export const groupsDelete = defineAction({
  name: "groups.delete",
  description: "Delete a group. If it has items, including deleted items that can still be restored, pass either moveItemsTo " +
    "(another group on the same board) or deleteItems: true, which deletes the items and their subitems with the group " +
    "for good (activity.undo can't restore them). Ask the user to confirm first, saying how many items go with it.",
  input: z.object({ groupId: Id, moveItemsTo: Id.optional(), deleteItems: z.boolean().optional() }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    if (input.moveItemsTo && input.deleteItems) throw invalid("Pass moveItemsTo or deleteItems, not both");
    const group = await loadGroup(ctx, input.groupId);
    // Count deleted items too: deleting the group would cascade to them and break their undo.
    const [{ n, deleted } = { n: 0, deleted: 0 }] = await ctx.tx.select({ n: count(), deleted: count(items.deletedAt) }).from(items)
      .where(and(ctx.own(items), eq(items.groupId, group.id)));
    if (n > 0 && input.moveItemsTo) {
      const target = await loadGroup(ctx, input.moveItemsTo);
      if (target.boardId !== group.boardId || target.id === group.id) throw conflict("moveItemsTo must be a different group on the same board");
      await ctx.tx.update(items).set({ groupId: target.id }).where(and(ctx.own(items), eq(items.groupId, group.id)));
    } else if (n > 0 && !input.deleteItems) {
      const note = deleted > 0 ? ` (${deleted} of them deleted but restorable)` : "";
      throw conflict(`Group "${group.name}" has ${n} items${note}. Pass moveItemsTo with another group's id, or deleteItems: true to delete them with it.`);
    }
    // With deleteItems the rows cascade: items (and subitems, which share the group), their updates and file rows.
    await ctx.tx.delete(groups).where(and(ctx.own(groups), eq(groups.id, group.id)));
    const removed = input.deleteItems ? n - deleted : 0;
    await ctx.log({ action: "groups.delete", targetType: "group", targetId: group.id, before: { name: group.name, color: group.color, position: group.position, items: removed } });
    return { deleted: true as const };
  },
});
