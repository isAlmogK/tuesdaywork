import { randomUUID } from "node:crypto";
import { and, eq, like } from "drizzle-orm";
import { expect, test } from "vitest";
import { createAuth, PLAN_LIMIT } from "../src/auth/auth.ts";
import { generateToken, verifyApiToken } from "../src/auth/tokens.ts";
import { TRIAL_EMAIL_LIMIT_REACHED, TRIAL_EMAILS_PER_DAY } from "../src/automation-text.ts";
import { sendRuleEmail } from "../src/automations/email.ts";
import { invitation, member, rateLimit } from "../src/db/schema/auth.ts";
import { emailSends } from "../src/db/schema/automations.ts";
import { teamPlans } from "../src/db/schema/plans.ts";
import { apiTokens } from "../src/db/schema/tokens.ts";
import type { Mailer, MailMessage } from "../src/mail/mail.ts";
import { TRIAL_INVITES_PER_DAY } from "../src/plans/plans.ts";
import { addMember, createTestAccount, db, insertAccount } from "./helpers.ts";

const HOUR = 3_600_000;
const inDays = (n: number) => new Date(Date.now() + n * 24 * HOUR);
const onTrial = (accountId: string, createdBy: string) =>
  db.insert(teamPlans).values({ accountId, status: "trial", trialEndsAt: inDays(10), createdBy });

function outbox() {
  const sent: MailMessage[] = [];
  const mail: Mailer = { async send(message) { sent.push(message); } };
  return { sent, mail };
}
const step = (accountId: string, to: string) => ({
  accountId, jobId: randomUUID(), automationId: randomUUID(), boardId: randomUUID(), item: null,
  shape: { name: "Leads", columns: [], groups: [], members: [] },
  action: { type: "send_email" as const, to, subject: "Hi", body: "Hello" }, appUrl: "https://t.example", now: new Date(),
});
const sentBefore = (accountId: string, n: number, hoursAgo = 2) => db.insert(emailSends).values(Array.from({ length: n }, (_, i) => ({
  accountId, automationId: randomUUID(), jobId: randomUUID(), address: `p${i}@outside.test`, sentAt: new Date(Date.now() - hoursAgo * HOUR),
})));

test("a trial's rules email a limited number of outside addresses a day, and say who sent them", async () => {
  const a = await createTestAccount();
  await onTrial(a.accountId, a.userId);
  await sentBefore(a.accountId, TRIAL_EMAILS_PER_DAY - 1);
  const { sent, mail } = outbox();
  await sendRuleEmail(db, mail, step(a.accountId, "new@outside.test"));
  expect(sent[0]!.text).toMatch(/^Hello\n\nSent by .+ with Tuesday\.$/);
  expect(sent[0]!.html).toContain("with Tuesday.");
  await expect(sendRuleEmail(db, mail, step(a.accountId, "one.more@outside.test"))).rejects.toThrow(TRIAL_EMAIL_LIMIT_REACHED);
  // Teammates can still be emailed.
  expect((await sendRuleEmail(db, mail, step(a.accountId, a.userId))).userIds).toEqual([a.userId]);
  expect(sent).toHaveLength(2);
  expect(sent[1]!.text).not.toContain("Sent by");
});

test("a person's trial teams share one day's limit; another person's don't count", async () => {
  const a = await createTestAccount();
  const second = await insertAccount(a.userId);
  await onTrial(a.accountId, a.userId);
  await onTrial(second, a.userId);
  await sentBefore(a.accountId, TRIAL_EMAILS_PER_DAY);
  const { mail } = outbox();
  await expect(sendRuleEmail(db, mail, step(second, "x@outside.test"))).rejects.toThrow(TRIAL_EMAIL_LIMIT_REACHED);
  const other = await createTestAccount();
  await onTrial(other.accountId, other.userId);
  expect((await sendRuleEmail(db, mail, step(other.accountId, "x@outside.test"))).addresses).toEqual(["x@outside.test"]);
});

