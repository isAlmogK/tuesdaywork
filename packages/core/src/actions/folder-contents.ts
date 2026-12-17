import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { docs, files, folders } from "../db/schema/docs.ts";
import { boards } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { BoardSummarySchema, boardSummaries, callerToday } from "./board-summaries.ts";
import { DocSummarySchema, toDocSummary } from "./docs.ts";
import { FileSchema, toFile } from "./files.ts";
import { FolderSchema, folderPath, loadFolder, toFolder } from "./folders.ts";

// Its own file: folders.ts can't import docs.ts and files.ts, which import it.
export const foldersGet = defineAction({
  name: "folders.get",
  description: "Get a folder with its path (top folder first), its boards (in their order, each with its item count, not counting subitems, when an item or the board last changed, its Status column's count per label (the first status column not titled Priority) and how many items are overdue), subfolders, docs and files.",
  input: z.object({ folderId: z.uuid() }),
  output: z.object({
    folder: FolderSchema, path: z.array(z.object({ id: z.string(), name: z.string() })),
    boards: z.array(BoardSummarySchema), folders: z.array(FolderSchema), docs: z.array(DocSummarySchema), files: z.array(FileSchema),
  }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const folder = await loadFolder(ctx, input.folderId);
    const children = await ctx.tx.select().from(folders)
      .where(and(ctx.own(folders), eq(folders.parentId, folder.id), isNull(folders.deletedAt))).orderBy(asc(folders.position), asc(folders.createdAt));
    const boardRows = await ctx.tx.select().from(boards)
      .where(and(ctx.own(boards), eq(boards.folderId, folder.id), isNull(boards.deletedAt))).orderBy(asc(boards.position), asc(boards.createdAt));
    const boardList = await boardSummaries(ctx, boardRows, await callerToday(ctx));
    const docRows = await ctx.tx.select().from(docs)
      .where(and(ctx.own(docs), eq(docs.folderId, folder.id), isNull(docs.deletedAt))).orderBy(asc(docs.title));
    const fileRows = await ctx.tx.select().from(files)
      .where(and(ctx.own(files), eq(files.folderId, folder.id), isNull(files.deletedAt))).orderBy(asc(files.createdAt));
    return {
      folder: toFolder(folder), path: await folderPath(ctx, folder),
      boards: boardList, folders: children.map(toFolder), docs: docRows.map(toDocSummary), files: fileRows.map(toFile),
    };
  },
});
