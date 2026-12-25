import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { BOARD_APPEARANCE } from "../appearance.ts";
import { parseSettings } from "../columns/types.ts";
import { BOARD_ADDED_VIEWS, boards, columns, groups, workspaces } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";
import { boardFolder, nextPosition } from "./folders.ts";
import { ColorInput, IconInput } from "./workspaces.ts";

const Id = z.uuid();
export const BoardSchema = z.object({
  id: z.string(), workspaceId: z.string(), name: z.string(), description: z.string(), icon: z.string(), color: z.string(), createdAt: z.string(),
  folderId: z.string().nullable(), position: z.number(),
  /** The views added beyond Table and Kanban, in tab order. */
  views: z.array(z.enum(BOARD_ADDED_VIEWS)),
});
export const GroupSchema = z.object({ id: z.string(), boardId: z.string(), name: z.string(), color: z.string(), position: z.number() });
export const ColumnSchema = z.object({
  id: z.string(), boardId: z.string(), scope: z.enum(["item", "subitem"]), type: z.string(), title: z.string(),
  settings: z.record(z.string(), z.unknown()), position: z.number(),
});
export const BoardDetailSchema = BoardSchema.extend({ groups: z.array(GroupSchema), columns: z.array(ColumnSchema) });

export const toBoard = (r: typeof boards.$inferSelect) => ({
  id: r.id, workspaceId: r.workspaceId, name: r.name, description: r.description, icon: r.icon, color: r.color, createdAt: r.createdAt.toISOString(),
  folderId: r.folderId, position: r.position, views: r.views,
});
export const toGroup = (r: typeof groups.$inferSelect) => ({ id: r.id, boardId: r.boardId, name: r.name, color: r.color, position: r.position });
export const toColumn = (r: typeof columns.$inferSelect) => ({ id: r.id, boardId: r.boardId, scope: r.scope, type: r.type, title: r.title, settings: r.settings, position: r.position });

export async function loadBoard(ctx: ActionContext, boardId: string) {
  const [row] = await ctx.tx.select().from(boards).where(and(ctx.own(boards), eq(boards.id, boardId), isNull(boards.deletedAt)));
  if (!row) throw notFound("Board");
  return row;
}

export async function boardDetail(ctx: ActionContext, boardId: string) {
  const board = await loadBoard(ctx, boardId);
  const g = await ctx.tx.select().from(groups).where(and(ctx.own(groups), eq(groups.boardId, boardId))).orderBy(asc(groups.position));
  const c = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId))).orderBy(asc(columns.position));
  return { ...toBoard(board), groups: g.map(toGroup), columns: c.map(toColumn) };
}

const DEFAULT_ITEM_COLUMNS = [
  { type: "people", title: "Owner" },
  { type: "status", title: "Status" },
  { type: "date", title: "Due date" },
  { type: "priority", title: "Priority" },
] as const;
/** template "goals": each item is one goal, and its Progress cell reads the number from the team's other boards. */
const GOALS_ITEM_COLUMNS = [
  { type: "people", title: "Owner" },
  { type: "goal", title: "Progress" },
  { type: "date", title: "Due date" },
] as const;
const DEFAULT_SUBITEM_COLUMNS = [
  { type: "people", title: "Owner" },
  { type: "status", title: "Status" },
  { type: "date", title: "Due date" },
] as const;
/** A Goals board's subitems are its goals' targets: each Progress cell is measured on its own (goals.progress). */
const GOALS_SUBITEM_COLUMNS = [
  { type: "people", title: "Owner" },
  { type: "status", title: "Status" },
  { type: "goal", title: "Progress" },
  { type: "date", title: "Due date" },
] as const;

export const boardsCreate = defineAction({
  name: "boards.create",
  description: "Create a board in a workspace, at the top or inside folderId (a folder in that workspace), after what is already there. New boards get a 'Tasks' group and Owner, Status, Due date and Priority columns. icon and color are optional (layout-grid, blue). template \"goals\" makes a Goals board instead, opening on the Goals view: a 'Goals' group, Owner, Progress (a goal column, see columns.create) and Due date columns, and subitem columns Owner, Status, Progress (each subitem is a target of its goal) and Due date; read the goals with goals.progress.",
  input: z.object({
    workspaceId: Id, name: z.string().min(1).max(100), description: z.string().max(1000).optional(), icon: IconInput.optional(), color: ColorInput.optional(),
    folderId: Id.optional(), template: z.enum(["goals"]).optional(),
  }),
  output: BoardDetailSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const [ws] = await ctx.tx.select().from(workspaces).where(and(ctx.own(workspaces), eq(workspaces.id, input.workspaceId)));
    if (!ws) throw notFound("Workspace");
    const folderId = input.folderId ? (await boardFolder(ctx, ws.id, input.folderId)).id : null;
    const [board] = await ctx.tx.insert(boards).values({
      accountId: ctx.accountId, workspaceId: ws.id, name: input.name, description: input.description ?? "",
      icon: input.icon ?? (input.template === "goals" ? "target" : BOARD_APPEARANCE.icon), color: input.color ?? BOARD_APPEARANCE.color,
      folderId, position: await nextPosition(ctx, ws.id, folderId), views: input.template === "goals" ? ["goals"] : [],
    }).returning();
    const goals = input.template === "goals";
    await ctx.tx.insert(groups).values({ accountId: ctx.accountId, boardId: board!.id, name: goals ? "Goals" : "Tasks", color: "blue", position: 1 });
    const colRows = [
      ...(goals ? GOALS_ITEM_COLUMNS : DEFAULT_ITEM_COLUMNS).map((c, i) => ({ ...c, scope: "item" as const, position: i + 1 })),
      ...(goals ? GOALS_SUBITEM_COLUMNS : DEFAULT_SUBITEM_COLUMNS).map((c, i) => ({ ...c, scope: "subitem" as const, position: i + 1 })),
    ].map((c) => ({ accountId: ctx.accountId, boardId: board!.id, scope: c.scope, type: c.type, title: c.title, position: c.position, settings: parseSettings(c.type, undefined) }));
    await ctx.tx.insert(columns).values(colRows);
    await ctx.log({ action: "boards.create", targetType: "board", targetId: board!.id, after: { name: board!.name } });
    ctx.emit("board.created", { boardId: board!.id, workspaceId: ws.id });
    return boardDetail(ctx, board!.id);
  },
});

