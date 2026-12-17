import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { member, organization, user } from "../src/db/schema/auth.ts";
import { planEmails, teamPlans } from "../src/db/schema/plans.ts";
import type { Mailer, MailMessage } from "../src/mail/mail.ts";
import type { PlanRow } from "../src/plans/access.ts";
import { composePlanNotice, dueNotice, sendNotices } from "../src/plans/notices.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const plus = (date: Date, ms: number) => new Date(date.getTime() + ms);
// A past era, so the scans here never meet another test file's teams.
const END = new Date("2001-03-15T09:00:00Z");
const trial = (trialEndsAt = END): PlanRow => ({ status: "trial", plan: null, trialEndsAt, paidUntil: null });
const paid = (paidUntil = END): PlanRow => ({ status: "active", plan: "team", trialEndsAt: null, paidUntil });

// ---- dueNotice (pure) ----

test("a trial gets its notices 3 days and 1 day before the end and on the day, with the end's date as ref", () => {
  expect(dueNotice(trial(), plus(END, -3 * DAY - HOUR))).toBeNull();
  expect(dueNotice(trial(), plus(END, -3 * DAY))).toEqual({ kind: "trial_3_days", ref: "2001-03-15" });
  expect(dueNotice(trial(), plus(END, -2 * DAY))).toEqual({ kind: "trial_3_days", ref: "2001-03-15" });
  expect(dueNotice(trial(), plus(END, -DAY))).toEqual({ kind: "trial_1_day", ref: "2001-03-15" });
  expect(dueNotice(trial(), plus(END, -HOUR))).toEqual({ kind: "trial_1_day", ref: "2001-03-15" });
  expect(dueNotice(trial(), END)).toEqual({ kind: "trial_ended", ref: "2001-03-15" });
});

test("only the latest due notice is returned, so a server that was down sends one", () => {
  // Down from 4 days before the end until the end: trial_3_days and trial_1_day are skipped.
  expect(dueNotice(trial(), plus(END, HOUR))).toEqual({ kind: "trial_ended", ref: "2001-03-15" });
});

test("a notice more than 2 days late is not sent", () => {
  expect(dueNotice(trial(), plus(END, 2 * DAY))).toEqual({ kind: "trial_ended", ref: "2001-03-15" });
  expect(dueNotice(trial(), plus(END, 2 * DAY + 1))).toBeNull();
  expect(dueNotice(paid(), plus(END, 2 * DAY + 1))).toBeNull();
});

test("an extended trial has a new ref, so it is told again", () => {
  const later = plus(END, 7 * DAY);
  expect(dueNotice(trial(later), plus(later, -DAY))).toEqual({ kind: "trial_1_day", ref: "2001-03-22" });
});

test("a paid team is told when its plan ends", () => {
  expect(dueNotice(paid(), plus(END, -HOUR))).toBeNull();
  expect(dueNotice(paid(), END)).toEqual({ kind: "plan_ended", ref: "2001-03-15" });
});

test("deletion warnings come 14 days and 1 day before deletion, and are sent however late", () => {
  // A trial's data is deleted 90 days after it ends.
  const deleteAt = plus(END, 90 * DAY);
  expect(dueNotice(trial(), plus(deleteAt, -14 * DAY - HOUR))).toBeNull();
  expect(dueNotice(trial(), plus(deleteAt, -14 * DAY))).toEqual({ kind: "delete_14_days", ref: "2001-06-13" });
  expect(dueNotice(trial(), plus(deleteAt, -5 * DAY))).toEqual({ kind: "delete_14_days", ref: "2001-06-13" });
  expect(dueNotice(trial(), plus(deleteAt, -DAY))).toEqual({ kind: "delete_1_day", ref: "2001-06-13" });
  expect(dueNotice(trial(), plus(deleteAt, 30 * DAY))).toEqual({ kind: "delete_1_day", ref: "2001-06-13" });
  // A paid team: grace 14 days, read-only 90, then locked for 90.
  const paidDelete = plus(END, (14 + 90 + 90) * DAY);
  expect(dueNotice(paid(), plus(paidDelete, -14 * DAY))).toEqual({ kind: "delete_14_days", ref: isoDay(paidDelete) });
});

test("free_forever teams and teams with no dates get nothing", () => {
  const forever: PlanRow = { status: "free_forever", plan: null, trialEndsAt: null, paidUntil: null };
  for (const now of [END, plus(END, 200 * DAY), plus(END, 2000 * DAY)]) expect(dueNotice(forever, now)).toBeNull();
  expect(dueNotice({ status: "trial", plan: null, trialEndsAt: null, paidUntil: null }, END)).toBeNull();
});

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

