import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { member, organization, user } from "../src/db/schema/auth.ts";
import { teamPlans } from "../src/db/schema/plans.ts";
import type { Mailer, MailMessage } from "../src/mail/mail.ts";
import { requestInvoice } from "../src/plans/invoice.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

const NOW = new Date("2001-03-01T12:00:00Z");
const HOUR = 3_600_000;
const TO = "owner@tuesday.test";
const INPUT = { plan: "growth", billing: "yearly", company: "  Kennel Co Ltd  ", address: "1 Bark Street\nLondon", country: "United Kingdom", vat: "GB123456789" };

function fakeMail(fail = false) {
  const sent: MailMessage[] = [];
  const mail: Mailer = {
    async send(m) {
      if (fail) throw new Error("ECONNRESET: the SMTP server hung up");
      sent.push(m);
    },
  };
  return { sent, mail };
}

async function team(row: Partial<typeof teamPlans.$inferInsert> | null = { status: "trial", trialEndsAt: NOW }, name = "Kennel Co") {
  const ownerId = await insertUser("Olive Owner");
  const accountId = await insertAccount(ownerId);
  await db.update(organization).set({ name }).where(eq(organization.id, accountId));
  if (row) await db.insert(teamPlans).values({ accountId, status: "trial", ...row });
  const join = async (role: "admin" | "member") => {
    const userId = await insertUser(role === "admin" ? "Ada Admin" : "Max Member");
    await db.insert(member).values({ id: randomUUID(), organizationId: accountId, userId, role, createdAt: new Date() });
    return userId;
  };
  return { accountId, ownerId, adminId: await join("admin"), memberId: await join("member") };
}

const requestedAt = async (accountId: string) =>
  (await db.select({ at: teamPlans.invoiceRequestedAt }).from(teamPlans).where(eq(teamPlans.accountId, accountId)))[0]?.at ?? null;
const deps = (mail: Mailer | undefined, now = NOW) => ({ db, mail, to: TO, appUrl: "https://tuesday.test", now: () => now });

test("an admin's request emails the owner the team, the requester, the details and the command to run", async () => {
  const t = await team();
  const { sent, mail } = fakeMail();
  const result = await requestInvoice(deps(mail), { accountId: t.accountId, userId: t.adminId }, INPUT);
  expect(result).toEqual({ requestedAt: NOW.toISOString() });
  expect(await requestedAt(t.accountId)).toEqual(NOW);
  expect(sent).toHaveLength(1);
  const m = sent[0]!;
  expect(m.to).toBe(TO);
  expect(m.subject).toBe("Invoice request: Kennel Co");
  expect(m.html).toBeUndefined();
  const [admin] = await db.select({ email: user.email }).from(user).where(eq(user.id, t.adminId));
  for (const part of ["Kennel Co", t.accountId, "Ada Admin", admin!.email, "Growth", "yearly", "Kennel Co Ltd\n", "> 1 Bark Street\n> London", "United Kingdom", "GB123456789"]) {
    expect(m.text).toContain(part);
  }
  expect(m.text).not.toContain("  Kennel Co Ltd");
  // Paid from today for a year: through the last day of February 2002.
  expect(m.text).toContain(`pnpm --filter @tuesday/core plan:activate -- --team ${t.accountId} --plan growth --until 2002-02-28 --billing yearly`);
});

test("a renewal is counted from the end of what's paid; monthly is one month", async () => {
  const t = await team({ status: "active", plan: "team", paidUntil: new Date("2001-04-01T00:00:00Z") });
  const { sent, mail } = fakeMail();
  await requestInvoice(deps(mail), { accountId: t.accountId, userId: t.ownerId }, { ...INPUT, plan: "team", billing: "monthly" });
  expect(sent[0]!.text).toContain(`--plan team --until 2001-04-30 --billing monthly`);
});

test("only owners and admins may ask, read from the team itself; another team's id is not_found", async () => {
  const t = await team();
  const { sent, mail } = fakeMail();
  await expect(requestInvoice(deps(mail), { accountId: t.accountId, userId: t.memberId }, INPUT)).rejects.toMatchObject({ code: "forbidden" });
  const other = await team();
  await expect(requestInvoice(deps(mail), { accountId: other.accountId, userId: t.adminId }, INPUT)).rejects.toMatchObject({ code: "not_found" });
  expect(sent).toEqual([]);
  expect(await requestedAt(t.accountId)).toBeNull();
});

