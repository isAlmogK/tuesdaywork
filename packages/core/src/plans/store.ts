import { and, asc, count, eq, gt, inArray, isNotNull, max, ne, sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client.ts";
import { invitation, member, organization } from "../db/schema/auth.ts";
import { mailboxes } from "../db/schema/mail.ts";
import { teamPlans } from "../db/schema/plans.ts";
import { invalid, notFound } from "../runtime/errors.ts";
import { isWorking, teamAccess, type AccessState, type PlanRow } from "./access.ts";
import {
  BILLING, isPlanId, limitMessage, mailboxLimitFor, memberLimitFor, TRIAL_DAYS, TRIAL_INVITES_PER_DAY, type Billing, type PlanId, type PlanStatus,
} from "./plans.ts";

// Every function here writes or reads all teams through the owner connection: tuesday_app may only select its own row.

const DAY_MS = 86_400_000;

type StoredRow = typeof teamPlans.$inferSelect;

/** A team's plan at one moment, for the commands' before → after. The limits are the ones that apply (override, else the plan's). */
export interface PlanSnapshot {
  status: PlanStatus | null;
  plan: PlanId | null;
  billing: Billing | null;
  trialEndsAt: Date | null;
  paidUntil: Date | null;
  memberLimit: number | null;
  mailboxLimit: number | null;
  note: string | null;
  state: AccessState;
}

export interface PlanChange { accountId: string; teamName: string; before: PlanSnapshot; after: PlanSnapshot }

export interface PlanListRow {
  accountId: string;
  teamName: string;
  /** Null: the team has no plan record. */
  status: PlanStatus | null;
  plan: PlanId | null;
  billing: Billing | null;
  state: AccessState;
  members: number;
  memberLimit: number | null;
  mailboxes: number;
  mailboxLimit: number | null;
  trialEndsAt: Date | null;
  paidUntil: Date | null;
  note: string | null;
}

const asPlanRow = (row: StoredRow | undefined): PlanRow | undefined =>
  row && { status: row.status, plan: row.plan, trialEndsAt: row.trialEndsAt, paidUntil: row.paidUntil };

function snapshot(row: StoredRow | undefined, now: Date): PlanSnapshot {
  return {
    status: row?.status ?? null,
    plan: row?.plan ?? null,
    billing: row?.billing ?? null,
    trialEndsAt: row?.trialEndsAt ?? null,
    paidUntil: row?.paidUntil ?? null,
    memberLimit: memberLimitFor(row?.status ?? null, row?.plan ?? null, row?.memberLimit ?? null),
    mailboxLimit: mailboxLimitFor(row?.status ?? null, row?.plan ?? null, row?.mailboxLimit ?? null),
    note: row?.note ?? null,
    state: teamAccess(asPlanRow(row), now).state,
  };
}

/**
 * A new team's trial (Better Auth's afterCreateOrganization). One trial per person: the new team takes the end of the
 * creator's earlier trial, even one that is over, unless the creator is an owner or admin of a working paid team or a
 * free_forever team, who gets a fresh 14 days. A team that already has a row keeps it.
 */
export async function startTrial(db: Db, input: { accountId: string; userId: string; now?: Date }): Promise<void> {
  const now = input.now ?? new Date();
  await db.transaction(async (tx) => {
    // Two teams made at once by one person must not both read "no earlier trial".
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`tuesday-trial:${input.userId}`}, 0))`);
    const [existing] = await tx.select({ accountId: teamPlans.accountId }).from(teamPlans).where(eq(teamPlans.accountId, input.accountId));
    if (existing) return;
    const trialEndsAt = await trialEndFor(tx, input.accountId, input.userId, now);
    await tx.insert(teamPlans).values({ accountId: input.accountId, status: "trial", trialEndsAt, createdBy: input.userId })
      .onConflictDoNothing();
  });
}

async function trialEndFor(tx: Tx, accountId: string, userId: string, now: Date): Promise<Date> {
  const fresh = new Date(now.getTime() + TRIAL_DAYS * DAY_MS);
  const led = await tx.select({ status: teamPlans.status, plan: teamPlans.plan, trialEndsAt: teamPlans.trialEndsAt, paidUntil: teamPlans.paidUntil })
    .from(member)
    .innerJoin(teamPlans, eq(teamPlans.accountId, member.organizationId))
    .where(and(eq(member.userId, userId), inArray(member.role, ["owner", "admin"]), ne(member.organizationId, accountId)));
  const leadsPaying = led.some((row) => row.status === "free_forever" || (row.status === "active" && isWorking(teamAccess(row, now))));
  if (leadsPaying) return fresh;
  const [earlier] = await tx.select({ end: max(teamPlans.trialEndsAt) }).from(teamPlans)
    .where(and(eq(teamPlans.createdBy, userId), ne(teamPlans.accountId, accountId), isNotNull(teamPlans.trialEndsAt)));
  return earlier?.end ?? fresh;
}

/** Runs one owner command on a team: not_found for an unknown team; returns the before and after. */
async function changeTeam(
  db: Db, accountId: string, now: Date, apply: (tx: Tx, before: StoredRow | undefined, team: string) => Promise<void>,
): Promise<PlanChange> {
  return db.transaction(async (tx) => {
    const [team] = await tx.select({ name: organization.name }).from(organization).where(eq(organization.id, accountId));
    if (!team) throw notFound("Team");
    const read = () => tx.select().from(teamPlans).where(eq(teamPlans.accountId, accountId)).for("update");
    const [before] = await read();
    await apply(tx, before, team.name);
    const [after] = await read();
    return { accountId, teamName: team.name, before: snapshot(before, now), after: snapshot(after, now) };
  });
}

/** Set when a team that was not working starts working again: mail received before it starts no rules. */
const resumedIf = (before: StoredRow | undefined, now: Date) =>
  isWorking(teamAccess(asPlanRow(before), now)) ? {} : { resumedAt: now };

/**
 * Turns a plan on until `until` (the first moment not paid for). Billing and note keep their values when not given; a
 * member or mailbox limit only while the plan stays the same.
 */
export async function activatePlan(db: Db, input: {
  accountId: string; plan: PlanId; until: Date; billing?: Billing; memberLimit?: number; mailboxLimit?: number; note?: string; now?: Date;
}): Promise<PlanChange> {
  const now = input.now ?? new Date();
  if (!isPlanId(input.plan)) throw invalid(`"${input.plan}" isn't a plan.`);
  if (Number.isNaN(input.until.getTime()) || input.until.getTime() <= now.getTime()) throw invalid("The paid-until date has to be in the future.");
  if (input.billing !== undefined && !BILLING.includes(input.billing)) throw invalid(`Billing is yearly or monthly, not "${input.billing}".`);
  if (input.memberLimit !== undefined && !(Number.isInteger(input.memberLimit) && input.memberLimit > 0)) {
    throw invalid("The member limit has to be a whole number above 0.");
  }
  if (input.mailboxLimit !== undefined && !(Number.isInteger(input.mailboxLimit) && input.mailboxLimit > 0)) {
    throw invalid("The mailbox limit has to be a whole number above 0.");
  }
  return changeTeam(db, input.accountId, now, async (tx, before) => {
    const values = {
      status: "active" as const,
      plan: input.plan,
      paidUntil: input.until,
      billing: input.billing ?? before?.billing ?? null,
      // An override belongs to its plan: moving to a bigger plan takes that plan's own limit.
      memberLimit: input.memberLimit ?? (before?.plan === input.plan ? before.memberLimit : null),
      mailboxLimit: input.mailboxLimit ?? (before?.plan === input.plan ? before.mailboxLimit : null),
      note: input.note ?? before?.note ?? null,
      updatedAt: now,
      ...resumedIf(before, now),
    };
    if (before) await tx.update(teamPlans).set(values).where(eq(teamPlans.accountId, input.accountId));
    else await tx.insert(teamPlans).values({ accountId: input.accountId, ...values });
  });
}

