import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { folders } from "../db/schema/docs.ts";
import { activity, boards, groups, items } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { conflict, notFound } from "../runtime/errors.ts";
import { ruleLabels } from "./automations.ts";
import { restoreDoc } from "./docs.ts";
import { restoreFile, restoreText } from "./files.ts";
import { restoreFolder } from "./folders.ts";

const Id = z.uuid();
const ActivityRow = z.object({
  id: z.string(), actorId: z.string().nullable(), via: z.string(), action: z.string(), targetType: z.string(), targetId: z.string(),
  before: z.record(z.string(), z.unknown()).nullable(), after: z.record(z.string(), z.unknown()).nullable(),
  undoneAt: z.string().nullable(), createdAt: z.string(),
  /** The rule that made the change, and its name or sentence (null once the rule is deleted). */
  automationId: z.string().nullable(), automationLabel: z.string().nullable(),
});
const toRow = (r: typeof activity.$inferSelect, labels: Map<string, string>) => ({
  id: r.id, actorId: r.actorId, via: r.via, action: r.action, targetType: r.targetType, targetId: r.targetId,
  before: r.before ?? null, after: r.after ?? null, undoneAt: r.undoneAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString(),
  automationId: r.automationId ?? null, automationLabel: r.automationId ? (labels.get(r.automationId) ?? null) : null,
});

const UNDOABLE = new Set(["items.update", "items.move", "items.delete", "boards.delete", "folders.delete", "docs.delete", "files.delete", "files.updateText"]);
const gone = () => conflict("The target no longer exists or can't be restored");

export const activityList = defineAction({
  name: "activity.list",
  description: "List recent changes (who, via what, before and after), newest first. Filter by targetId (an item or board id).",
  input: z.object({ targetId: Id.optional(), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ entries: z.array(ActivityRow) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const rows = await ctx.tx.select().from(activity)
      .where(and(ctx.own(activity), input.targetId ? eq(activity.targetId, input.targetId) : undefined))
      .orderBy(desc(activity.createdAt)).limit(input.limit);
    const labels = await ruleLabels(ctx, [...new Set(rows.flatMap((r) => (r.automationId ? [r.automationId] : [])))]);
    return { entries: rows.map((r) => toRow(r, labels)) };
  },
});

export const activityUndo = defineAction({
  name: "activity.undo",
  description: "Undo a change from the activity log. Works for items.update, items.move, items.delete (restores the subitems deleted with the item), boards.delete, folders.delete (restores what it deleted), docs.delete, files.delete (puts the file back in its Files cell) and files.updateText (unless the file was saved again since). Fails with conflict if the target no longer exists.",
  input: z.object({ activityId: Id }),
  output: z.object({ undone: z.literal(true) }),
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const [entry] = await ctx.tx.select().from(activity).where(and(ctx.own(activity), eq(activity.id, input.activityId)));
    if (!entry) throw notFound("Activity entry");
    if (entry.undoneAt) throw conflict("This change was already undone");
    if (!UNDOABLE.has(entry.action)) throw conflict(`${entry.action} cannot be undone`);
    const before = entry.before ?? {};
    const after = entry.after ?? {};
    const now = new Date();
    // Each branch checks that a row was restored, so a missing target fails instead of reporting success.
    let restored: { id: string }[] = [];

    if (entry.action === "items.update") {
      restored = await ctx.tx.update(items).set({ name: before.name as string, values: before.values as Record<string, unknown>, updatedAt: now })
        .where(and(ctx.own(items), eq(items.id, entry.targetId))).returning({ id: items.id });
    } else if (entry.action === "items.move") {
      const groupId = before.groupId as string;
      const [item] = await ctx.tx.select({ boardId: items.boardId }).from(items).where(and(ctx.own(items), eq(items.id, entry.targetId)));
      if (!item) throw gone();
      const [group] = await ctx.tx.select({ id: groups.id }).from(groups)
        .where(and(ctx.own(groups), eq(groups.id, groupId), eq(groups.boardId, item.boardId)));
      if (!group) throw gone();
      restored = await ctx.tx.update(items).set({ groupId, position: before.position as number, updatedAt: now })
        .where(and(ctx.own(items), eq(items.id, entry.targetId))).returning({ id: items.id });
      await ctx.tx.update(items).set({ groupId })
        .where(and(ctx.own(items), eq(items.parentId, entry.targetId)));
    } else if (entry.action === "items.delete") {
      restored = await ctx.tx.update(items).set({ deletedAt: null, updatedAt: now })
        .where(and(ctx.own(items), eq(items.id, entry.targetId))).returning({ id: items.id });
      const subitemIds = Array.isArray(after.subitemIds) ? (after.subitemIds as string[]) : [];
      if (restored.length && subitemIds.length) {
        await ctx.tx.update(items).set({ deletedAt: null, updatedAt: now })
          .where(and(ctx.own(items), inArray(items.id, subitemIds), eq(items.parentId, entry.targetId)));
      }
    } else if (entry.action === "boards.delete") {
      const back = await ctx.tx.update(boards).set({ deletedAt: null, updatedAt: now })
        .where(and(ctx.own(boards), eq(boards.id, entry.targetId))).returning({ id: boards.id, folderId: boards.folderId });
      restored = back;
      // A board whose folder was deleted since comes back at the top of its workspace.
      const folderId = back[0]?.folderId;
      if (folderId) {
        const [folder] = await ctx.tx.select({ id: folders.id }).from(folders).where(and(ctx.own(folders), eq(folders.id, folderId), isNull(folders.deletedAt)));
        if (!folder) await ctx.tx.update(boards).set({ folderId: null }).where(and(ctx.own(boards), eq(boards.id, entry.targetId)));
      }
    } else if (entry.action === "folders.delete") {
      restored = (await restoreFolder(ctx, entry.targetId, after)) ? [{ id: entry.targetId }] : [];
    } else if (entry.action === "docs.delete") {
      restored = (await restoreDoc(ctx, entry.targetId)) ? [{ id: entry.targetId }] : [];
    } else if (entry.action === "files.delete") {
      restored = (await restoreFile(ctx, entry.targetId)) ? [{ id: entry.targetId }] : [];
    } else if (entry.action === "files.updateText") {
      restored = (await restoreText(ctx, entry.targetId, after, before)) ? [{ id: entry.targetId }] : [];
    }
    if (restored.length === 0) throw gone();

    await ctx.tx.update(activity).set({ undoneAt: now }).where(and(ctx.own(activity), eq(activity.id, entry.id)));
    await ctx.log({ action: "activity.undo", targetType: entry.targetType, targetId: entry.targetId, after: { undid: entry.id, action: entry.action } });
    ctx.emit("activity.undone", { activityId: entry.id, action: entry.action, targetId: entry.targetId });
    return { undone: true as const };
  },
});