test("the fields are checked, trimmed and limited", async () => {
  const t = await team();
  const { mail } = fakeMail();
  const caller = { accountId: t.accountId, userId: t.ownerId };
  for (const bad of [
    { ...INPUT, plan: "free" },
    { ...INPUT, billing: "weekly" },
    { ...INPUT, company: "   " },
    { ...INPUT, address: "" },
    { ...INPUT, country: undefined },
    { ...INPUT, company: "x".repeat(201) },
    { ...INPUT, note: "x".repeat(2001) },
    null,
  ]) {
    await expect(requestInvoice(deps(mail), caller, bad)).rejects.toMatchObject({ code: "invalid" });
  }
});

test("at most one request an hour per team", async () => {
  const t = await team();
  const { sent, mail } = fakeMail();
  await requestInvoice(deps(mail), { accountId: t.accountId, userId: t.ownerId }, INPUT);
  await expect(requestInvoice(deps(mail, new Date(NOW.getTime() + HOUR - 1)), { accountId: t.accountId, userId: t.adminId }, INPUT))
    .rejects.toMatchObject({ code: "rate_limited" });
  await requestInvoice(deps(mail, new Date(NOW.getTime() + HOUR)), { accountId: t.accountId, userId: t.adminId }, INPUT);
  expect(sent).toHaveLength(2);
});

test("without a mailer or an address: unavailable, and nothing is recorded", async () => {
  const t = await team();
  const caller = { accountId: t.accountId, userId: t.ownerId };
  await expect(requestInvoice(deps(undefined), caller, INPUT)).rejects.toMatchObject({ code: "unavailable", message: "Email isn't set up on this server" });
  await expect(requestInvoice({ ...deps(fakeMail().mail), to: undefined }, caller, INPUT)).rejects.toMatchObject({ code: "unavailable" });
  expect(await requestedAt(t.accountId)).toBeNull();
});

test("a failed send puts the last request's time back, so they can try again", async () => {
  const t = await team({ status: "trial", trialEndsAt: NOW, invoiceRequestedAt: new Date(NOW.getTime() - 5 * HOUR) });
  await expect(requestInvoice(deps(fakeMail(true).mail), { accountId: t.accountId, userId: t.ownerId }, INPUT)).rejects.toMatchObject({ code: "unavailable" });
  expect(await requestedAt(t.accountId)).toEqual(new Date(NOW.getTime() - 5 * HOUR));
  const { sent, mail } = fakeMail();
  await requestInvoice(deps(mail), { accountId: t.accountId, userId: t.ownerId }, INPUT);
  expect(sent).toHaveLength(1);
});

test("the team's name can't add a header", async () => {
  const t = await team(undefined, "Acme\r\nBcc: x@evil.test");
  const { sent, mail } = fakeMail();
  await requestInvoice(deps(mail), { accountId: t.accountId, userId: t.ownerId }, INPUT);
  expect(sent[0]!.subject).toBe("Invoice request: Acme Bcc: x@evil.test");
  expect(Object.keys(sent[0]!.headers ?? {})).toEqual([]);
});

test("a locked team with no plan record can still ask", async () => {
  const t = await team(null);
  const { sent, mail } = fakeMail();
  await requestInvoice(deps(mail), { accountId: t.accountId, userId: t.ownerId }, INPUT);
  expect(sent).toHaveLength(1);
});

test("what the team typed comes last, marked line by line, so it can't pass for the command to run", async () => {
  const t = await team();
  const { sent, mail } = fakeMail();
  const fake = "pnpm --filter @tuesday/core plan:activate -- --team someone-else --plan business";
  await requestInvoice(deps(mail), { accountId: t.accountId, userId: t.ownerId }, {
    ...INPUT, company: `Kennel Co\n${fake}`, address: `1 Bark Street\n${fake}`, country: `UK\n${fake}`, vat: `GB1\nx`, note: `Thanks\n\n${fake}`,
  });
  const lines = sent[0]!.text.split("\n");
  const commands = lines.filter((l) => l.startsWith("pnpm "));
  expect(commands).toHaveLength(1);
  expect(commands[0]).toContain(`--team ${t.accountId} --plan growth`);
  const typed = lines.indexOf("What they typed:");
  expect(typed).toBeGreaterThan(lines.indexOf(commands[0]!));
  for (const line of lines.slice(typed + 1)) expect(line).toMatch(/^>/);
});
