import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { isDraft } from "../actions/files.ts";
import { NO_LOOKUP_KEY } from "../actions/lookup-sources.ts";
import { type BoardShape, CREATOR, CREATOR_LEFT, describeRule, fillTemplate, mailVariables, type RuleAction, ruleProblems, TODAY, type Trigger } from "../automation-text.ts";
import { runCalendarJob } from "../calendar/jobs.ts";
import { boardColumns, carryValues, teamMembers } from "../columns/carry.ts";
import type { Db, Tx } from "../db/client.ts";
import { member } from "../db/schema/auth.ts";
import { automationRuns, automations, type CalendarJobPayload, type JobPayload, jobs, type MailboxJobPayload, type NotificationEmailPayload, type RunStep, type SkipReason } from "../db/schema/automations.ts";
import { files } from "../db/schema/docs.ts";
import { lookupSources } from "../db/schema/lookup.ts";
import { emailMessages } from "../db/schema/mail.ts";
import { notificationEmails } from "../db/schema/my-work.ts";
import { items } from "../db/schema/work.ts";
import { lookUp, markSourceNeedsAttention } from "../lookup/run.ts";
import { LookupRefused, type LookupResult } from "../lookup/types.ts";
import { queueMailboxSyncs } from "../mailbox/due.ts";
import { runMailboxJob } from "../mailbox/jobs.ts";
import type { UnknownSenderEvent } from "../mailbox/unknown.ts";
import { failQueuedEmail } from "../mailbox/send.ts";
import { localDay } from "../my-work/days.ts";
import { queueNotificationEmails } from "../notification-email/queue.ts";
import { runNotificationEmailJob, skipQueuedEmails } from "../notification-email/send.ts";
import { stoppedTeams } from "../plans/access.ts";
import { TuesdayError } from "../runtime/errors.ts";
import { roleFromMemberRole } from "../runtime/roles.ts";
import { type RunDeps, runAction } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";
import type { Actor } from "../runtime/types.ts";
import { conditionsMet } from "./conditions.ts";
import { queueDueWork } from "./due.ts";
import { type EmailSent, sendRuleEmail } from "./email.ts";
import { LOOKUP_WAIT_MS, lookupConditionsMet, lookupSummary, MAX_LOOKUP_WAITS, replyNotSeen } from "./mail-rule.ts";
import { writeRuleNotifications } from "./notify.ts";
import { ownTx } from "./own.ts";
import { type EmailReceivedEvent, hasReplyCondition, replyConditionsMet, writeReplySummary } from "./reply.ts";
import { boardShape } from "./shape.ts";
import { fillValues, isRunValue } from "./templates.ts";
import { postWebhook, type WebhookDeps, WebhookError, webhookDepsFromEnv } from "./webhook.ts";
import { teamTimeZone } from "./zone.ts";

export interface RunnerDeps extends RunDeps { webhook?: WebhookDeps }
export interface RunJobsOptions {
  accountId?: string; limit: number; deadlineMs: number; now?: () => Date;
  /** Queue due schedules and date rules first, and clean up old history after. Default true; the kick after a change passes false. */
  maintenance?: boolean;
}
export interface RunJobsResult { claimed: number; succeeded: number; failed: number; skipped: number; retried: number }
type Outcome = "succeeded" | "failed" | "skipped" | "retried";
/** Of these teams, the ones whose background work is stopped (Tuesday Cloud: trial or plan ended). */
export type StoppedTeams = (accountIds: string[]) => Promise<Set<string>>;

/** A stopped team's queued job is finished with this, never run or retried. */
export const JOB_DROPPED = "Dropped: this team needs a plan.";
/** A queued email of a stopped team. */
export const SEND_NEEDS_PLAN = "This team needs a plan to send email.";

/** Network errors, timeouts and 5xx answers retry after these minutes; the attempt after the last one fails. */
export const RETRY_DELAYS_MINUTES = [1, 5, 30] as const;
const MAX_ATTEMPTS = RETRY_DELAYS_MINUTES.length + 1;
const DAY_MS = 86_400_000;
/** Done and failed jobs are kept this long. */
const JOBS_KEPT_DAYS = 7;
const RUNS_KEPT_DAYS = 90;
/** The notification email send log is kept this long (the daily limit looks back 24 hours). */
const NOTIFICATION_EMAILS_KEPT_DAYS = 2;
/** Draft attachments (uploaded for an update that was never posted) are kept this long. */
const DRAFTS_KEPT_HOURS = 24;
/** Kept replies (no item) labelled as these are deleted this long after they were sent. */
const AUTO_KEPT_DAYS = 30;
const AUTO_LABELS = ["out_of_office", "auto_reply", "not_relevant"] as const;

type RuleRow = typeof automations.$inferSelect;
type ItemRow = typeof items.$inferSelect;
interface Job { id: string; accountId: string }
/** attempts is the claim's token: a reclaim bumps it, so a runner whose lock passed can't finish the job any more. */
interface Claimed extends Job { attempts: number }
/** What an email rule runs with: the message that started it, the lookup's answer, and the variables made from both. */
interface MailRun { event: UnknownSenderEvent; lookup: LookupResult | null; vars: Record<string, string>; today: string }
/** A reply on an item (email_received): the variables made from its sender, subject and how the AI read it. */
interface ReplyRun { vars: Record<string, string> }
interface Ready {
  rule: RuleRow; item: ItemRow | null; payload: JobPayload; shape: BoardShape; actor: Actor; attempts: number; startedAt: Date; mail?: MailRun; reply?: ReplyRun;
}
/** A calendar job that is ready to run (calendar/jobs.ts does the work). */
interface CalendarReady { calendar: CalendarJobPayload; attempts: number }
/** A notification email job that is ready to run (notification-email/send.ts does the work). */
interface NotificationReady { notificationEmail: NotificationEmailPayload; attempts: number }
/** A mailbox job (src/mailbox): a check, a history pull, a send or a label. */
interface MailboxReady { mailbox: MailboxJobPayload; attempts: number }

