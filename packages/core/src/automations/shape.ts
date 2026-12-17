import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { BoardShape, TeamBoardShape } from "../automation-text.ts";
import { member, user } from "../db/schema/auth.ts";
import { forms } from "../db/schema/forms.ts";
import { lookupSources } from "../db/schema/lookup.ts";
import { boards, columns, groups } from "../db/schema/work.ts";
import type { OwnTx } from "./own.ts";

const toShape = (c: typeof columns.$inferSelect) => ({ id: c.id, title: c.title, type: c.type, scope: c.scope, settings: c.settings });

/** The team's live boards with their groups and columns: cross-board actions, their sentences and the builder's pickers. */
export async function teamBoards(ctx: OwnTx): Promise<TeamBoardShape[]> {
  const rows = await ctx.tx.select({ id: boards.id, name: boards.name }).from(boards)
    .where(and(ctx.own(boards), isNull(boards.deletedAt))).orderBy(asc(boards.createdAt));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const grps = await ctx.tx.select({ id: groups.id, name: groups.name, boardId: groups.boardId }).from(groups)
    .where(and(ctx.own(groups), inArray(groups.boardId, ids))).orderBy(asc(groups.position));
  const cols = await ctx.tx.select().from(columns).where(and(ctx.own(columns), inArray(columns.boardId, ids))).orderBy(asc(columns.position));
  return rows.map((b) => ({
    id: b.id, name: b.name,
    groups: grps.filter((g) => g.boardId === b.id).map(({ id, name }) => ({ id, name })),
    columns: cols.filter((c) => c.boardId === b.id).map(toShape),
  }));
}

/** What describeRule and ruleProblems need: the board, its columns, groups and forms, the team's boards and its members. */
export async function boardShape(ctx: OwnTx, boardId: string): Promise<BoardShape> {
  const [board] = await ctx.tx.select({ name: boards.name }).from(boards).where(and(ctx.own(boards), eq(boards.id, boardId)));
  const cols = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId))).orderBy(asc(columns.position));
  const grps = await ctx.tx.select({ id: groups.id, name: groups.name }).from(groups)
    .where(and(ctx.own(groups), eq(groups.boardId, boardId))).orderBy(asc(groups.position));
  // member is Better Auth's table with no row-level security, so filter by account explicitly (like listMembers).
  const members = await ctx.tx.select({ userId: user.id, name: user.name }).from(member)
    .innerJoin(user, eq(user.id, member.userId)).where(eq(member.organizationId, ctx.accountId));
  const boardForms = await ctx.tx.select({ id: forms.id, title: forms.title }).from(forms)
    .where(and(ctx.own(forms), eq(forms.boardId, boardId))).orderBy(asc(forms.createdAt));
  const lookups = await ctx.tx.select({ id: lookupSources.id, name: lookupSources.name, kind: lookupSources.kind, status: lookupSources.status })
    .from(lookupSources).where(ctx.own(lookupSources)).orderBy(asc(lookupSources.createdAt));
  return {
    id: boardId,
    name: board?.name ?? "",
    columns: cols.map(toShape),
    groups: grps,
    members,
    boards: await teamBoards(ctx),
    forms: boardForms,
    lookupSources: lookups,
  };
}