export const boardsList = defineAction({
  name: "boards.list",
  description: "List the boards in a workspace, in their order. folderId is the folder a board is in (null for the top); folders and boards in one parent share one position order.",
  input: z.object({ workspaceId: Id }),
  output: z.object({ boards: z.array(BoardSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    const [ws] = await ctx.tx.select({ id: workspaces.id }).from(workspaces).where(and(ctx.own(workspaces), eq(workspaces.id, input.workspaceId)));
    if (!ws) throw notFound("Workspace");
    const rows = await ctx.tx.select().from(boards)
      .where(and(ctx.own(boards), eq(boards.workspaceId, ws.id), isNull(boards.deletedAt)))
      .orderBy(asc(boards.position), asc(boards.createdAt));
    return { boards: rows.map(toBoard) };
  },
});

export const boardsGet = defineAction({
  name: "boards.get",
  description: "Get a board with its groups and columns (column IDs, types and status labels).",
  input: z.object({ boardId: Id }),
  output: BoardDetailSchema,
  kind: "read",
  role: "member",
  async run(ctx, input) {
    return boardDetail(ctx, input.boardId);
  },
});

export const boardsUpdate = defineAction({
  name: "boards.update",
  description: "Rename a board, change its description, set its icon (a Lucide icon name from the curated list) and color, or move it: folderId is a folder in the board's workspace, or null for the top (it goes last there unless position is given). position orders it among the folders and boards in its parent. views is the full list of added views (goals, calendar, timeline) beyond Table and Kanban: to add or remove one, send the list with or without it. Removing a view only hides its tab; items and their dates stay.",
  input: z.object({
    boardId: Id, name: z.string().min(1).max(100).optional(), description: z.string().max(1000).optional(),
    icon: IconInput.optional(), color: ColorInput.optional(),
    folderId: Id.nullable().optional(), position: z.number().optional(),
    views: z.array(z.enum(BOARD_ADDED_VIEWS)).optional(),
  }),
  output: BoardSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const before = await loadBoard(ctx, input.boardId);
    let folderId = before.folderId;
    if (input.folderId !== undefined && input.folderId !== before.folderId) {
      folderId = input.folderId === null ? null : (await boardFolder(ctx, before.workspaceId, input.folderId)).id;
    }
    const position = input.position ?? (folderId !== before.folderId ? await nextPosition(ctx, before.workspaceId, folderId) : before.position);
    // Deduped and in tab order, whatever order they were sent in.
    const views = input.views ? BOARD_ADDED_VIEWS.filter((v) => input.views!.includes(v)) : before.views;
    const [row] = await ctx.tx.update(boards)
      .set({
        name: input.name ?? before.name, description: input.description ?? before.description,
        icon: input.icon ?? before.icon, color: input.color ?? before.color, folderId, position, views, updatedAt: new Date(),
      })
      .where(and(ctx.own(boards), eq(boards.id, before.id))).returning();
    await ctx.log({
      action: "boards.update", targetType: "board", targetId: before.id,
      before: { name: before.name, description: before.description, icon: before.icon, color: before.color, folderId: before.folderId, position: before.position, views: before.views },
      after: { name: row!.name, description: row!.description, icon: row!.icon, color: row!.color, folderId, position, views: row!.views },
    });
    return toBoard(row!);
  },
});

export const boardsDelete = defineAction({
  name: "boards.delete",
  description: "Delete a board. It can be restored with activity.undo. Ask the user to confirm first.",
  input: z.object({ boardId: Id }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "member",
  async run(ctx, input) {
    const before = await loadBoard(ctx, input.boardId);
    await ctx.tx.update(boards).set({ deletedAt: new Date() }).where(and(ctx.own(boards), eq(boards.id, before.id)));
    await ctx.log({ action: "boards.delete", targetType: "board", targetId: before.id, before: { deletedAt: null }, after: { deletedAt: "now" } });
    ctx.emit("board.deleted", { boardId: before.id });
    return { deleted: true as const };
  },
});
