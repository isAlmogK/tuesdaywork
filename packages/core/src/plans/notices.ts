import { and, eq, inArray, lte, ne, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { member, organization, user } from "../db/schema/auth.ts";
import { planEmails, teamPlans } from "../db/schema/plans.ts";
import type { Mailer } from "../mail/mail.ts";
import { escapeHtml } from "../mail/markdown.ts";
import { teamAccess, type PlanRow } from "./access.ts";

/**
 * The emails to a team's owners and admins before its trial or plan ends and before its data is deleted (spec
 * 2026-12-16-tuesday-trial-and-lock-design.md, P6). Owner connection: plan_emails has no grant to tuesday_app.
 */
export type NoticeKind = "trial_3_days" | "trial_1_day" | "trial_ended" | "plan_ended" | "delete_14_days" | "delete_1_day";

const DAY_MS = 86_400_000;
/** A notice later than this is dropped (the banner says it), except the deletion warnings, which are always sent. */
const LATE_MS = 2 * DAY_MS;
const DELETION: ReadonlySet<NoticeKind> = new Set(["delete_14_days", "delete_1_day"]);

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const before = (date: Date, days: number) => new Date(date.getTime() - days * DAY_MS);

/** Every notice this row will get, with when it is due. ref is the deadline's ISO date, so a moved deadline is told again. */
function schedule(row: PlanRow, now: Date): { kind: NoticeKind; at: Date; ref: string }[] {
  const access = teamAccess(row, now);
  const list: { kind: NoticeKind; at: Date; ref: string }[] = [];
  if (row.status === "trial" && access.endsAt) {
    const end = access.endsAt, ref = isoDay(end);
    list.push({ kind: "trial_3_days", at: before(end, 3), ref }, { kind: "trial_1_day", at: before(end, 1), ref }, { kind: "trial_ended", at: end, ref });
  }
  if (row.status === "active" && row.paidUntil) list.push({ kind: "plan_ended", at: row.paidUntil, ref: isoDay(row.paidUntil) });
  if (access.deleteAt) {
    const ref = isoDay(access.deleteAt);
    list.push({ kind: "delete_14_days", at: before(access.deleteAt, 14), ref }, { kind: "delete_1_day", at: before(access.deleteAt, 1), ref });
  }
  return list;
}

/**
 * The notice due now, if any: only the latest one that is due, so a server that was down sends one email, not three.
 * One more than 2 days late is dropped, except the two deletion warnings.
 */
export function dueNotice(row: PlanRow, now: Date): { kind: NoticeKind; ref: string } | null {
  let latest: { kind: NoticeKind; at: Date; ref: string } | null = null;
  for (const n of schedule(row, now)) if (n.at.getTime() <= now.getTime() && (!latest || n.at.getTime() >= latest.at.getTime())) latest = n;
  if (!latest) return null;
  if (now.getTime() - latest.at.getTime() > LATE_MS && !DELETION.has(latest.kind)) return null;
  return { kind: latest.kind, ref: latest.ref };
}

const dateText = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const day = (date: Date | null) => (date ? dateText.format(date) : "");
/** Header text: no line breaks, so a team's name can't add a header. */
const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * The subject, plain text and simple escaped HTML of one notice. Dates are computed by teamAccess from the row. No
 * prices: the plan screen has them.
 */
export function composePlanNotice(input: { kind: NoticeKind; teamName: string; accountId: string; row: PlanRow; appUrl: string }) {
  const team = oneLine(input.teamName) || "your team";
  // The team's own plan screen, so an admin of several teams lands on this one.
  const url = `${input.appUrl.replace(/\/+$/, "")}/plan?team=${encodeURIComponent(input.accountId)}`;
  // The dates as of the deadline the notice is about, so they read the same whenever it's sent.
  const access = teamAccess(input.row, new Date(0));
  const end = input.row.trialEndsAt, paidUntil = input.row.paidUntil;
  const deleting = [
    `${team} has been locked since ${day(access.lockedAt)}. On ${day(access.deleteAt)}, Tuesday will delete it for good: its boards, docs, files and settings. This can't be undone.`,
    "To keep it, choose a plan before then.",
  ];
  const parts: Record<NoticeKind, { subject: string; paragraphs: string[]; action: string }> = {
    trial_3_days: { subject: `Your Tuesday trial for ${team} ends in 3 days`, paragraphs: [`The trial for ${team} ends on ${day(end)}. To keep working after that, choose a plan.`], action: "Choose a plan" },
    trial_1_day: { subject: `Your Tuesday trial for ${team} ends tomorrow`, paragraphs: [`The trial for ${team} ends tomorrow, ${day(end)}. To keep working after that, choose a plan.`], action: "Choose a plan" },
    trial_ended: {
      subject: `Your Tuesday trial for ${team} has ended`,
      paragraphs: [`The trial for ${team} ended on ${day(end)}. It's locked until an admin chooses a plan.`, `Your data is safe until ${day(access.deleteAt)}.`],
      action: "Choose a plan",
    },
    plan_ended: {
      subject: `Your Tuesday plan for ${team} has ended`,
      paragraphs: [`The plan for ${team} ended on ${day(paidUntil)}. Renew by ${day(access.endsAt)} to keep working.`],
      action: "Renew the plan",
    },
    delete_14_days: { subject: `Tuesday will delete ${team} in 14 days`, paragraphs: deleting, action: "Choose a plan" },
    delete_1_day: { subject: `Tuesday will delete ${team} tomorrow`, paragraphs: deleting, action: "Choose a plan" },
  };
  const { subject, paragraphs, action } = parts[input.kind];
  const footer = `You're getting this because you're an owner or admin of ${team}.`;
  const text = [...paragraphs, `${action}: ${url}`, footer].join("\n\n");
  const html = [...paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`), `<p><a href="${escapeHtml(url)}">${escapeHtml(action)}</a></p>`, `<p>${escapeHtml(footer)}</p>`].join("\n");
  return { subject: subject.slice(0, 250), text, html };
}

const leads = (role: string) => role.split(",").map((r) => r.trim()).some((r) => r === "owner" || r === "admin");

/**
 * Sends one team's notice to its owners and admins, once. The record goes in first, so a crash mid-send can't send it
 * twice; it is removed when every send fails, so the next run tries again. Returns whether anything was sent.
 */
async function sendNotice(deps: { db: Db; mail: Mailer; appUrl: string }, accountId: string, row: PlanRow, notice: { kind: NoticeKind; ref: string }, now: Date): Promise<boolean> {
  const { db } = deps;
  const recorded = await db.insert(planEmails).values({ accountId, kind: notice.kind, ref: notice.ref, sentAt: now }).onConflictDoNothing()
    .returning({ kind: planEmails.kind });
  if (recorded.length === 0) return false;
  const forget = () => db.delete(planEmails).where(and(eq(planEmails.accountId, accountId), eq(planEmails.kind, notice.kind), eq(planEmails.ref, notice.ref)));
  try {
    const [team] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, accountId));
    const people = await db.select({ email: user.email, role: member.role }).from(member).innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, accountId));
    const to = [...new Set(people.filter((p) => leads(p.role)).map((p) => p.email))];
    const message = composePlanNotice({ kind: notice.kind, teamName: team?.name ?? "", accountId, row, appUrl: deps.appUrl });
    const results = await Promise.allSettled(to.map((address) => deps.mail.send({ to: address, ...message })));
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed) console.error(`[tuesday] plan notice ${notice.kind} for team ${accountId}: ${failed} of ${to.length} sends failed`);
    if (failed === to.length) {
      await forget();
      return false;
    }
    return true;
  } catch (err) {
    await forget();
    throw err;
  }
}

/**
 * Sends every due notice (plans cloud only: the hourly job decides). Without a mailer or the app's address nothing is
 * sent, and so no team is deleted (deletion needs the 14-day warning on record). One team's failure never stops the
 * others. `teams` limits the run to these teams (tests share one database). Returns how many teams were emailed.
 */
export async function sendNotices(
  deps: { db: Db; mail?: Mailer; appUrl?: string }, opts: { now: Date; deadlineAt?: number; teams?: string[] },
): Promise<number> {
  const { db, mail, appUrl } = deps;
  if (!mail || !appUrl) return 0;
  const { now } = opts;
  // The earliest notice is 3 days before a trial's end, and a paid team's first is at paid_until.
  const soon = new Date(now.getTime() + 3 * DAY_MS);
  const rows = await db.select({ accountId: teamPlans.accountId, status: teamPlans.status, plan: teamPlans.plan, trialEndsAt: teamPlans.trialEndsAt, paidUntil: teamPlans.paidUntil })
    .from(teamPlans)
    .where(and(
      ne(teamPlans.status, "free_forever"),
      or(lte(teamPlans.trialEndsAt, soon), lte(teamPlans.paidUntil, now)),
      opts.teams ? inArray(teamPlans.accountId, opts.teams) : undefined,
    ));
  let sent = 0;
  for (const { accountId, ...row } of rows) {
    if (opts.deadlineAt !== undefined && Date.now() >= opts.deadlineAt) break;
    const notice = dueNotice(row, now);
    if (!notice) continue;
    try {
      if (await sendNotice({ db, mail, appUrl }, accountId, row, notice, now)) sent += 1;
    } catch (err) {
      console.error(`[tuesday] plan notice for team ${accountId} failed`, err);
    }
  }
  return sent;
}