/** A longer trial: `days` more, counted from the later of now and the trial's current end. */
export async function extendTrial(db: Db, input: { accountId: string; days: number; now?: Date }): Promise<PlanChange> {
  const now = input.now ?? new Date();
  if (!(Number.isInteger(input.days) && input.days > 0)) throw invalid("Days has to be a whole number above 0.");
  return changeTeam(db, input.accountId, now, async (tx, before, team) => {
    if (before?.status !== "trial" || !before.trialEndsAt) throw invalid(`${team} is not on a trial.`);
    const from = Math.max(now.getTime(), before.trialEndsAt.getTime());
    await tx.update(teamPlans).set({ trialEndsAt: new Date(from + input.days * DAY_MS), updatedAt: now, ...resumedIf(before, now) })
      .where(eq(teamPlans.accountId, input.accountId));
  });
}

/** free_forever: the team never locks. */
export async function setFreeForever(db: Db, input: { accountId: string; now?: Date }): Promise<PlanChange> {
  const now = input.now ?? new Date();
  return changeTeam(db, input.accountId, now, async (tx, before) => {
    const values = { status: "free_forever" as const, updatedAt: now, ...resumedIf(before, now) };
    if (before) await tx.update(teamPlans).set(values).where(eq(teamPlans.accountId, input.accountId));
    else await tx.insert(teamPlans).values({ accountId: input.accountId, ...values });
  });
}