/** Claims due jobs through tuesday_claim_jobs: the only way tuesday_app sees jobs across teams. */
export async function claimJobs(db: Db, opts: { limit: number; accountId?: string; now: Date }): Promise<Job[]> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    const res = await tx.execute(sql`select id, account_id from tuesday_claim_jobs(${opts.limit}::int, ${opts.accountId ?? null}::text, ${opts.now.toISOString()}::timestamptz)`);
    return (res.rows as { id: string; account_id: string }[]).map((r) => ({ id: r.id, accountId: r.account_id }));
  });
}

/**
 * Claims and runs queued jobs (automation, calendar, notification email and mailbox jobs; one team, or all when accountId is
 * absent) until limit jobs or deadlineMs. Jobs are claimed one at a time, right before each runs, so the deadline is
 * checked before every job and no claimed job waits behind slow ones while its 2-minute lock runs out. Each job runs inside withAccount for its own team; each step runs
 * through runAction as the rule's creator (via "automation"). Never throws.
 */
export async function runJobs(deps: RunnerDeps, opts: RunJobsOptions): Promise<RunJobsResult> {
  const now = opts.now ?? (() => new Date());
  const maintenance = opts.maintenance ?? true;
  const started = Date.now();
  const result: RunJobsResult = { claimed: 0, succeeded: 0, failed: 0, skipped: 0, retried: 0 };
  const touched = new Set<string>(opts.accountId ? [opts.accountId] : []);
  // Tuesday Cloud: a team that is not working neither queues nor runs work. Off: every team works.
  const stopped: StoppedTeams | undefined = deps.plans === "cloud" ? (ids) => stoppedTeams(deps.db, ids, now()) : undefined;
  if (maintenance) {
    try {
      await queueDueWork(deps.db, { accountId: opts.accountId, now: now(), stopped });
    } catch (err) {
      console.error("[tuesday] queueing scheduled automations failed", err);
    }
    try {
      await queueNotificationEmails(deps.db, { accountId: opts.accountId, now: now(), mailEnabled: deps.mail !== undefined, stopped });
    } catch (err) {
      console.error("[tuesday] queueing notification emails failed", err);
    }
    try {
      await queueMailboxSyncs(deps.db, { accountId: opts.accountId, now: now(), enabled: deps.mailboxes !== undefined, stopped });
    } catch (err) {
      console.error("[tuesday] queueing mailbox checks failed", err);
    }
  }
  while (result.claimed < opts.limit && Date.now() - started < opts.deadlineMs) {
    let job: Job | undefined;
    try {
      [job] = await claimJobs(deps.db, { limit: 1, accountId: opts.accountId, now: now() });
    } catch (err) {
      // runJobs never throws: callers run it from after(), a cron route and a worker loop.
      console.error("[tuesday] claiming automation jobs failed", err);
      break;
    }
    if (!job) break;
    result.claimed += 1;
    touched.add(job.accountId);
    try {
      result[await runJob(deps, job, now, stopped)] += 1;
    } catch (err) {
      // A database error outside the steps: the job stays locked and is claimed again when the lock passes.
      console.error("[tuesday] automation job crashed", job.id, err);
      result.failed += 1;
    }
  }
  if (!maintenance) return result;
  for (const accountId of touched) {
    try {
      await cleanUp(deps.db, accountId, now());
    } catch (err) {
      console.error("[tuesday] cleaning up automation history failed", accountId, err);
    }
  }
  return result;
}

async function runJob(deps: RunnerDeps, job: Job, now: () => Date, stopped?: StoppedTeams): Promise<Outcome> {
  if (stopped && (await stopped([job.accountId])).has(job.accountId)) return dropJob(deps, job, now);
  const startedAt = now();
  const ready = await withAccount(deps.db, job.accountId, (tx) => prepare(tx, job, startedAt, now));
  if (typeof ready === "string") return ready;
  if ("calendar" in ready) return runCalendar(deps, { ...job, attempts: ready.attempts }, ready.calendar, now);
  if ("notificationEmail" in ready) return runNotificationEmail(deps, { ...job, attempts: ready.attempts }, ready.notificationEmail, now);
  if ("mailbox" in ready) return runMailbox(deps, { ...job, attempts: ready.attempts }, ready.mailbox, now);
  if (ready.rule.trigger.type === "email_from_unknown") return runMailRule(deps, { ...job, attempts: ready.attempts }, ready, now);
  return runSteps(deps, { ...job, attempts: ready.attempts }, ready, now);
}

/**
 * A stopped team's job: finished as failed without running, so it is never run or retried, and a team that pays later
 * gets no backlog. Its queued email is marked not sent and its notification rows skipped; an automation job writes no run.
 */
