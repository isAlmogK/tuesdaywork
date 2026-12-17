import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { boards, columns, items } from "../db/schema/work.ts";
import type { CItem } from "../computed/index.ts";
import type { ActionContext } from "../runtime/types.ts";

export interface MyItemRow { item: typeof items.$inferSelect; boardName: string; parentName: string | null }
export type ColumnRow = typeof columns.$inferSelect;

const parents = alias(items, "parent");

/**
 * Live items and subitems on live boards where userId is in a People column that counts for My Work
 * (settings.countsForMyWork is not false) of the item's own scope. One query; nothing is denormalized.
 */
export async function loadMyItems(ctx: ActionContext, userId: string): Promise<MyItemRow[]> {
  const rows = await ctx.tx
    .select({ item: items, boardName: boards.name, parentName: parents.name })
    .from(items)
    .innerJoin(boards, eq(boards.id, items.boardId))
    .leftJoin(parents, eq(parents.id, items.parentId))
    .where(and(
      ctx.own(items), ctx.own(boards), isNull(items.deletedAt), isNull(boards.deletedAt),
      sql`(${items.parentId} is null or ${parents.deletedAt} is null)`,
      sql`exists (
        select 1 from ${columns} c
        where c.board_id = ${items.boardId}
          and c.account_id = ${ctx.accountId}
          and c.type = 'people'
          and c.scope = (case when ${items.parentId} is null then 'item' else 'subitem' end)
          and coalesce((c.settings->>'countsForMyWork')::boolean, true)
          and (${items.values} -> (c.id::text)) @> jsonb_build_array(${userId}::text)
      )`,
    ));
  return rows.map((r) => ({ item: r.item, boardName: r.boardName, parentName: r.parentName }));
}

export async function boardColumns(ctx: ActionContext, boardIds: string[]): Promise<Map<string, ColumnRow[]>> {
  const out = new Map<string, ColumnRow[]>();
  if (boardIds.length === 0) return out;
  const rows = await ctx.tx.select().from(columns).where(and(ctx.own(columns), inArray(columns.boardId, boardIds)));
  for (const row of rows) {
    const list = out.get(row.boardId);
    if (list) list.push(row);
    else out.set(row.boardId, [row]);
  }
  return out;
}

/** The live subitems of these items, by parent, as rollups read them (all of them, not only the user's). */
export async function loadSubitems(ctx: ActionContext, parentIds: string[]): Promise<Map<string, CItem[]>> {
  const out = new Map<string, CItem[]>();
  if (parentIds.length === 0) return out;
  const rows = await ctx.tx
    .select({ id: items.id, parentId: items.parentId, values: items.values, createdAt: items.createdAt, updatedAt: items.updatedAt })
    .from(items)
    .where(and(ctx.own(items), inArray(items.parentId, parentIds), isNull(items.deletedAt)));
  for (const r of rows) {
    const sub: CItem = { id: r.id, values: r.values, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() };
    const list = out.get(r.parentId!);
    if (list) list.push(sub);
    else out.set(r.parentId!, [sub]);
  }
  return out;
}
