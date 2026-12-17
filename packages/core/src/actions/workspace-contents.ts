import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { docs, files, folders } from "../db/schema/docs.ts";
import { boards } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { type BoardSummary, BoardSummarySchema, boardSummaries, callerToday } from "./board-summaries.ts";
import { DocSummarySchema, toDocSummary } from "./docs.ts";
import { FileSchema, toFile } from "./files.ts";
import { type Folder, FolderSchema, toFolder } from "./folders.ts";
import { WorkspaceSchema, loadWorkspace, toWorkspace } from "./workspaces.ts";

/** A folder on the workspace page: its ancestors' names (outermost first), its own boards and its own docs. */
export const WorkspaceFolderSchema = FolderSchema.extend({
  path: z.array(z.string()), boards: z.array(BoardSummarySchema), docs: z.array(DocSummarySchema),
});
type WorkspaceFolder = z.infer<typeof WorkspaceFolderSchema>;
type DocSummary = z.infer<typeof DocSummarySchema>;

/** Depth-first tree order: each folder, then its subfolders; siblings in the order given (position, then createdAt).
 *  A folder whose parent isn't in the list is left out with everything under it. */
function folderTree(list: Folder[], boardsOf: (folderId: string) => BoardSummary[], docsOf: (folderId: string) => DocSummary[]): WorkspaceFolder[] {
  const children = new Map<string | null, Folder[]>();
  for (const f of list) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
  const out: WorkspaceFolder[] = [];
  const walk = (parentId: string | null, path: string[]) => {
    for (const f of children.get(parentId) ?? []) {
      out.push({ ...f, path, boards: boardsOf(f.id), docs: docsOf(f.id) });
      walk(f.id, [...path, f.name]);
    }
  };
  walk(null, []);
  return out;
}

// Its own file for the same reason as folders.get (folder-contents.ts): it imports docs.ts and files.ts.
export const workspacesGet = defineAction({
  name: "workspaces.get",
  description: "Get a workspace with its root boards, every folder (tree order, each with its path, its own boards and its own docs by title), and its root docs and files. Each board has its item count, when it last changed, its Status column's count per label (the first status column not titled Priority), and its overdue, stuck, done and due-this-week counts. Folder files are left out; use folders.get.",
  input: z.object({ workspaceId: z.uuid() }),
  output: z.object({
    workspace: WorkspaceSchema, boards: z.array(BoardSummarySchema), folders: z.array(WorkspaceFolderSchema),
    docs: z.array(DocSummarySchema), files: z.array(FileSchema),
  }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const ws = await loadWorkspace(ctx, input.workspaceId);
    const boardRows = await ctx.tx.select().from(boards)
      .where(and(ctx.own(boards), eq(boards.workspaceId, ws.id), isNull(boards.deletedAt)))
      .orderBy(asc(boards.position), asc(boards.createdAt));
    const folderRows = await ctx.tx.select().from(folders)
      .where(and(ctx.own(folders), eq(folders.workspaceId, ws.id), isNull(folders.deletedAt)))
      .orderBy(asc(folders.position), asc(folders.createdAt));
    const docRows = await ctx.tx.select().from(docs)
      .where(and(ctx.own(docs), eq(docs.workspaceId, ws.id), isNull(docs.deletedAt)))
      .orderBy(asc(docs.title));
    // The root's own files: no folder, doc or item (files.list by workspaceId, without the folder files).
    const fileRows = await ctx.tx.select().from(files)
      .where(and(ctx.own(files), eq(files.workspaceId, ws.id), isNull(files.folderId), isNull(files.docId), isNull(files.itemId), isNull(files.deletedAt)))
      .orderBy(asc(files.createdAt));
    // One summary pass over root and folder boards, then split by folder (each list keeps the boards' order).
    const summaries = await boardSummaries(ctx, boardRows, await callerToday(ctx));
    const inFolder = (folderId: string | null) => summaries.filter((_, i) => boardRows[i]!.folderId === folderId);
    const docsIn = (folderId: string | null) => docRows.filter((d) => d.folderId === folderId).map(toDocSummary);
    return {
      workspace: toWorkspace(ws),
      boards: inFolder(null),
      folders: folderTree(folderRows.map(toFolder), inFolder, docsIn),
      docs: docsIn(null), files: fileRows.map(toFile),
    };
  },
});
