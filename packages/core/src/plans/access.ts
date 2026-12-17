import { eq, inArray } from "drizzle-orm";
import type { Db, Tx } from "../db/client.ts";
import { teamPlans } from "../db/schema/plans.ts";
import { DELETE_DAYS, GRACE_DAYS, READ_ONLY_DAYS, type PlanId, type PlanStatus } from "./plans.ts";

/**
 * full: everything works. grace: up to 14 days after paid_until, everything works. read_only: the 90 days after grace
 * (paid teams only), reading and downloading. locked: the plan screen.
 */
export type AccessState = "full" | "grace" | "read_only" | "locked";

export interface PlanRow { status: PlanStatus; plan: PlanId | null; trialEndsAt: Date | null; paidUntil: Date | null }

export interface Access {
  state: AccessState;
  /** When the team stopped or will stop working: the trial's end, or the end of grace. Null for free_forever or no row. */
  endsAt: Date | null;
  /** When it became or becomes locked. */
  lockedAt: Date | null;
  /** When its data may be deleted. Null for free_forever or no row. */
  deleteAt: Date | null;
}

const DAY_MS = 86_400_000;
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

const NO_ROW: Access = { state: "locked", endsAt: null, lockedAt: null, deleteAt: null };
const FOREVER: Access = { state: "full", endsAt: null, lockedAt: null, deleteAt: null };

/** The only place the rule is written. Every edge belongs to the later state: at trial_ends_at the team is locked. */
export function teamAccess(row: PlanRow | undefined, now: Date): Access {
  if (!row) return { ...NO_ROW };
  if (row.status === "free_forever") return { ...FOREVER };
  const t = now.getTime();
  if (row.status === "trial") {
    if (!row.trialEndsAt) return { ...NO_ROW };
    const ends = row.trialEndsAt;
    return { state: t < ends.getTime() ? "full" : "locked", endsAt: ends, lockedAt: ends, deleteAt: addDays(ends, DELETE_DAYS) };
  }
  if (!row.paidUntil) return { ...NO_ROW };
  const graceEnds = addDays(row.paidUntil, GRACE_DAYS);
  const locks = addDays(graceEnds, READ_ONLY_DAYS);
  const state: AccessState = t < row.paidUntil.getTime() ? "full" : t < graceEnds.getTime() ? "grace" : t < locks.getTime() ? "read_only" : "locked";
  return { state, endsAt: graceEnds, lockedAt: locks, deleteAt: addDays(locks, DELETE_DAYS) };
}

export const isWorking = (a: Access) => a.state === "full" || a.state === "grace";

const rowColumns = { status: teamPlans.status, plan: teamPlans.plan, trialEndsAt: teamPlans.trialEndsAt, paidUntil: teamPlans.paidUntil };

/** The team's access, read through its own transaction (tuesday_app may select its own row). No row counts as locked. */
export async function loadAccess(tx: Tx, accountId: string, now: Date): Promise<Access> {
  const [row] = await tx.select(rowColumns).from(teamPlans).where(eq(teamPlans.accountId, accountId));
  if (!row) console.warn(`Team ${accountId} has no plan record: it counts as locked.`);
  return teamAccess(row, now);
}

/** Of these teams, the ones whose background work is stopped (not full or grace, or no row). Owner connection. */
export async function stoppedTeams(db: Db, accountIds: string[], now: Date): Promise<Set<string>> {
  const ids = [...new Set(accountIds)];
  if (ids.length === 0) return new Set();
  const rows = await db.select({ accountId: teamPlans.accountId, ...rowColumns }).from(teamPlans).where(inArray(teamPlans.accountId, ids));
  const byTeam = new Map(rows.map((r) => [r.accountId, r]));
  return new Set(ids.filter((id) => !isWorking(teamAccess(byTeam.get(id), now))));
}
