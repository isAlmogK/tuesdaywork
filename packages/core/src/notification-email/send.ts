import { and, asc, count, eq, gt, inArray } from "drizzle-orm";
import { ownTx } from "../automations/own.ts";
import type { Tx } from "../db/client.ts";
import { member, organization, user } from "../db/schema/auth.ts";
import type { NotificationEmailPayload } from "../db/schema/automations.ts";
import { notificationEmails, notifications, userPrefs } from "../db/schema/my-work.ts";
import { boards, items } from "../db/schema/work.ts";
import type { RunDeps } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";
import { composeNotificationEmail, type EmailEntry } from "./compose.ts";
import { EMAIL_PREF_COLUMN, type EmailKind, isEmailKind } from "./kinds.ts";
import { signUnsubscribe } from "./token.ts";

/** Notification emails one person may get from one team in any 24 hours. Past it, entries stay in the Inbox only. */
export const DAILY_EMAIL_LIMIT = 20;
const DAY_MS = 86_400_000;

/** A job that gave up: its rows will never be emailed. */
export async function skipQueuedEmails(tx: Tx, accountId: string, jobId: string): Promise<void> {
  const { own } = ownTx(tx, accountId);
  await tx.update(notifications).set({ emailState: "skipped" })
    .where(and(own(notifications), eq(notifications.emailJobId, jobId), eq(notifications.emailState, "queued")));
}

/**
 * Sends one person's notification email. Re-checks each queued row (read, cleared, snoozed, item gone, kind switched
 * off, recipient left) and the daily limit, sends what's left as one email and records it. A retry after a recorded
 * send only marks the rows sent. SMTP errors throw, so the runner retries.
 */
export async function runNotificationEmailJob(deps: RunDeps, job: { id: string; accountId: string; payload: NotificationEmailPayload }, now: Date): Promise<void> {
  const { accountId } = job;
  const { userId } = job.payload.notificationEmail;
  const plan = await withAccount(deps.db, accountId, async (tx) => {
    const { own } = ownTx(tx, accountId);
    const forJob = and(own(notifications), eq(notifications.emailJobId, job.id), eq(notifications.emailState, "queued"));
    const [already] = await tx.select({ id: notificationEmails.id }).from(notificationEmails)
      .where(and(own(notificationEmails), eq(notificationEmails.jobId, job.id)));
    if (already) {
      await tx.update(notifications).set({ emailState: "sent" }).where(forJob);
      return null;
    }
    const rows = await tx.select({
      id: notifications.id, kind: notifications.kind, summary: notifications.summary, readAt: notifications.readAt,
      clearedAt: notifications.clearedAt, snoozedUntil: notifications.snoozedUntil, actorName: user.name,
      itemId: items.id, itemName: items.name, itemDeletedAt: items.deletedAt, boardId: boards.id, boardName: boards.name, boardDeletedAt: boards.deletedAt,
    }).from(notifications)
      .innerJoin(items, eq(items.id, notifications.itemId))
      .innerJoin(boards, eq(boards.id, items.boardId))
      .leftJoin(user, eq(user.id, notifications.actorId))
      .where(forJob).orderBy(asc(notifications.createdAt), asc(notifications.id));
    if (rows.length === 0) return null;
    // member and user are Better Auth's tables with no row-level security: filter by the team explicitly.
    const [recipient] = await tx.select({ email: user.email }).from(member).innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, accountId), eq(member.userId, userId)));
    const [team] = await tx.select({ name: organization.name }).from(organization).where(eq(organization.id, accountId));
    const [prefs] = await tx.select().from(userPrefs).where(and(own(userPrefs), eq(userPrefs.userId, userId)));
    const [recent] = await tx.select({ n: count() }).from(notificationEmails)
      .where(and(own(notificationEmails), eq(notificationEmails.userId, userId), gt(notificationEmails.sentAt, new Date(now.getTime() - DAY_MS))));
    const wanted = (kind: string): kind is EmailKind => isEmailKind(kind) && (prefs?.[EMAIL_PREF_COLUMN[kind]] ?? true);
    const underLimit = (recent?.n ?? 0) < DAILY_EMAIL_LIMIT;
    // Without a mailer, a signing secret or the app's address (for links), nothing can be sent: skip.
    const keep = rows.filter((r) => recipient && underLimit && deps.mail && deps.unsubscribeSecret && deps.appUrl && !r.readAt && !r.clearedAt
      && !(r.snoozedUntil && r.snoozedUntil.getTime() > now.getTime()) && !r.itemDeletedAt && !r.boardDeletedAt && wanted(r.kind));
    const keepIds = new Set(keep.map((r) => r.id));
    const skipIds = rows.filter((r) => !keepIds.has(r.id)).map((r) => r.id);
    if (skipIds.length) await tx.update(notifications).set({ emailState: "skipped" }).where(and(own(notifications), inArray(notifications.id, skipIds)));
    if (keep.length === 0 || !recipient) return null;
    const entries: EmailEntry[] = keep.map((r) => ({
      kind: r.kind as EmailKind, actorName: r.actorName, itemId: r.itemId, itemName: r.itemName, boardId: r.boardId, boardName: r.boardName, summary: r.summary,
    }));
    return { to: recipient.email, teamName: team?.name ?? "your team", entries, ids: [...keepIds] };
  });
  if (!plan) return;
  const kinds = [...new Set(plan.entries.map((e) => e.kind))];
  const token = signUnsubscribe(deps.unsubscribeSecret!, { accountId, userId, kinds });
  const message = composeNotificationEmail({ entries: plan.entries, teamName: plan.teamName, appUrl: deps.appUrl!, token });
  await deps.mail!.send({ to: plan.to, ...message });
  await withAccount(deps.db, accountId, async (tx) => {
    const { own } = ownTx(tx, accountId);
    await tx.insert(notificationEmails).values({ accountId, userId, jobId: job.id, count: plan.entries.length, sentAt: now });
    await tx.update(notifications).set({ emailState: "sent" }).where(and(own(notifications), inArray(notifications.id, plan.ids)));
  });
}
