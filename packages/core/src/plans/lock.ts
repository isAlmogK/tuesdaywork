import { count, eq } from "drizzle-orm";
import type { Tx } from "../db/client.ts";
import { mailboxes } from "../db/schema/mail.ts";
import { teamPlans } from "../db/schema/plans.ts";
import { planRequired, type TuesdayError } from "../runtime/errors.ts";
import type { ActionContext, ActionDef } from "../runtime/types.ts";
import type { Access } from "./access.ts";
import { limitMessage, mailboxLimitFor, type PlansMode } from "./plans.ts";

/**
 * Where the lock is enforced: the sentence a person or an agent
 * can act on, which actions a team may run, and which mail may start rules.
 */

/** Why the team can't do this and what to do, with the plan screen's address when the server knows it. */
export function planMessage(access: Access, appUrl?: string): string {
  const where = (what: string) => (appUrl ? `${what} at ${appUrl.replace(/\/+$/, "")}/plan.` : `${what}.`);
  if (access.state === "read_only") return `This team's plan has ended, so it can be read but not changed. ${where("An admin can renew it")}`;
  // A paid team locks 90 days after its grace ends (endsAt before lockedAt); a trial locks at its end. No row reads as a trial.
  const paid = access.endsAt !== null && access.lockedAt !== null && access.endsAt.getTime() < access.lockedAt.getTime();
  return paid ? `This team's plan has ended. ${where("An admin can renew it")}` : `This team's trial has ended. ${where("An admin can choose a plan")}`;
}

/** plan_required for an action this team may not run now: anything when locked, anything but a read when read-only. */
export function planRefusal(access: Access, kind: ActionDef<any, any>["kind"], appUrl?: string): TuesdayError | null {
  if (access.state === "locked" || (access.state === "read_only" && kind !== "read")) return planRequired(planMessage(access, appUrl));
  return null;
}

/**
 * With plans on, refuses connecting one more mailbox when the team's mailboxes reach its limit (override, else the plan's
 * or the trial's): plan_required with details.reason "limit". Disconnecting frees a place.
 */
export async function checkMailboxRoom(ctx: ActionContext): Promise<void> {
  if (ctx.plans !== "cloud") return;
  const [row] = await ctx.tx.select().from(teamPlans).where(ctx.own(teamPlans));
  const limit = mailboxLimitFor(row?.status ?? null, row?.plan ?? null, row?.mailboxLimit ?? null);
  if (limit === null) return;
  const [connected] = await ctx.tx.select({ n: count() }).from(mailboxes).where(ctx.own(mailboxes));
  if ((connected?.n ?? 0) < limit) return;
  throw planRequired(limitMessage("mailboxes", { plan: row?.plan ?? null, limit, appUrl: ctx.appUrl }), { reason: "limit" });
}

/**
 * Whether mail received at `receivedAt` may start rules. With plans on, mail that arrived before the team started working
 * again (resumed_at) is stored but starts none, so paying after a month doesn't run a month of rules. Read under the team.
 */
export async function mailStartsRules(tx: Tx, accountId: string, receivedAt: Date, plans: PlansMode | undefined): Promise<boolean> {
  if (plans !== "cloud") return true;
  const [row] = await tx.select({ resumedAt: teamPlans.resumedAt }).from(teamPlans).where(eq(teamPlans.accountId, accountId));
  return !row?.resumedAt || Number.isNaN(receivedAt.getTime()) || receivedAt.getTime() >= row.resumedAt.getTime();
}
