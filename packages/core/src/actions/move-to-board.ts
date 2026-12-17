import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { type BoardShape, carryPlan, displayValue } from "../automation-text.ts";
import { boardColumns, type Carried, type CarryColumn, carryValues, type Dropped, teamMembers } from "../columns/carry.ts";
import { files } from "../db/schema/docs.ts";
import { comments, groups, items } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { loadBoard } from "./boards.ts";
import { loadGroup } from "./groups.ts";
import { ItemSchema, loadItem, nextPosition, toItemWithCount } from "./items.ts";

const Id = z.uuid();

async function targetGroup(ctx: ActionContext, boardId: string, groupId: string | undefined): Promise<string> {
  if (groupId) {
    const group = await loadGroup(ctx, groupId);
    if (group.boardId !== boardId) throw invalid("groupId must be a group on the target board");
    return group.id;
  }
  const [first] = await ctx.tx.select({ id: groups.id }).from(groups)
    .where(and(ctx.own(groups), eq(groups.boardId, boardId))).orderBy(asc(groups.position)).limit(1);
  if (!first) throw invalid("The target board has no groups. Create one with groups.create first.");
  return first.id;
}

/** Files of the item and its subitems follow it: matched Files columns, else no column (still on the item). */
async function rehomeFiles(ctx: ActionContext, itemIds: string[], fromCols: CarryColumn[], toCols: CarryColumn[], workspaceId: string) {
  const columnFor = new Map(carryPlan(fromCols, toCols).filter((p) => p.from.type === "files").map((p) => [p.from.id, p.to?.id ?? null]));
  const rows = await ctx.tx.select({ id: files.id, columnId: files.columnId }).from(files).where(and(ctx.own(files), inArray(files.itemId, itemIds)));
  for (const f of rows) {
    await ctx.tx.update(files).set({ workspaceId, columnId: f.columnId ? (columnFor.get(f.columnId) ?? null) : null })
      .where(and(ctx.own(files), eq(files.id, f.id)));
  }
}

async function fileNames(ctx: ActionContext, carried: Carried[]): Promise<Map<string, string>> {
  const ids = carried.flatMap((c) => c.dropped.filter((d) => d.column.type === "files" && Array.isArray(d.value)).flatMap((d) => (d.value as unknown[]).map(String)));
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select({ id: files.id, name: files.name }).from(files).where(and(ctx.own(files), inArray(files.id, ids)));
  return new Map(rows.map((r) => [r.id, r.name]));
}

export const itemsMoveToBoard = defineAction({
  name: "items.moveToBoard",
  description:
    "Move an item, with its subitems, to another board in this team (groupId defaults to that board's first group). Values carry over to columns " +
    "with the same title and type (Status, Priority and Dropdown by label name); anything that can't is added as one comment on the item and listed " +
    "in notCarried. The item keeps its id, comments, files and activity. Use items.move to change groups on the same board.",
  input: z.object({ itemId: Id, boardId: Id, groupId: Id.optional() }),
  output: ItemSchema.extend({ notCarried: z.array(z.string()) }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const row = await loadItem(ctx, input.itemId);
    if (row.parentId) throw invalid("Subitems move with their parent item");
    if (row.boardId === input.boardId) throw invalid("The item is already on this board. Use items.move to change its group.");
    const from = await loadBoard(ctx, row.boardId);
    const target = await loadBoard(ctx, input.boardId);
    const groupId = await targetGroup(ctx, target.id, input.groupId);
    const fromCols = await boardColumns(ctx, from.id);
    const toCols = await boardColumns(ctx, target.id);
    const members = await teamMembers(ctx);
    const memberIds = new Set(members.map((m) => m.userId));
    const scoped = (cols: CarryColumn[], scope: "item" | "subitem") => cols.filter((c) => c.scope === scope);

    const subs = await ctx.tx.select().from(items)
      .where(and(ctx.own(items), eq(items.parentId, row.id), isNull(items.deletedAt))).orderBy(asc(items.position));
    const carried = carryValues(scoped(fromCols, "item"), scoped(toCols, "item"), row.values, memberIds, { files: true });
    const subCarried = subs.map((sub) => ({ sub, ...carryValues(scoped(fromCols, "subitem"), scoped(toCols, "subitem"), sub.values, memberIds, { files: true }) }));

    const now = new Date();
    const position = await nextPosition(ctx, groupId, null);
    const [updated] = await ctx.tx.update(items).set({ boardId: target.id, groupId, position, values: carried.values, updatedAt: now })
      .where(and(ctx.own(items), eq(items.id, row.id))).returning();
    for (const { sub, values } of subCarried) {
      await ctx.tx.update(items).set({ boardId: target.id, groupId, values, updatedAt: now }).where(and(ctx.own(items), eq(items.id, sub.id)));
    }
    await rehomeFiles(ctx, [row.id, ...subs.map((s) => s.id)], fromCols, toCols, target.workspaceId);

    const shape: BoardShape = { name: from.name, columns: fromCols, groups: [], members };
    const names = await fileNames(ctx, [carried, ...subCarried]);
    const say = (d: Dropped) => (d.column.type === "files" && Array.isArray(d.value)
      ? d.value.map((id) => names.get(String(id)) ?? "a file").join(", ")
      : displayValue(d.column, d.value, shape));
    const notCarried = [
      ...carried.dropped.map((d) => `${d.column.title}: ${say(d)}`),
      ...subCarried.flatMap(({ sub, dropped }) => dropped.map((d) => `${sub.name} › ${d.column.title}: ${say(d)}`)),
    ];
    if (notCarried.length > 0) {
      // Written here, in the move's transaction, without a comment.created event: it shouldn't fire comment rules.
      await ctx.tx.insert(comments).values({
        accountId: ctx.accountId, itemId: row.id, authorId: ctx.actor.userId, body: `Not carried over from ${from.name}: ${notCarried.join("; ")}`,
      });
    }
    const activityId = await ctx.log({
      action: "items.moveToBoard", targetType: "item", targetId: row.id,
      before: { boardId: from.id, boardName: from.name, groupId: row.groupId, values: row.values },
      after: { boardId: target.id, boardName: target.name, groupId, values: carried.values },
    });
    ctx.emit("item.moved_to_board", { itemId: row.id, boardId: target.id, fromBoardId: from.id, groupId, parentId: null, activityId });
    return { ...(await toItemWithCount(ctx, updated!)), notCarried };
  },
});