// ---- The emails ----

test("each email names the team and its date, links to the team's plan screen and has no price", () => {
  const appUrl = "https://tuesday.test/";
  const team = "Kennel Co";
  const accountId = "team-1";
  const link = "https://tuesday.test/plan?team=team-1";
  const trialEnded = composePlanNotice({ kind: "trial_ended", teamName: team, accountId, row: trial(), appUrl });
  expect(trialEnded.subject).toBe("Your Tuesday trial for Kennel Co has ended");
  expect(trialEnded.text).toContain("15 March 2001");
  expect(trialEnded.text).toContain("Your data is safe until 13 June 2001.");
  expect(trialEnded.text).toContain(link);
  const all = (["trial_3_days", "trial_1_day", "trial_ended", "plan_ended", "delete_14_days", "delete_1_day"] as const).map((kind) =>
    composePlanNotice({ kind, teamName: team, accountId, row: kind === "plan_ended" ? paid() : trial(), appUrl }));
  for (const m of all) {
    expect(m.text).toContain("Kennel Co");
    expect(m.text).toContain(link);
    expect(m.html).toContain(`href="${link}"`);
    expect(`${m.subject}\n${m.text}`).not.toMatch(/[$€£!—]/);
  }
  expect(all[0]!.subject).toBe("Your Tuesday trial for Kennel Co ends in 3 days");
  expect(all[1]!.subject).toBe("Your Tuesday trial for Kennel Co ends tomorrow");
  expect(all[3]!.text).toContain("The plan for Kennel Co ended on 15 March 2001. Renew by 29 March 2001 to keep working.");
  expect(all[4]!.subject).toBe("Tuesday will delete Kennel Co in 14 days");
  expect(all[4]!.text).toContain("13 June 2001");
  expect(all[4]!.text).toContain("This can't be undone.");
  expect(all[5]!.subject).toBe("Tuesday will delete Kennel Co tomorrow");
});

test("the team's name is escaped in HTML and kept to one line in the subject", () => {
  const m = composePlanNotice({ kind: "trial_ended", teamName: "<b>Acme</b>\r\nBcc: x@evil.test", accountId: "a b&c", row: trial(), appUrl: "https://tuesday.test" });
  expect(m.subject).not.toMatch(/[\r\n]/);
  expect(m.subject).toBe("Your Tuesday trial for <b>Acme</b> Bcc: x@evil.test has ended");
  expect(m.html).not.toContain("<b>Acme</b>");
  expect(m.html).toContain("&lt;b&gt;Acme&lt;/b&gt;");
  // The team's id is encoded in the link, and the link escaped in HTML.
  expect(m.text).toContain("https://tuesday.test/plan?team=a%20b%26c");
  expect(m.html).toContain('href="https://tuesday.test/plan?team=a%20b%26c"');
});

// ---- Sending ----

function fakeMail(failFor: (to: string) => boolean = () => false) {
  const sent: MailMessage[] = [];
  const mail: Mailer = {
    async send(m) {
      if (failFor(m.to)) throw new Error("ECONNRESET: the SMTP server hung up");
      sent.push(m);
    },
  };
  return { sent, mail };
}

const emailOf = async (userId: string) => (await db.select({ email: user.email }).from(user).where(eq(user.id, userId)))[0]!.email;

/** A team with an owner, an admin and a member, on this plan row. */
async function team(row: PlanRow, name = "Kennel Co") {
  const ownerId = await insertUser("Owner");
  const accountId = await insertAccount(ownerId);
  await db.update(organization).set({ name }).where(eq(organization.id, accountId));
  const adminId = await insertUser("Admin");
  const memberId = await insertUser("Member");
  for (const [userId, role] of [[adminId, "admin"], [memberId, "member"]] as const) {
    await db.insert(member).values({ id: randomUUID(), organizationId: accountId, userId, role, createdAt: new Date() });
  }
  await db.insert(teamPlans).values({ accountId, ...row });
  return { accountId, owner: await emailOf(ownerId), admin: await emailOf(adminId), member: await emailOf(memberId) };
}

const records = (accountId: string) => db.select().from(planEmails).where(eq(planEmails.accountId, accountId));
const APP = "https://tuesday.test";