async function dropJob(deps: RunnerDeps, job: Job, now: () => Date): Promise<Outcome> {
  return withAccount(deps.db, job.accountId, async (tx): Promise<Outcome> => {
    const [row] = await tx.select().from(jobs).where(and(ownTx(tx, job.accountId).own(jobs), eq(jobs.id, job.id)));
    if (!row || row.status !== "running") return "skipped";
    if (!(await finishJob(tx, { ...job, attempts: row.attempts }, "failed", JOB_DROPPED, now()))) return "skipped";
    if (row.kind === "notification_email") await skipQueuedEmails(tx, job.accountId, job.id);
    const mailbox = row.payload as MailboxJobPayload;
    if (row.kind === "mailbox_send" && mailbox.mailbox === "send") await failQueuedEmail(tx, job.accountId, mailbox.messageId, SEND_NEEDS_PLAN);
    return "skipped";
  });
}

/** Runs a calendar job, then finishes it, or retries it the way a failed step is retried (classify decides). */
async function runCalendar(deps: RunnerDeps, job: Claimed, payload: CalendarJobPayload, now: () => Date): Promise<Outcome> {
  try {
    await runCalendarJob(deps, { id: job.id, accountId: job.accountId, payload }, now());
  } catch (err) {
    const failure = classify(err);
    if (failure.retryable && job.attempts <= RETRY_DELAYS_MINUTES.length) return (await requeue(deps, job, failure.message, now)) ? "retried" : "skipped";
    const failed = await withAccount(deps.db, job.accountId, (tx) => finishJob(tx, job, "failed", failure.message, now()));
    return failed ? "failed" : "skipped";
  }
  const done = await withAccount(deps.db, job.accountId, (tx) => finishJob(tx, job, "done", null, now()));
  return done ? "succeeded" : "skipped";
}

/** Runs a mailbox job (a check, a history pull, a send or a label), then finishes it, or retries it like a calendar job. */
async function runMailbox(deps: RunnerDeps, job: Claimed, payload: MailboxJobPayload, now: () => Date): Promise<Outcome> {
  try {
    await runMailboxJob(deps, { id: job.id, accountId: job.accountId, payload }, now());
  } catch (err) {
    const failure = classify(err);
    if (failure.retryable && job.attempts <= RETRY_DELAYS_MINUTES.length) return (await requeue(deps, job, failure.message, now)) ? "retried" : "skipped";
    const failed = await withAccount(deps.db, job.accountId, async (tx) => {
      const ok = await finishJob(tx, job, "failed", failure.message, now());
      if (ok && payload.mailbox === "send") await failQueuedEmail(tx, job.accountId, payload.messageId, `Couldn't reach Google: ${failure.message}`);
      return ok;
    });
    return failed ? "failed" : "skipped";
  }
  const done = await withAccount(deps.db, job.accountId, (tx) => finishJob(tx, job, "done", null, now()));
  return done ? "succeeded" : "skipped";
}

/** Sends a notification email job; SMTP errors retry like calendar jobs, and a job that gives up marks its rows skipped. */
async function runNotificationEmail(deps: RunnerDeps, job: Claimed, payload: NotificationEmailPayload, now: () => Date): Promise<Outcome> {
  try {
    await runNotificationEmailJob(deps, { id: job.id, accountId: job.accountId, payload }, now());
  } catch (err) {
    const failure = classify(err);
    if (failure.retryable && job.attempts <= RETRY_DELAYS_MINUTES.length) return (await requeue(deps, job, failure.message, now)) ? "retried" : "skipped";
    const failed = await withAccount(deps.db, job.accountId, async (tx) => {
      const ok = await finishJob(tx, job, "failed", failure.message, now());
      if (ok) await skipQueuedEmails(tx, job.accountId, job.id);
      return ok;
    });
    return failed ? "failed" : "skipped";
  }
  const done = await withAccount(deps.db, job.accountId, (tx) => finishJob(tx, job, "done", null, now()));
  return done ? "succeeded" : "skipped";
}

/** Queues the job again after its attempt's delay. Returns false when another runner holds the job now. */
async function requeue(deps: RunnerDeps, job: Claimed, lastError: string, now: () => Date, payload?: JobPayload): Promise<boolean> {
  const delayMs = RETRY_DELAYS_MINUTES[job.attempts - 1]! * 60_000;
  const requeued = await withAccount(deps.db, job.accountId, (tx) => tx.update(jobs)
    .set({ status: "queued", runAt: new Date(now().getTime() + delayMs), lockedUntil: null, lastError, ...(payload ? { payload } : {}), updatedAt: now() })
    .where(heldBy(tx, job)).returning({ id: jobs.id }));
  return requeued.length > 0;
}

/** Queues the job again after delayMs without using up an attempt: waiting for a source is not a failure. */
async function waitFor(deps: RunnerDeps, job: Claimed, delayMs: number, payload: JobPayload, now: () => Date): Promise<boolean> {
  const waiting = await withAccount(deps.db, job.accountId, (tx) => tx.update(jobs)
    .set({ status: "queued", runAt: new Date(now().getTime() + delayMs), lockedUntil: null, attempts: job.attempts - 1, payload, updatedAt: now() })
    .where(heldBy(tx, job)).returning({ id: jobs.id }));
  return waiting.length > 0;
}

/** Only while this claim still holds the job: running, with the attempts count it was claimed with. */
const heldBy = (tx: Tx, job: Claimed) =>
  and(ownTx(tx, job.accountId).own(jobs), eq(jobs.id, job.id), eq(jobs.status, "running"), eq(jobs.attempts, job.attempts));