/** Every team, with its plan record (or none), state and member count. Sorted by name. */
export async function listPlans(db: Db, now: Date = new Date()): Promise<PlanListRow[]> {
  const rows = await db.select({
    accountId: organization.id,
    teamName: organization.name,
    row: teamPlans,
    members: sql<number>`(select count(*) from ${member} where ${member.organizationId} = ${organization.id})::int`,
    mailboxes: sql<number>`(select count(*) from ${mailboxes} where ${mailboxes.accountId} = ${organization.id})::int`,
  }).from(organization).leftJoin(teamPlans, eq(teamPlans.accountId, organization.id)).orderBy(asc(organization.name), asc(organization.id));
  return rows.map(({ accountId, teamName, row, members, mailboxes: boxes }) => {
    const s = snapshot(row ?? undefined, now);
    return {
      accountId, teamName, status: s.status, plan: s.plan, billing: s.billing, state: s.state, members, memberLimit: s.memberLimit,
      mailboxes: boxes, mailboxLimit: s.mailboxLimit, trialEndsAt: s.trialEndsAt, paidUntil: s.paidUntil, note: s.note,
    };
  });
}

/**
 * Why the team can't take one more member, or null when it can (or has no limit). Inviting counts members and unexpired
 * pending invitations; accepting counts members alone, since the invitation already held its place. Owner connection:
 * tuesday_app can't read invitations.
 */
export async function memberLimitRefusal(db: Db, input: { accountId: string; inviting: boolean; appUrl?: string; now?: Date }): Promise<string | null> {
  const now = input.now ?? new Date();
  const [row] = await db.select().from(teamPlans).where(eq(teamPlans.accountId, input.accountId));
  const limit = memberLimitFor(row?.status ?? null, row?.plan ?? null, row?.memberLimit ?? null);
  if (limit === null) return null;
  const [members] = await db.select({ n: count() }).from(member).where(eq(member.organizationId, input.accountId));
  const [pending] = input.inviting
    ? await db.select({ n: count() }).from(invitation)
      .where(and(eq(invitation.organizationId, input.accountId), eq(invitation.status, "pending"), gt(invitation.expiresAt, now)))
    : [{ n: 0 }];
  if ((members?.n ?? 0) + (pending?.n ?? 0) < limit) return null;
  return limitMessage("members", { plan: row?.plan ?? null, limit, appUrl: input.appUrl });
}

/**
 * For a team on a trial: every trial team its creator made, itself included. Null for any other team, so a paid team and
 * a server without plans have no trial limits.
 */
export async function trialTeams(db: Db, accountId: string): Promise<string[] | null> {
  const [row] = await db.select({ status: teamPlans.status, createdBy: teamPlans.createdBy }).from(teamPlans).where(eq(teamPlans.accountId, accountId));
  if (row?.status !== "trial") return null;
  if (!row.createdBy) return [accountId];
  const rows = await db.select({ accountId: teamPlans.accountId }).from(teamPlans)
    .where(and(eq(teamPlans.createdBy, row.createdBy), eq(teamPlans.status, "trial")));
  return rows.map((r) => r.accountId);
}

/** Why a trial can't send one more invitation today, or null. Cancelled invitations count: their email was sent. */
export async function trialInviteRefusal(db: Db, input: { accountId: string; now?: Date }): Promise<string | null> {
  const teams = await trialTeams(db, input.accountId);
  if (!teams) return null;
  const since = new Date((input.now ?? new Date()).getTime() - DAY_MS);
  const [row] = await db.select({ n: count() }).from(invitation).where(and(inArray(invitation.organizationId, teams), gt(invitation.createdAt, since)));
  return (row?.n ?? 0) < TRIAL_INVITES_PER_DAY ? null : `A trial can send ${TRIAL_INVITES_PER_DAY} invitations a day. Try again tomorrow, or choose a plan.`;
}