test("a due notice goes to every owner and admin once, and is recorded", async () => {
  const t = await team(trial());
  const { sent, mail } = fakeMail();
  const now = plus(END, -DAY);
  expect(await sendNotices({ db, mail, appUrl: APP }, { now, teams: [t.accountId] })).toBe(1);
  expect(sent.map((m) => m.to).sort()).toEqual([t.owner, t.admin].sort());
  expect(sent[0]!.subject).toBe("Your Tuesday trial for Kennel Co ends tomorrow");
  expect(sent[0]!.text).toContain(`${APP}/plan?team=${encodeURIComponent(t.accountId)}`);
  expect(await records(t.accountId)).toMatchObject([{ kind: "trial_1_day", ref: "2001-03-15" }]);
  // The next hour: already sent.
  expect(await sendNotices({ db, mail, appUrl: APP }, { now: plus(now, HOUR), teams: [t.accountId] })).toBe(0);
  expect(sent).toHaveLength(2);
});

test("when every send fails the record is removed, so the next run tries again", async () => {
  const t = await team(trial());
  const down = fakeMail(() => true);
  expect(await sendNotices({ db, mail: down.mail, appUrl: APP }, { now: END, teams: [t.accountId] })).toBe(0);
  expect(await records(t.accountId)).toEqual([]);
  const up = fakeMail();
  expect(await sendNotices({ db, mail: up.mail, appUrl: APP }, { now: plus(END, HOUR), teams: [t.accountId] })).toBe(1);
  expect(up.sent).toHaveLength(2);
  expect(await records(t.accountId)).toMatchObject([{ kind: "trial_ended" }]);
});

test("when one send goes through, the record stays", async () => {
  const t = await team(trial());
  const half = fakeMail((to) => to === t.admin);
  expect(await sendNotices({ db, mail: half.mail, appUrl: APP }, { now: END, teams: [t.accountId] })).toBe(1);
  expect(half.sent.map((m) => m.to)).toEqual([t.owner]);
  expect(await records(t.accountId)).toHaveLength(1);
});

test("one team's failure never stops the others", async () => {
  const a = await team(trial());
  const b = await team(trial());
  const failA = fakeMail((to) => to === a.owner || to === a.admin);
  expect(await sendNotices({ db, mail: failA.mail, appUrl: APP }, { now: END, teams: [a.accountId, b.accountId] })).toBe(1);
  expect(failA.sent.map((m) => m.to).sort()).toEqual([b.owner, b.admin].sort());
});

test("without a mailer or an address nothing is recorded", async () => {
  const t = await team(trial());
  expect(await sendNotices({ db, appUrl: APP }, { now: END, teams: [t.accountId] })).toBe(0);
  expect(await sendNotices({ db, mail: fakeMail().mail }, { now: END, teams: [t.accountId] })).toBe(0);
  expect(await records(t.accountId)).toEqual([]);
});

test("an extended trial is told again; a free_forever team never is", async () => {
  const t = await team(trial());
  const { sent, mail } = fakeMail();
  await sendNotices({ db, mail, appUrl: APP }, { now: plus(END, -DAY), teams: [t.accountId] });
  const later = plus(END, 7 * DAY);
  await db.update(teamPlans).set({ trialEndsAt: later }).where(eq(teamPlans.accountId, t.accountId));
  await sendNotices({ db, mail, appUrl: APP }, { now: plus(later, -DAY), teams: [t.accountId] });
  expect(sent).toHaveLength(4);
  const rows = await records(t.accountId);
  expect(rows.map((r) => r.ref).sort()).toEqual(["2001-03-15", "2001-03-22"]);

  const f = await team({ status: "free_forever", plan: null, trialEndsAt: null, paidUntil: null });
  const free = fakeMail();
  expect(await sendNotices({ db, mail: free.mail, appUrl: APP }, { now: plus(END, 400 * DAY), teams: [f.accountId] })).toBe(0);
  expect(free.sent).toEqual([]);
});

test("a team with no plan record is never emailed", async () => {
  const ownerId = await insertUser("Owner");
  const accountId = await insertAccount(ownerId);
  const { sent, mail } = fakeMail();
  expect(await sendNotices({ db, mail, appUrl: APP }, { now: plus(END, 400 * DAY), teams: [accountId] })).toBe(0);
  expect(sent).toEqual([]);
  expect(await db.select().from(planEmails).where(and(eq(planEmails.accountId, accountId)))).toEqual([]);
});