test("a paid team, and a server without plans, keep only the hourly limit and add no line", async () => {
  const paid = await createTestAccount();
  await db.insert(teamPlans).values({ accountId: paid.accountId, status: "active", plan: "team", paidUntil: inDays(30), createdBy: paid.userId });
  const selfHosted = await createTestAccount();
  for (const a of [paid, selfHosted]) {
    await sentBefore(a.accountId, TRIAL_EMAILS_PER_DAY);
    const { sent, mail } = outbox();
    await sendRuleEmail(db, mail, step(a.accountId, "x@outside.test"));
    expect(sent[0]!.text).toBe("Hello");
  }
});

test("a trial sends a limited number of invitations a day, cancelled ones included", async () => {
  let link = "";
  const auth = createAuth(db, {
    baseURL: "http://localhost:3000", disableRateLimit: true, plans: "cloud", sendMagicLink: async (_email, url) => { link = url; },
  });
  await auth.api.signInMagicLink({ body: { email: `${randomUUID()}@test.local` }, headers: new Headers() });
  const res = await auth.api.magicLinkVerify({ query: { token: new URL(link).searchParams.get("token") ?? "" }, headers: new Headers(), asResponse: true });
  const headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
  const org = (await auth.api.createOrganization({ body: { name: "Invites", slug: randomUUID() }, headers }))!;
  const inviterId = (await auth.api.getSession({ headers }))!.user.id;
  await db.insert(invitation).values(Array.from({ length: TRIAL_INVITES_PER_DAY - 1 }, (_, i) => ({
    id: randomUUID(), organizationId: org.id, email: `${randomUUID()}@test.local`, role: "member", status: i % 2 ? "canceled" : "pending",
    expiresAt: inDays(2), createdAt: new Date(Date.now() - 2 * HOUR), inviterId,
  })));
  const invite = () => auth.api.createInvitation({ body: { email: `${randomUUID()}@test.local`, role: "member", organizationId: org.id }, headers });
  await invite();
  await expect(invite()).rejects.toMatchObject({ body: { code: PLAN_LIMIT } });
  await db.update(teamPlans).set({ status: "active", plan: "business", paidUntil: inDays(30) }).where(eq(teamPlans.accountId, org.id));
  expect(await invite()).toMatchObject({ status: "pending" });
});

test("sign-in limits are counted in the database, so every server shares them", async () => {
  const auth = () => createAuth(db, { baseURL: "http://localhost:3000", sendMagicLink: async () => {} });
  // Better Auth only limits in production by default: turn it on for these two.
  const servers = [auth(), auth()];
  for (const s of servers) (await s.$context).rateLimit.enabled = true;
  const ip = `198.51.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
  const ask = (n: number) => servers[n % 2]!.handler(new Request("http://localhost:3000/api/auth/sign-in/magic-link", {
    method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": ip },
    body: JSON.stringify({ email: `${randomUUID()}@test.local` }),
  }));
  const statuses: number[] = [];
  for (let n = 0; n < 6; n++) statuses.push((await ask(n)).status);
  expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  expect(await db.select().from(rateLimit).where(like(rateLimit.key, `${ip}%`))).toHaveLength(1);
});

test("a token made before someone was removed stays dead when they are added again", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const { token, prefix, tokenHash } = generateToken();
  await db.insert(apiTokens).values({ accountId: a.accountId, userId: mate.userId, name: "Script", prefix, tokenHash });
  expect(await verifyApiToken(db, token)).toMatchObject({ userId: mate.userId });
  const theirs = and(eq(member.organizationId, a.accountId), eq(member.userId, mate.userId));
  await db.delete(member).where(theirs);
  expect(await verifyApiToken(db, token)).toBeNull();
  await db.insert(member).values({ id: randomUUID(), organizationId: a.accountId, userId: mate.userId, role: "member", createdAt: new Date(Date.now() + 1000) });
  expect(await verifyApiToken(db, token)).toBeNull();
});

test("a link has to be a web address", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "W" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "B" });
  const col = await a.call("columns.create", { boardId: board.id, type: "link", title: "Site" });
  const make = (url: string) => a.call("items.create", { boardId: board.id, name: "I", values: { [col.id]: { url } } });
  for (const url of ["javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd"]) await expect(make(url)).rejects.toMatchObject({ code: "invalid" });
  expect((await make("http://example.com/a")).values[col.id]).toEqual({ url: "http://example.com/a" });
});
