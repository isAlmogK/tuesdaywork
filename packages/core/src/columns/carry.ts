import { and, eq } from "drizzle-orm";
import { type BoardColumnShape, carryPlan, matchLabel } from "../automation-text.ts";
import type { OwnTx } from "../automations/own.ts";
import { member, user } from "../db/schema/auth.ts";
import { columns } from "../db/schema/work.ts";
import { TuesdayError } from "../runtime/errors.ts";
import { validateValues } from "./validate.ts";

export type CarryColumn = BoardColumnShape;
export interface Dropped { column: CarryColumn; value: unknown }
export interface Carried { values: Record<string, unknown>; dropped: Dropped[] }

/** A value in the target column's format: Status, Priority and Dropdown by label name. Undefined when a label has no match. */
function mapLabels(from: CarryColumn, to: CarryColumn, value: unknown): unknown {
  if (from.type === "status" || from.type === "priority") return typeof value === "string" ? matchLabel(from, to, value) : undefined;
  if (from.type === "dropdown") {
    if (!Array.isArray(value)) return undefined;
    const ids = value.map((id) => (typeof id === "string" ? matchLabel(from, to, id) : undefined));
    return ids.every((id) => id !== undefined) ? ids : undefined;
  }
  return value;
}

/**
 * Values for another board's columns (carryPlan: same scope, title and type). A value the target column can't take
 * (no matching column or label, a rating above its max, a single-person column) is dropped, never lost: callers say
 * what was dropped. Files carry as ids only with `files: true` (a move); a copy leaves them out without a word.
 */
export function carryValues(from: CarryColumn[], to: CarryColumn[], values: Record<string, unknown>, memberIds: Set<string>, opts: { files: boolean }): Carried {
  const out: Carried = { values: {}, dropped: [] };
  for (const { from: source, to: target } of carryPlan(from, to)) {
    const value = values[source.id];
    if (value === undefined || value === null) continue;
    if (source.type === "files") {
      if (!opts.files) continue;
      if (target && Array.isArray(value)) out.values[target.id] = value;
      else out.dropped.push({ column: source, value });
      continue;
    }
    const mapped = target ? mapLabels(source, target, value) : undefined;
    if (!target || mapped === undefined) {
      out.dropped.push({ column: source, value });
      continue;
    }
    try {
      Object.assign(out.values, validateValues([target], { [target.id]: mapped }, memberIds, { allowReadOnly: true }));
    } catch (err) {
      if (!(err instanceof TuesdayError)) throw err;
      out.dropped.push({ column: source, value });
    }
  }
  return out;
}

/** A board's columns, item and subitem, in position order. */
export async function boardColumns(ctx: OwnTx, boardId: string): Promise<CarryColumn[]> {
  const rows = await ctx.tx.select().from(columns).where(and(ctx.own(columns), eq(columns.boardId, boardId)));
  return rows.sort((x, y) => x.position - y.position).map((c) => ({ id: c.id, title: c.title, type: c.type, scope: c.scope, settings: c.settings }));
}

/** The team's members with names (People values and their display). */
export async function teamMembers(ctx: OwnTx): Promise<{ userId: string; name: string }[]> {
  // member is Better Auth's table with no row-level security: filter by the team explicitly.
  return ctx.tx.select({ userId: user.id, name: user.name }).from(member).innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, ctx.accountId));
}