/** Returns false when another runner reclaimed the job (this one's lock ran out); then nothing is written. */
async function finishJob(tx: Tx, job: Claimed, status: "done" | "failed", lastError: string | null, at: Date, payload?: JobPayload): Promise<boolean> {
  const updated = await tx.update(jobs).set({ status, lockedUntil: null, lastError, updatedAt: at, ...(payload ? { payload } : {}) })
    .where(heldBy(tx, job)).returning({ id: jobs.id });
  return updated.length > 0;
}

/** Fingerprint of the actions a job's saved steps ran, so a retry can tell whether the rule's actions changed since. */
const actionsKey = (actions: RuleAction[]) => createHash("sha256").update(JSON.stringify(actions)).digest("base64url");

/**
 * The id email_sends records for one step of a job (a UUID from the job id and the step's position): a retry of that
 * step skips whoever it already emailed, while another send_email step of the same rule still emails them.
 */
const emailSendKey = (jobId: string, step: number) => {
  const h = createHash("sha256").update(`${jobId}:${step}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

/** Loads the job, rule and item and decides whether the steps run. Records the run itself when they don't. */
async function prepare(tx: Tx, job: Job, startedAt: Date, now: () => Date): Promise<Outcome | Ready | CalendarReady | NotificationReady | MailboxReady> {
  const { own } = ownTx(tx, job.accountId);
  const [row] = await tx.select().from(jobs).where(and(own(jobs), eq(jobs.id, job.id)));
  if (!row || row.status !== "running") return "skipped";
  const claim: Claimed = { ...job, attempts: row.attempts };
  if (row.kind === "calendar") {
    if (row.attempts > MAX_ATTEMPTS) {
      await finishJob(tx, claim, "failed", `Gave up after ${MAX_ATTEMPTS} attempts: ${row.lastError ?? "the worker stopped before finishing"}`, now());
      return "failed";
    }
    return { calendar: row.payload as CalendarJobPayload, attempts: row.attempts };
  }
  if (row.kind === "notification_email") {
    if (row.attempts > MAX_ATTEMPTS) {
      await finishJob(tx, claim, "failed", `Gave up after ${MAX_ATTEMPTS} attempts: ${row.lastError ?? "the worker stopped before finishing"}`, now());
      await skipQueuedEmails(tx, job.accountId, job.id);
      return "failed";
    }
    return { notificationEmail: row.payload as NotificationEmailPayload, attempts: row.attempts };
  }
  if (row.kind === "mailbox_sync" || row.kind === "mailbox_backfill" || row.kind === "mailbox_send" || row.kind === "mailbox_label") {
    if (row.attempts > MAX_ATTEMPTS) {
      await finishJob(tx, claim, "failed", `Gave up after ${MAX_ATTEMPTS} attempts: ${row.lastError ?? "the worker stopped before finishing"}`, now());
      const gaveUp = row.payload as MailboxJobPayload;
      if (gaveUp.mailbox === "send") await failQueuedEmail(tx, job.accountId, gaveUp.messageId, "Couldn't reach Google. Try again.");
      return "failed";
    }
    return { mailbox: row.payload as MailboxJobPayload, attempts: row.attempts };
  }
  // kind "automation" always carries a JobPayload (queue.ts and due.ts write them).
  const payload = row.payload as JobPayload;
  const [rule] = await tx.select().from(automations).where(and(own(automations), eq(automations.id, payload.automationId)));
  if (!rule) {
    // A deleted rule's runs were deleted with it, so there is nothing to record.
    await finishJob(tx, claim, "done", null, now());
    return "skipped";
  }
  /** Finishes the job and records the run, unless another runner holds the job now. */
  const settle = async (outcome: Outcome, run: Pick<typeof automationRuns.$inferInsert, "status" | "reason" | "error" | "steps">): Promise<Outcome> => {
    if (!(await finishJob(tx, claim, run.status === "failed" ? "failed" : "done", run.error ?? null, now()))) return "skipped";
    await tx.insert(automationRuns).values({
      accountId: job.accountId, automationId: rule.id, itemId: payload.itemId, event: payload.event, depth: payload.depth,
      startedAt, finishedAt: now(), ...run,
    });
    return outcome;
  };
  if (row.attempts > MAX_ATTEMPTS) {
    return settle("failed", { status: "failed", error: `Gave up after ${MAX_ATTEMPTS} attempts: ${row.lastError ?? "the worker stopped before finishing"}` });
  }
  if (!rule.enabled) return settle("skipped", { status: "skipped", reason: "rule_off" });
  const [creator] = await tx.select({ role: member.role }).from(member)
    .where(and(eq(member.organizationId, job.accountId), eq(member.userId, rule.createdBy)));
  if (!creator) {
    const outcome = await settle("failed", { status: "failed", error: CREATOR_LEFT });
    if (outcome === "failed") {
      await tx.update(automations).set({ enabled: false, disabledReason: CREATOR_LEFT, updatedAt: now() })
        .where(and(own(automations), eq(automations.id, rule.id)));
    }
    return outcome;
  }
  let item: ItemRow | null = null;
  if (payload.itemId) {
    const [found] = await tx.select().from(items).where(and(own(items), eq(items.id, payload.itemId), isNull(items.deletedAt)));
    if (!found) return settle("skipped", { status: "skipped", reason: "item_gone" });
    // Moved to another board before this job ran: the rule's column ids no longer fit the item.
    if (found.boardId !== rule.boardId) return settle("skipped", { status: "skipped", reason: "item_moved" });
    item = found;
  }
  let reply: ReplyRun | undefined;
  if (rule.trigger.type === "email_received") {
    const event = payload.event.payload as unknown as EmailReceivedEvent;
    // A reply the rule's AI label conditions don't want: no run, like mail from a sender no rule is for.
    if (!replyConditionsMet(rule.conditions, event.reply)) {
      await finishJob(tx, claim, "done", null, now());
      return "skipped";
    }
    reply = { vars: mailVariables({ sender: event.from, subject: event.subject, mailbox: event.mailbox ?? "", reply: event.reply }) };
  }
  const shape = await boardShape(ownTx(tx, job.accountId), rule.boardId);
  if (item && rule.conditions.length > 0) {
    const today = localDay(now(), await teamTimeZone(ownTx(tx, job.accountId)));
    if (!conditionsMet(rule.conditions, item.values, shape.columns.filter((c) => c.scope === "item"), today)) {
      return settle("skipped", { status: "skipped", reason: "conditions_not_met" });
    }
  }
  // Other boards are checked by the step itself, which fails with not_found when a target board or group is gone.
  const problems = ruleProblems(rule, { ...shape, boards: undefined });
  if (problems.length > 0) return settle("failed", { status: "failed", error: `Needs fixing: ${problems.join("; ")}` });
  const actor: Actor = { userId: rule.createdBy, role: roleFromMemberRole(creator.role), via: "automation", automationId: rule.id, depth: payload.depth };
  return { rule, item, payload, shape, actor, attempts: row.attempts, startedAt, ...(reply ? { reply } : {}) };
}

function classify(err: unknown): { retryable: boolean; code: string; message: string } {
  if (err instanceof WebhookError) return { retryable: err.retryable, code: "webhook", message: err.message };
  if (err instanceof TuesdayError) return { retryable: false, code: err.code, message: err.message };
  return { retryable: true, code: "error", message: err instanceof Error ? err.message : String(err) };
}

/**
 * An email rule. The lookup is an HTTP call, so it runs here, outside any transaction, and once: its answer is kept in
 * the job. A sender the source doesn't know ends the job without a run. While Instantly hasn't seen the reply the job
 * waits two minutes, twice at most, then goes on without an interest. Then the lookup conditions, then the steps.
 * A forced job (Add as lead) goes on when the lookup finds nobody, doesn't wait and skips the conditions.
 */
async function runMailRule(deps: RunnerDeps, job: Claimed, ready: Ready, now: () => Date): Promise<Outcome> {
  const { rule } = ready;
  const trigger = rule.trigger as Extract<Trigger, { type: "email_from_unknown" }>;
  const event = ready.payload.event.payload as unknown as UnknownSenderEvent;
  let payload = ready.payload;
  let lookup: LookupResult | null = payload.lookup ?? null;
  const fail = async (error: string): Promise<Outcome> =>
    (await finishRun(deps, job, ready, { status: "failed", steps: [], error }, payload, now)) ? "failed" : "skipped";
  // How the AI read the reply decides first, before any lookup: a rule that doesn't want it writes no run. Add as lead (force) skips this.
  if (!payload.force && !replyConditionsMet(rule.conditions, event.reply)) {
    await withAccount(deps.db, job.accountId, (tx) => finishJob(tx, job, "done", null, now()));
    return "skipped";
  }

  if (trigger.lookup && !lookup) {
    const sourceId = trigger.lookup.sourceId;
    const source = await withAccount(deps.db, job.accountId, async (tx) => {
      const { own } = ownTx(tx, job.accountId);
      return (await tx.select().from(lookupSources).where(and(own(lookupSources), eq(lookupSources.id, sourceId))))[0];
    });
    if (!source) return fail("Needs fixing: Trigger: the lookup was removed");
    if (!deps.lookups) return fail(NO_LOOKUP_KEY);
    // Already refused once: don't call again (or tell the admin again) until they fix it in Settings → Email.
    if (source.status !== "active") return fail(`${source.name} needs attention: ${source.lastError ?? "open Settings → Email"}`);
    let found: LookupResult;
    try {
      found = await lookUp(deps.lookups, source, {
        email: event.from.address, name: event.from.name, subject: event.subject, mailbox: event.mailbox, board: { id: rule.boardId, name: ready.shape.name },
      });
    } catch (err) {
      if (err instanceof LookupRefused) {
        const told = await withAccount(deps.db, job.accountId, (tx) => markSourceNeedsAttention(ownTx(tx, job.accountId), source, rule.boardId, err.reason));
        for (const userId of told) await deps.bus.emit({ type: "my_work.changed", accountId: job.accountId, actor: ready.actor, payload: { myWorkUserId: userId } });
        return fail(err.reason);
      }
      const failure = classify(err);
      if (failure.retryable && ready.attempts <= RETRY_DELAYS_MINUTES.length) return (await requeue(deps, job, failure.message, now)) ? "retried" : "skipped";
      return fail(`Lookup: ${failure.message}`);
    }
    // A reply the AI read, on a rule that asked how it read: the reading decided above, so a sender the lookup doesn't
    // know still gets an item, with the lookup's variables empty (a referral, a second address, a list Instantly lost).
    const readDecided = !!event.reply && hasReplyCondition(rule.conditions);
    if (!found.found && !payload.force && !readDecided) {
      // A newsletter, a stranger: no item, and no run to clutter the history.
      await withAccount(deps.db, job.accountId, (tx) => finishJob(tx, job, "done", null, now()));
      return "skipped";
    }
    if (found.found && replyNotSeen(found, event.date)) {
      const waits = payload.lookupWaits ?? 0;
      // A teammate asked for the lead (force): it shouldn't wait minutes for a label no condition will read.
      if (!payload.force && waits < MAX_LOOKUP_WAITS) return (await waitFor(deps, job, LOOKUP_WAIT_MS, { ...payload, lookupWaits: waits + 1 }, now)) ? "retried" : "skipped";
      // Still not seen: any label is from an older reply, so go on without one.
      found = { ...found, interest: "" };
    }
    lookup = found;
    // Nobody found (a forced run, or a reply the AI read): the lookup's variables are empty and the run shows no lookup answer.
    payload = found.found
      ? { ...payload, lookup, event: { ...payload.event, payload: { ...payload.event.payload, lookup: lookupSummary(source.name, found) } } }
      : { ...payload, lookup };
  }

  const zone = await withAccount(deps.db, job.accountId, (tx) => teamTimeZone(ownTx(tx, job.accountId)));
  const vars = mailVariables({ sender: event.from, subject: event.subject, mailbox: event.mailbox, lookup, reply: event.reply });
  const mailReady: Ready = { ...ready, payload, mail: { event, lookup, vars, today: localDay(ready.startedAt, zone) } };
  // Add as lead (force) skips the conditions: the teammate decided.
  if (!payload.force && !lookupConditionsMet(rule.conditions, vars)) {
    await finishRun(deps, job, mailReady, { status: "skipped", reason: "conditions_not_met", steps: [], error: null }, payload, now);
    return "skipped";
  }
  return runSteps(deps, job, mailReady, now);
}

/**
 * Runs the steps not yet done, then records the run. A retry carries on from the failed step, unless the rule's actions
 * up to that step changed since (an edit while the retry waited): then it starts again from the first action, so no
 * step is skipped or matched against a different action.
 */
async function runSteps(deps: RunnerDeps, job: Claimed, ready: Ready, now: () => Date): Promise<Outcome> {
  const { rule, payload } = ready;
  let steps: RunStep[] = [...payload.steps];
  let createdItemId = payload.createdItemId;
  let createdItemName = payload.createdItemName;
  if (steps.length > 0 && payload.doneActions !== actionsKey(rule.actions.slice(0, steps.length))) {
    steps = [];
    createdItemId = undefined;
    createdItemName = undefined;
  }
  for (let i = steps.length; i < rule.actions.length; i++) {
    const action = rule.actions[i]!;
    try {
      const done = await runStep(deps, job.accountId, ready, action, { id: createdItemId, name: createdItemName }, emailSendKey(job.id, i), job.id);
      if (done?.skip) {
        // An email rule whose sender is on the board by now (the later steps have no item), or a replies summary with no replies.
        await finishRun(deps, job, ready, { status: "skipped", reason: done.skip, steps, error: null }, { ...payload, steps }, now);
        return "skipped";
      }
      if (done?.created) {
        createdItemId = done.created;
        createdItemName = done.createdName;
      }
      steps.push({ type: action.type, ok: true, ...(done?.sent ? { sent: done.sent } : {}) });
    } catch (err) {
      const failure = classify(err);
      // createdItemId undefined (after a restart) is left out of the stored JSON.
      const progress: JobPayload = { ...payload, steps: [...steps], doneActions: actionsKey(rule.actions.slice(0, steps.length)), createdItemId, createdItemName };
      if (failure.retryable && ready.attempts <= RETRY_DELAYS_MINUTES.length) {
        return (await requeue(deps, job, failure.message, now, progress)) ? "retried" : "skipped";
      }
      steps.push({ type: action.type, ok: false, error: { code: failure.code, message: failure.message } });
      const finished = await finishRun(deps, job, ready, { status: "failed", steps, error: `Step ${i + 1} (${action.type}): ${failure.message}` }, { ...progress, steps }, now);
      return finished ? "failed" : "skipped";
    }
  }
  return (await finishRun(deps, job, ready, { status: "succeeded", steps, error: null }, { ...payload, steps, createdItemId, createdItemName }, now)) ? "succeeded" : "skipped";
}

/** Finishes the job and records the run; does nothing when another runner reclaimed the job meanwhile. */
async function finishRun(
  deps: RunnerDeps, job: Claimed, ready: Ready,
  run: { status: "succeeded" | "failed" | "skipped"; reason?: SkipReason; steps: RunStep[]; error: string | null }, payload: JobPayload, now: () => Date,
): Promise<boolean> {
  return withAccount(deps.db, job.accountId, async (tx) => {
    if (!(await finishJob(tx, job, run.status === "failed" ? "failed" : "done", run.error, now(), payload))) return false;
    await tx.insert(automationRuns).values({
      accountId: job.accountId, automationId: ready.rule.id,
      // An email rule starts without an item: its run points at the item it created. Its event carries the lookup's summary.
      itemId: ready.mail ? (payload.createdItemId ?? null) : ready.payload.itemId,
      event: ready.mail ? payload.event : ready.payload.event,
      depth: ready.payload.depth, startedAt: ready.startedAt, finishedAt: now(), ...run,
    });
    return true;
  });
}

/** One action. Returns the item it created, whom an email went to, or `skip` when an email rule's sender is already on the board. */
async function runStep(
  deps: RunnerDeps, accountId: string, ready: Ready, action: RuleAction, created: { id?: string; name?: string }, sendKey: string, jobId: string,
): Promise<{ created?: string; createdName?: string; sent?: EmailSent; skip?: SkipReason } | undefined> {
  const { rule, item, shape, actor, mail, reply } = ready;
  const call = (name: string, input: unknown) => runAction(deps, { name, input, accountId, actor });
  // {item} is the triggering item; in an email rule, the item the rule created. A reply on an item also fills {reply.reason} and the like.
  const textVars = mail?.vars ?? reply?.vars;
  const vars = { item: item?.name ?? (mail ? created.name ?? "" : ""), board: shape.name, ...(textVars ? { mail: textVars } : {}) };
  /** A name filled from variables; one that comes out empty becomes the sender's address. */
  const mailName = (template: string, m: MailRun) => fillTemplate(template, vars).trim().slice(0, 500) || m.event.from.address;
  const mailValues = (scope: "item" | "subitem", values: Record<string, unknown> | undefined, m: MailRun) =>
    fillValues(shape.columns.filter((c) => c.scope === scope), values ?? {}, { mail: m.vars, board: shape.name, today: m.today, creator: rule.createdBy });
  const itemId = () => {
    if (!item) throw new TuesdayError("invalid", `${action.type} needs an item, and schedule rules have none`);
    return item.id;
  };
  switch (action.type) {
    case "set_column": {
      let value = action.value;
      const col = shape.columns.find((c) => c.id === action.columnId && c.scope === "item");
      if (reply && col && col.type !== "people" && value !== TODAY && isRunValue(col, value)) {
        // A reply's variables: a value that comes out empty, or isn't a day in a Date column, leaves the column as it is.
        const zone = await withAccount(deps.db, accountId, (tx) => teamTimeZone(ownTx(tx, accountId)));
        const filled = fillValues([col], { [col.id]: value }, { mail: reply.vars, board: shape.name, today: localDay(ready.startedAt, zone), creator: rule.createdBy });
        if (!(col.id in filled)) return undefined;
        value = filled[col.id];
      }
      if (value === TODAY && col?.type === "date") {
        const zone = await withAccount(deps.db, accountId, (tx) => teamTimeZone(ownTx(tx, accountId)));
        value = { date: localDay(ready.startedAt, zone) };
      }
      await call("items.update", { itemId: itemId(), values: { [action.columnId]: value } });
      return undefined;
    }
    case "move_to_group":
      await call("items.move", { itemId: itemId(), groupId: action.groupId });
      return undefined;
    case "assign_person": {
      const person = action.person === CREATOR ? item?.createdBy : action.person;
      if (!person) throw new TuesdayError("invalid", "This item has no creator to assign");
      const current = (await call("items.get", { itemId: itemId() })) as { values: Record<string, unknown> };
      const existing = current.values[action.columnId];
      const people = Array.isArray(existing) ? existing.filter((x): x is string => typeof x === "string") : [];
      if (people.includes(person)) return undefined;
      const single = shape.columns.find((c) => c.id === action.columnId)?.settings.multiple === false;
      await call("items.update", { itemId: itemId(), values: { [action.columnId]: single ? [person] : [...people, person] } });
      return undefined;
    }
    case "create_item": {
      if (mail) {
        const values = mailValues("item", action.values, mail);
        const out = (await call("automations.createSenderItem", {
          jobId, boardId: rule.boardId, groupId: action.groupId, name: mailName(action.name, mail), address: mail.event.from.address,
          ...(Object.keys(values).length ? { values } : {}),
        })) as { created: boolean; itemId: string | null; name: string | null };
        return out.created ? { created: out.itemId!, createdName: out.name ?? undefined } : { skip: "already_on_board" };
      }
      const boardId = action.boardId ?? rule.boardId;
      const copied = action.copyValues && item ? await copyItemValues(deps, accountId, item, boardId) : {};
      const values = { ...copied, ...(action.values ?? {}) };
      const created = (await call("items.create", {
        boardId, groupId: action.groupId, name: fillTemplate(action.name, vars), ...(Object.keys(values).length ? { values } : {}),
      })) as { id: string };
      return { created: created.id };
    }
    case "create_subitem": {
      if (mail) {
        // Validation puts a Create an item step first; a rule edited by hand could still lack it.
        if (!created.id) throw new TuesdayError("invalid", "Add the subitem after a Create an item step");
        const values = mailValues("subitem", action.values, mail);
        await call("items.create", { boardId: rule.boardId, parentId: created.id, name: mailName(action.name, mail), ...(Object.keys(values).length ? { values } : {}) });
        return undefined;
      }
      await call("items.create", { boardId: rule.boardId, parentId: itemId(), name: fillTemplate(action.name, vars), ...(action.values ? { values: action.values } : {}) });
      return undefined;
    }
    case "post_comment":
      await call("comments.create", { itemId: itemId(), body: fillTemplate(action.body, vars) });
      return undefined;
    case "notify":
      await notifyStep(deps, accountId, ready, action, item?.id ?? created.id, vars);
      return undefined;
    case "webhook":
      await postWebhook(deps.webhook ?? webhookDepsFromEnv(), {
        url: action.url,
        secret: rule.webhookSecret,
        body: {
          rule: { id: rule.id, name: rule.name, sentence: describeRule(rule, shape) },
          event: ready.payload.event,
          item: item ? await call("items.get", { itemId: item.id }) : mail && created.id ? await call("items.get", { itemId: created.id }) : null,
          board: { id: rule.boardId, name: shape.name },
          ...(mail ? {
            sender: mail.event.from,
            email: { subject: mail.event.subject, mailbox: mail.event.mailbox, messageId: mail.event.messageId, date: mail.event.date },
            lookup: mail.lookup,
          } : {}),
        },
      });
      return undefined;
    case "move_to_board":
      await call("items.moveToBoard", { itemId: itemId(), boardId: action.boardId, groupId: action.groupId });
      return undefined;
    case "reply_summary": {
      const told = await withAccount(deps.db, accountId, (tx) => writeReplySummary(ownTx(tx, accountId), accountId, {
        ruleId: rule.id, boardId: rule.boardId, boardName: shape.name, person: action.person, createdBy: rule.createdBy, to: ready.startedAt,
      }));
      if (told === null) return { skip: "no_replies" };
      for (const userId of told) await deps.bus.emit({ type: "my_work.changed", accountId, actor, payload: { myWorkUserId: userId } });
      return undefined;
    }
    case "send_email": {
      const sent = await sendRuleEmail(deps.db, deps.mail, {
        accountId, jobId: sendKey, automationId: rule.id, boardId: rule.boardId, item: item ? { id: item.id, name: item.name } : null,
        shape, action, appUrl: deps.appUrl ?? "http://localhost:3000", now: new Date(),
      });
      return { sent };
    }
  }
}

/** Notify has no Tuesday action: write the Inbox entries here, under the team's row-level security. */
async function notifyStep(deps: RunnerDeps, accountId: string, ready: Ready, action: Extract<RuleAction, { type: "notify" }>, itemId: string | undefined, vars: Parameters<typeof fillTemplate>[1]) {
  if (!itemId) throw new TuesdayError("invalid", "Notify needs an item: on a schedule, put Create an item before it");
  // Trimmed: a variable that comes out empty at the end ("replied. {reply.reason}") leaves no stray space.
  const summary = `${fillTemplate(action.message, vars).trim()} · ${describeRule(ready.rule, ready.shape)}`;
  const notified = await withAccount(deps.db, accountId, async (tx) => {
    let recipients = [action.person];
    const peopleColumn = ready.shape.columns.find((c) => c.id === action.person && c.scope === "item" && c.type === "people");
    if (peopleColumn) {
      const [row] = await tx.select({ values: items.values }).from(items).where(and(ownTx(tx, accountId).own(items), eq(items.id, itemId)));
      const v = row?.values[peopleColumn.id];
      recipients = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    }
    return writeRuleNotifications(tx, { accountId, actorId: ready.rule.createdBy, itemId, recipients, summary });
  });
  for (const userId of notified) await deps.bus.emit({ type: "my_work.changed", accountId, actor: ready.actor, payload: { myWorkUserId: userId } });
}

/** The triggering item's values in another board's item columns (same title and type). Files stay with their item. */
async function copyItemValues(deps: RunnerDeps, accountId: string, item: ItemRow, toBoardId: string): Promise<Record<string, unknown>> {
  return withAccount(deps.db, accountId, async (tx) => {
    const ctx = ownTx(tx, accountId);
    const from = (await boardColumns(ctx, item.boardId)).filter((c) => c.scope === "item");
    const to = (await boardColumns(ctx, toBoardId)).filter((c) => c.scope === "item");
    const memberIds = new Set((await teamMembers(ctx)).map((m) => m.userId));
    return carryValues(from, to, item.values, memberIds, { files: false }).values;
  });
}

/**
 * Lazy cleanup for one team: done and failed jobs after 7 days, runs after 90, the notification email send log after 2,
 * draft attachments are soft-deleted after 24 hours, and kept replies with no item that were out of office, automatic or
 * not relevant are deleted 30 days after they were sent. The worker and cron run it, not kicks.
 */
async function cleanUp(db: Db, accountId: string, now: Date) {
  await withAccount(db, accountId, async (tx) => {
    const { own } = ownTx(tx, accountId);
    await tx.delete(jobs).where(and(own(jobs), inArray(jobs.status, ["done", "failed"]), lt(jobs.updatedAt, new Date(now.getTime() - JOBS_KEPT_DAYS * DAY_MS))));
    await tx.delete(automationRuns).where(and(own(automationRuns), lt(automationRuns.startedAt, new Date(now.getTime() - RUNS_KEPT_DAYS * DAY_MS))));
    await tx.delete(notificationEmails).where(and(own(notificationEmails), lt(notificationEmails.sentAt, new Date(now.getTime() - NOTIFICATION_EMAILS_KEPT_DAYS * DAY_MS))));
    await tx.update(files).set({ deletedAt: now })
      .where(and(own(files), isDraft(), isNull(files.deletedAt), lt(files.draftAt, new Date(now.getTime() - DRAFTS_KEPT_HOURS * 3_600_000))));
    await tx.delete(emailMessages).where(and(own(emailMessages), isNull(emailMessages.itemId), inArray(emailMessages.label, [...AUTO_LABELS]),
      lt(emailMessages.sentAt, new Date(now.getTime() - AUTO_KEPT_DAYS * DAY_MS))));
  });
}
