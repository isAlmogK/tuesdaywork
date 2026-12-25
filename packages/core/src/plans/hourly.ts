import { and, eq, inArray, lte, ne, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { planEmails, teamPlans } from "../db/schema/plans.ts";
import type { Mailer } from "../mail/mail.ts";
import type { FileStorage } from "../storage/storage.ts";
import { teamAccess } from "./access.ts";
import { deleteTeam, purgeFiles } from "./delete-team.ts";
import { sendNotices } from "./notices.ts";
import { DELETE_DAYS, GRACE_DAYS, READ_ONLY_DAYS, type PlansMode } from "./plans.ts";

/**
 * The hourly job (GET /api/cron/hourly on Vercel, the self-host worker once an hour). With plans cloud: the plan notices
 * and deleting teams locked for 90 days. Always: removing the bytes of files deleted over 30 days ago, and unfinished
 * uploads older than a day where the storage can't do that itself. Owner connection.
 */

const DAY_MS = 86_400_000;
/** Teams deleted in one run, at most. */
export const DELETE_PER_RUN = 20;
/** Old files purged in one run, at most. */
export const PURGE_PER_RUN = 200;
/** The 14-day warning must be at least this old: a warning sent late moves the deletion back. */
const WARNED_FOR_MS = 13 * DAY_MS;

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Deletes one team if it is due, reading it again first: it must have a plan record, be locked, be past its deletion
 * date, and have that date's 14-day warning on record for at least 13 days. Returns whether it was deleted. Throws
 * when the deletion fails (the team stays as it was and is tried again next run).
 */
export async function deleteIfDue(deps: { db: Db; storage?: FileStorage }, accountId: string, now: Date): Promise<boolean> {
  const { db } = deps;
  const [row] = await db.select({ status: teamPlans.status, plan: teamPlans.plan, trialEndsAt: teamPlans.trialEndsAt, paidUntil: teamPlans.paidUntil })
    .from(teamPlans).where(eq(teamPlans.accountId, accountId));
  // No row: an older team that was never given one. It counts as locked but is never deleted.
  if (!row) return false;
  const access = teamAccess(row, now);
  if (access.state !== "locked" || !access.deleteAt || now.getTime() < access.deleteAt.getTime()) return false;
  const [warned] = await db.select({ sentAt: planEmails.sentAt }).from(planEmails)
    .where(and(eq(planEmails.accountId, accountId), eq(planEmails.kind, "delete_14_days"), eq(planEmails.ref, isoDay(access.deleteAt))));
  if (!warned || now.getTime() - warned.sentAt.getTime() < WARNED_FOR_MS) return false;
  const { files } = await deleteTeam(deps, accountId);
  console.log(`[tuesday] deleted team ${accountId} (${files} files)`);
  return true;
}

/** Teams that may be due for deletion (deleteIfDue decides): a trial over 90 days ago, or paid_until over 194 days ago. */
async function deletionCandidates(db: Db, now: Date, teams?: string[]): Promise<string[]> {
  const trialCutoff = new Date(now.getTime() - DELETE_DAYS * DAY_MS);
  const paidCutoff = new Date(now.getTime() - (GRACE_DAYS + READ_ONLY_DAYS + DELETE_DAYS) * DAY_MS);
  const rows = await db.select({ accountId: teamPlans.accountId }).from(teamPlans).where(and(
    ne(teamPlans.status, "free_forever"),
    or(and(eq(teamPlans.status, "trial"), lte(teamPlans.trialEndsAt, trialCutoff)), and(eq(teamPlans.status, "active"), lte(teamPlans.paidUntil, paidCutoff))),
    teams ? inArray(teamPlans.accountId, teams) : undefined,
  ));
  return rows.map((r) => r.accountId);
}

/**
 * One hourly run, stopping before `deadlineMs` runs out. Each part, and each team, fails on its own: one failure is
 * logged and never stops the rest. `teams` limits notices and deletions to these teams (tests share one database).
 */
export async function runHourly(
  deps: { db: Db; storage?: FileStorage; mail?: Mailer; appUrl?: string; plans: PlansMode },
  opts: { now: Date; deadlineMs: number; teams?: string[] },
): Promise<{ notices: number; deleted: number; purged: number }> {
  const { now } = opts;
  const deadlineAt = Date.now() + opts.deadlineMs;
  const inTime = () => Date.now() < deadlineAt;
  const result = { notices: 0, deleted: 0, purged: 0 };

  if (deps.plans === "cloud") {
    if (inTime()) {
      try {
        result.notices = await sendNotices(deps, { now, deadlineAt, teams: opts.teams });
      } catch (err) {
        console.error("[tuesday] plan notices failed", err);
      }
    }
    try {
      for (const accountId of inTime() ? await deletionCandidates(deps.db, now, opts.teams) : []) {
        if (result.deleted >= DELETE_PER_RUN || !inTime()) break;
        try {
          if (await deleteIfDue(deps, accountId, now)) result.deleted += 1;
        } catch (err) {
          console.error(`[tuesday] deleting team ${accountId} failed; it stays locked and is tried again next run`, err);
        }
      }
    } catch (err) {
      console.error("[tuesday] finding teams to delete failed", err);
    }
  }

  if (inTime()) {
    try {
      result.purged = await purgeFiles(deps, { now, limit: PURGE_PER_RUN });
    } catch (err) {
      console.error("[tuesday] purging old files failed", err);
    }
  }

  // Uploads that were started and never finished. R2 does this with a bucket rule; local disk and Vercel Blob can't.
  if (inTime() && deps.storage?.sweepIncoming) {
    try {
      await deps.storage.sweepIncoming(DAY_MS, now.getTime());
    } catch (err) {
      console.error("[tuesday] sweeping unfinished uploads failed", err);
    }
  }
  return result;
}
