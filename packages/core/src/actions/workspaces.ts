import { and, asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import { APPEARANCE_COLORS, APPEARANCE_ICONS, WORKSPACE_APPEARANCE } from "../appearance.ts";
import { workspaces } from "../db/schema/work.ts";
import { defineAction } from "../runtime/define.ts";
import { notFound } from "../runtime/errors.ts";
import type { ActionContext } from "../runtime/types.ts";

/** Shared by workspaces and boards: values from the curated lists in appearance.ts. */
export const IconInput = z.enum(APPEARANCE_ICONS).describe("A Lucide icon name from Tuesday's curated list, for example rocket, bug or calendar");
export const ColorInput = z.enum(APPEARANCE_COLORS).describe("One of Tuesday's 16 named colors");

export const WorkspaceSchema = z.object({
  id: z.string(), name: z.string(), description: z.string(), icon: z.string(), color: z.string(), position: z.number(), createdAt: z.string(),
});
export const toWorkspace = (r: typeof workspaces.$inferSelect) => ({
  id: r.id, name: r.name, description: r.description, icon: r.icon, color: r.color, position: r.position, createdAt: r.createdAt.toISOString(),
});
const Id = z.uuid();

export async function loadWorkspace(ctx: ActionContext, workspaceId: string) {
  const [row] = await ctx.tx.select().from(workspaces).where(and(ctx.own(workspaces), eq(workspaces.id, workspaceId)));
  if (!row) throw notFound("Workspace");
  return row;
}

/** After the account's last workspace. */
async function nextWorkspacePosition(ctx: ActionContext): Promise<number> {
  const [{ top } = { top: 0 }] = await ctx.tx.select({ top: max(workspaces.position) }).from(workspaces).where(ctx.own(workspaces));
  return (top ?? 0) + 1;
}

export const workspacesCreate = defineAction({
  name: "workspaces.create",
  description: "Create a workspace. Workspaces hold boards and doc folders. icon and color are optional (folder, gray). It goes after the last workspace.",
  input: z.object({ name: z.string().min(1).max(100), description: z.string().max(1000).optional(), icon: IconInput.optional(), color: ColorInput.optional() }),
  output: WorkspaceSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const [row] = await ctx.tx.insert(workspaces).values({
      accountId: ctx.accountId, name: input.name, description: input.description ?? "",
      icon: input.icon ?? WORKSPACE_APPEARANCE.icon, color: input.color ?? WORKSPACE_APPEARANCE.color,
      position: await nextWorkspacePosition(ctx),
    }).returning();
    await ctx.log({ action: "workspaces.create", targetType: "workspace", targetId: row!.id, after: { name: row!.name } });
    ctx.emit("workspace.created", { workspaceId: row!.id });
    return toWorkspace(row!);
  },
});

export const workspacesList = defineAction({
  name: "workspaces.list",
  description: "List all workspaces in this account, in the team's sidebar order (position).",
  input: z.object({}),
  output: z.object({ workspaces: z.array(WorkspaceSchema) }),
  kind: "read",
  role: "member",
  async run(ctx) {
    const rows = await ctx.tx.select().from(workspaces).where(ctx.own(workspaces)).orderBy(asc(workspaces.position), asc(workspaces.createdAt));
    return { workspaces: rows.map(toWorkspace) };
  },
});

export const workspacesUpdate = defineAction({
  name: "workspaces.update",
  description: "Rename a workspace, change its description, set its icon (a Lucide icon name from the curated list) and color, or move it: position orders the team's workspaces (ascending; send a number between its new neighbours').",
  input: z.object({
    workspaceId: Id, name: z.string().min(1).max(100).optional(), description: z.string().max(1000).optional(),
    icon: IconInput.optional(), color: ColorInput.optional(), position: z.number().optional(),
  }),
  output: WorkspaceSchema,
  kind: "write",
  role: "member",
  async run(ctx, input) {
    const [before] = await ctx.tx.select().from(workspaces).where(and(ctx.own(workspaces), eq(workspaces.id, input.workspaceId)));
    if (!before) throw notFound("Workspace");
    const [row] = await ctx.tx.update(workspaces)
      .set({
        name: input.name ?? before.name, description: input.description ?? before.description,
        icon: input.icon ?? before.icon, color: input.color ?? before.color, position: input.position ?? before.position, updatedAt: new Date(),
      })
      .where(and(ctx.own(workspaces), eq(workspaces.id, before.id))).returning();
    await ctx.log({
      action: "workspaces.update", targetType: "workspace", targetId: row!.id,
      before: { name: before.name, description: before.description, icon: before.icon, color: before.color, position: before.position },
      after: { name: row!.name, description: row!.description, icon: row!.icon, color: row!.color, position: row!.position },
    });
    return toWorkspace(row!);
  },
});

export const workspacesDelete = defineAction({
  name: "workspaces.delete",
  description: "Permanently delete a workspace and everything in it: its boards, folders, docs and files. It can't be undone. Needs the admin role. Ask the user to confirm first.",
  input: z.object({ workspaceId: Id }),
  output: z.object({ deleted: z.literal(true) }),
  kind: "destructive",
  role: "admin",
  async run(ctx, input) {
    const [row] = await ctx.tx.delete(workspaces).where(and(ctx.own(workspaces), eq(workspaces.id, input.workspaceId))).returning();
    if (!row) throw notFound("Workspace");
    await ctx.log({ action: "workspaces.delete", targetType: "workspace", targetId: row.id, before: { name: row.name } });
    ctx.emit("workspace.deleted", { workspaceId: row.id });
    return { deleted: true as const };
  },
});
