import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { files } from "../db/schema/docs.ts";
import { comments } from "../db/schema/work.ts";
import { notifyComment } from "../notify.ts";
import { defineAction } from "../runtime/define.ts";
import { invalid } from "../runtime/errors.ts";
import { FileSchema, type FileInfo, isDraft, toFile } from "./files.ts";
import { loadItem } from "./items.ts";
import { memberIds } from "./members.ts";

const Id = z.uuid();
/** Files one update may carry. */
export const MAX_FILES_PER_COMMENT = 10;
export const CommentSchema = z.object({
  /** Null when the author deleted their account. */
  id: z.string(), itemId: z.string(), authorId: z.string().nullable(), body: z.string(), mentions: z.array(z.string()), createdAt: z.string(),
  files: z.array(FileSchema),
});
const toComment = (r: typeof comments.$inferSelect, attached: FileInfo[]) => ({
  id: r.id, itemId: r.itemId, authorId: r.authorId, body: r.body, mentions: r.mentions, createdAt: r.createdAt.toISOString(), files: attached,
});

export const commentsCreate = defineAction({
  name: "comments.create",
  description: "Post a markdown comment (update) on an item. mentions is a list of user ids to notify. To attach files (at most " +
    `${MAX_FILES_PER_COMMENT}), upload each with files.upload { itemId, forUpdate: true } first and pass their ids in fileIds; ` +
    "the body may be empty when fileIds is not.",
  input: z.object({
    itemId: Id, body: z.string().max(20_000), mentions: z.array(z.string()).max(20).optional(),
    fileIds: z.array(Id).max(MAX_FILES_PER_COMMENT, `An update holds at most ${MAX_FILES_PER_COMMENT} files`).optional(),
  }),
  output: CommentSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const fileIds = [...new Set(input.fileIds ?? [])];
    if (!input.body.trim() && fileIds.length === 0) throw invalid("Write something or attach a file");
    const item = await loadItem(ctx, input.itemId);
    const mentions = input.mentions ?? [];
    if (mentions.length) {
      const members = await memberIds(ctx);
      const bad = mentions.filter((m) => !members.has(m));
      if (bad.length) throw invalid(`Mentioned users are not members of this account: ${bad.join(", ")}`);
    }
    if (fileIds.length) {
      // Locked, so two posts can't take the same draft: the second sees it posted and fails.
      const drafts = await ctx.tx.select({ id: files.id }).from(files)
        .where(and(ctx.own(files), inArray(files.id, fileIds), eq(files.itemId, item.id), isDraft(), isNull(files.deletedAt),
          eq(files.uploadedBy, ctx.actor.userId)))
        .for("update");
      if (drafts.length !== fileIds.length) {
        throw invalid("Attach only files you uploaded for an update on this item (files.upload with forUpdate) and haven't posted yet");
      }
    }
    const [row] = await ctx.tx.insert(comments).values({ accountId: ctx.accountId, itemId: item.id, authorId: ctx.actor.userId, body: input.body, mentions }).returning();
    const linked = fileIds.length
      ? await ctx.tx.update(files).set({ commentId: row!.id, draftAt: null }).where(and(ctx.own(files), inArray(files.id, fileIds))).returning()
      : [];
    const attached = fileIds.map((id) => toFile(linked.find((f) => f.id === id)!));
    await ctx.log({ action: "comments.create", targetType: "item", targetId: item.id, after: { commentId: row!.id, fileCount: attached.length } });
    await notifyComment(ctx, { id: item.id, boardId: item.boardId, parentId: item.parentId, name: item.name },
      { id: row!.id, body: input.body, mentions, values: item.values, fileCount: attached.length });
    ctx.emit("comment.created", { commentId: row!.id, itemId: item.id, boardId: item.boardId, parentId: item.parentId, mentions });
    return toComment(row!, attached);
  },
});

export const commentsList = defineAction({
  name: "comments.list",
  description: "List an item's comments, oldest first, each with its attached files.",
  input: z.object({ itemId: Id }),
  output: z.object({ comments: z.array(CommentSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const item = await loadItem(ctx, input.itemId);
    const rows = await ctx.tx.select().from(comments).where(and(ctx.own(comments), eq(comments.itemId, item.id))).orderBy(asc(comments.createdAt));
    const fileRows = rows.length
      ? await ctx.tx.select().from(files)
        .where(and(ctx.own(files), inArray(files.commentId, rows.map((r) => r.id)), isNull(files.deletedAt))).orderBy(asc(files.createdAt))
      : [];
    return { comments: rows.map((r) => toComment(r, fileRows.filter((f) => f.commentId === r.id).map(toFile))) };
  },
});
