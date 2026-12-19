import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, test, vi } from "vitest";
import { createAuth } from "../src/auth/auth.ts";
import { grantAccess, revokeAccess, type SignupGate } from "../src/access/access.ts";
import { invitation, member, user } from "../src/db/schema/auth.ts";
import { teamPlans } from "../src/db/schema/plans.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

test("createAuth builds an instance with the organization plugin", () => {
  const auth = createAuth(db, { sendMagicLink: async () => {}, baseURL: "http://localhost:3000" });
  expect(typeof auth.handler).toBe("function");
  expect(typeof auth.api.createOrganization).toBe("function");
});

test("an account (organization) has its owner as a member", async () => {
  const userId = await insertUser();
  const accountId = await insertAccount(userId);
  const rows = await db.select().from(member).where(eq(member.organizationId, accountId));
  expect(rows).toHaveLength(1);
  expect(rows[0]?.role).toBe("owner");
});

test("inviting someone calls sendInvitation with the invitation id and team name", async () => {
  let link = "";
  const sent: { email: string; invitationId: string; teamName: string }[] = [];
  const auth = createAuth(db, {
    baseURL: "http://localhost:3000",
    sendMagicLink: async (_email, url) => {
      link = url;
    },
    sendInvitation: async ({ email, invitationId, teamName }) => {
      sent.push({ email, invitationId, teamName });
    },
  });
  await auth.api.signInMagicLink({ body: { email: `${randomUUID()}@test.local` }, headers: new Headers() });
  const token = new URL(link).searchParams.get("token") ?? "";
  const res = await auth.api.magicLinkVerify({ query: { token }, headers: new Headers(), asResponse: true });
  const headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
  const org = await auth.api.createOrganization({ body: { name: "Invite Co", slug: randomUUID() }, headers });
  const invitation = await auth.api.createInvitation({ body: { email: "new.person@test.local", role: "member", organizationId: org!.id }, headers });
  expect(sent).toEqual([{ email: "new.person@test.local", invitationId: invitation.id, teamName: "Invite Co" }]);
});

test("disableRateLimit turns Better Auth's rate limiter off; unset keeps the library default and counts in the database", async () => {
  const off = createAuth(db, { sendMagicLink: async () => {}, baseURL: "http://localhost:3000", disableRateLimit: true });
  expect(off.options.rateLimit?.enabled).toBe(false);
  expect((await off.$context).rateLimit.enabled).toBe(false);
  const standard = createAuth(db, { sendMagicLink: async () => {}, baseURL: "http://localhost:3000" });
  expect(standard.options.rateLimit).toMatchObject({ storage: "database" });
  expect(standard.options.rateLimit).not.toHaveProperty("enabled");
});

function gatedAuth(signup: SignupGate) {
  const sent: { email: string; url: string }[] = [];
  const auth = createAuth(db, {
    baseURL: "http://localhost:3000",
    disableRateLimit: true,
    signup,
    sendMagicLink: async (email, url) => { sent.push({ email, url }); },
  });
  return { auth, sent };
}

const invite: SignupGate = { mode: "invite", ownerEmails: ["owner@tuesday.test"] };
const userCount = async (email: string) =>
  (await db.select({ id: user.id }).from(user).where(sql`lower(${user.email}) = ${email.toLowerCase()}`)).length;

async function signInFully(auth: ReturnType<typeof gatedAuth>["auth"], sent: { url: string }[], email: string) {
  await auth.api.signInMagicLink({ body: { email, errorCallbackURL: "/sign-in" }, headers: new Headers() });
  const token = new URL(sent.at(-1)!.url).searchParams.get("token") ?? "";
  return auth.api.magicLinkVerify({ query: { token, errorCallbackURL: "/sign-in" }, headers: new Headers(), asResponse: true });
}

test("invite mode: a stranger's magic link is refused with SIGNUP_INVITE_ONLY and nothing is sent", async () => {
  const { auth, sent } = gatedAuth(invite);
  const email = `${randomUUID()}@test.local`;
  const err = await auth.api.signInMagicLink({ body: { email }, headers: new Headers() }).then(() => null, (e: unknown) => e);
  expect(err).toMatchObject({ body: { code: "SIGNUP_INVITE_ONLY", message: "Sign-up is by invitation here. Ask the person who runs this Tuesday to add your email." } });
  expect(sent).toHaveLength(0);
  expect(await userCount(email)).toBe(0);
});

test("invite mode: the owner and a listed email each get an account", async () => {
  const ownerEmail = `owner-${randomUUID()}@test.local`;
  const { auth, sent } = gatedAuth({ mode: "invite", ownerEmails: [ownerEmail] });
  await signInFully(auth, sent, ownerEmail);
  expect(await userCount(ownerEmail)).toBe(1);
  const listed = `${randomUUID()}@test.local`;
  await grantAccess(db, listed, "friend");
  await signInFully(auth, sent, listed);
  expect(await userCount(listed)).toBe(1);
});

test("invite mode: an invited email gets an account", async () => {
  const { auth, sent } = gatedAuth(invite);
  const inviterId = await insertUser();
  const organizationId = await insertAccount(inviterId);
  const email = `${randomUUID()}@test.local`;
  await db.insert(invitation).values({
    id: randomUUID(), organizationId, email, role: "member", inviterId, status: "pending",
    expiresAt: new Date(Date.now() + 86_400_000), createdAt: new Date(),
  });
  await signInFully(auth, sent, email);
  expect(await userCount(email)).toBe(1);
});

test("invite mode: the create hook refuses when access ends between sending and clicking", async () => {
  const { auth, sent } = gatedAuth(invite);
  const email = `${randomUUID()}@test.local`;
  await grantAccess(db, email);
  await auth.api.signInMagicLink({ body: { email, errorCallbackURL: "/sign-in" }, headers: new Headers() });
  await revokeAccess(db, email);
  const token = new URL(sent.at(-1)!.url).searchParams.get("token") ?? "";
  const res = await auth.api.magicLinkVerify({ query: { token, errorCallbackURL: "/sign-in" }, headers: new Headers(), asResponse: true });
  expect(res.headers.get("location")).toContain("error=SIGNUP_INVITE_ONLY");
  expect(await userCount(email)).toBe(0);
});

test("invite mode: an existing user still gets a link, even off the list", async () => {
  const { auth, sent } = gatedAuth(invite);
  const id = await insertUser();
  await auth.api.signInMagicLink({ body: { email: `${id}@test.local` }, headers: new Headers() });
  expect(sent).toHaveLength(1);
});

test("open mode (the default) lets a stranger create an account", async () => {
  const { auth, sent } = gatedAuth({ mode: "open", ownerEmails: [] });
  const email = `${randomUUID()}@test.local`;
  await signInFully(auth, sent, email);
  expect(await userCount(email)).toBe(1);
});

test("plans cloud: creating a team starts its 14-day trial; off writes no plan row", async () => {
  for (const plans of ["cloud", "off"] as const) {
    let link = "";
    const auth = createAuth(db, { baseURL: "http://localhost:3000", disableRateLimit: true, plans, sendMagicLink: async (_email, url) => { link = url; } });
    await auth.api.signInMagicLink({ body: { email: `${randomUUID()}@test.local` }, headers: new Headers() });
    const token = new URL(link).searchParams.get("token") ?? "";
    const res = await auth.api.magicLinkVerify({ query: { token }, headers: new Headers(), asResponse: true });
    const headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
    const before = Date.now();
    const org = await auth.api.createOrganization({ body: { name: "Trial Co", slug: randomUUID() }, headers });
    const rows = await db.select().from(teamPlans).where(eq(teamPlans.accountId, org!.id));
    if (plans === "off") {
      expect(rows).toEqual([]);
      continue;
    }
    expect(rows).toHaveLength(1);
    const [owner] = await db.select({ userId: member.userId }).from(member).where(eq(member.organizationId, org!.id));
    expect(rows[0]).toMatchObject({ status: "trial", plan: null, createdBy: owner!.userId });
    const ends = rows[0]!.trialEndsAt!.getTime();
    expect(ends).toBeGreaterThanOrEqual(before + 14 * 86_400_000);
    expect(ends).toBeLessThanOrEqual(Date.now() + 14 * 86_400_000);
  }
});

test("plans cloud: a team whose trial or plan ended can't invite or be joined; leaving and switching still work", async () => {
  const sent: { email: string; url: string }[] = [];
  const auth = createAuth(db, {
    baseURL: "http://localhost:3000", disableRateLimit: true, plans: "cloud", sendMagicLink: async (email, url) => { sent.push({ email, url }); },
  });
  const signIn = async (email: string) => {
    await auth.api.signInMagicLink({ body: { email }, headers: new Headers() });
    const token = new URL(sent.at(-1)!.url).searchParams.get("token") ?? "";
    const res = await auth.api.magicLinkVerify({ query: { token }, headers: new Headers(), asResponse: true });
    return new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
  };
  const owner = await signIn(`${randomUUID()}@test.local`);
  const org = await auth.api.createOrganization({ body: { name: "Lapsed Co", slug: randomUUID() }, headers: owner });
  const guestEmail = `${randomUUID()}@test.local`;
  // Invited while the trial runs; the trial ends before the invitation is accepted.
  const pending = await auth.api.createInvitation({ body: { email: guestEmail, role: "member", organizationId: org!.id }, headers: owner });
  await db.update(teamPlans).set({ trialEndsAt: new Date(Date.now() - 86_400_000) }).where(eq(teamPlans.accountId, org!.id));
  const message = "This team's trial has ended. An admin can choose a plan at http://localhost:3000/plan.";
  await expect(auth.api.createInvitation({ body: { email: `${randomUUID()}@test.local`, role: "member", organizationId: org!.id }, headers: owner }))
    .rejects.toMatchObject({ statusCode: 402, body: { message, code: "PLAN_REQUIRED" } });
  const guest = await signIn(guestEmail);
  await expect(auth.api.acceptInvitation({ body: { invitationId: pending.id }, headers: guest }))
    .rejects.toMatchObject({ statusCode: 402, body: { message } });
  expect(await db.select().from(member).where(and(eq(member.organizationId, org!.id), eq(member.userId, (await auth.api.getSession({ headers: guest }))!.user.id)))).toEqual([]);

  // A second, working team of the owner's: switching between them and leaving the lapsed one still work.
  const other = await auth.api.createOrganization({ body: { name: "Working Co", slug: randomUUID() }, headers: owner });
  await db.update(teamPlans).set({ status: "free_forever" }).where(eq(teamPlans.accountId, other!.id));
  await auth.api.setActiveOrganization({ body: { organizationId: org!.id }, headers: owner });
  await auth.api.setActiveOrganization({ body: { organizationId: other!.id }, headers: owner });
  const admin = await signIn(`${randomUUID()}@test.local`);
  const adminId = (await auth.api.getSession({ headers: admin }))!.user.id;
  await db.insert(member).values({ id: randomUUID(), organizationId: org!.id, userId: adminId, role: "admin", createdAt: new Date() });
  await auth.api.leaveOrganization({ body: { organizationId: org!.id }, headers: admin });
  expect(await db.select().from(member).where(and(eq(member.organizationId, org!.id), eq(member.userId, adminId)))).toEqual([]);
});

test("plans off: an ended trial row doesn't stop invitations", async () => {
  let link = "";
  const auth = createAuth(db, { baseURL: "http://localhost:3000", disableRateLimit: true, sendMagicLink: async (_email, url) => { link = url; } });
  await auth.api.signInMagicLink({ body: { email: `${randomUUID()}@test.local` }, headers: new Headers() });
  const res = await auth.api.magicLinkVerify({ query: { token: new URL(link).searchParams.get("token") ?? "" }, headers: new Headers(), asResponse: true });
  const headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
  const org = await auth.api.createOrganization({ body: { name: "Off Co", slug: randomUUID() }, headers });
  await db.insert(teamPlans).values({ accountId: org!.id, status: "trial", trialEndsAt: new Date(Date.now() - 86_400_000) });
  expect(await auth.api.createInvitation({ body: { email: `${randomUUID()}@test.local`, role: "member", organizationId: org!.id }, headers }))
    .toMatchObject({ status: "pending" });
});

test("an owner can't delete a team through Better Auth, which would leave its files and tokens behind", async () => {
  const { auth, sent } = gatedAuth({ mode: "open" } as SignupGate);
  const res = await signInFully(auth, sent, `${randomUUID()}@test.local`);
  const headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
  const org = await auth.api.createOrganization({ body: { name: "Keep Co", slug: randomUUID() }, headers });
  await expect(auth.api.deleteOrganization({ body: { organizationId: org!.id }, headers })).rejects.toMatchObject({ status: "NOT_FOUND" });
  expect(await db.select().from(member).where(eq(member.organizationId, org!.id))).toHaveLength(1);
});

/** Posts to the magic-link endpoint the way a browser does: the captcha check runs on requests, not on auth.api calls. */
async function postMagicLink(auth: ReturnType<typeof createAuth>, headers: Record<string, string> = {}) {
  return auth.handler(new Request("http://localhost:3000/api/auth/sign-in/magic-link", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000", ...headers },
    body: JSON.stringify({ email: `${randomUUID()}@test.local` }),
  }));
}

function captchaAuth(turnstileSecret?: string) {
  const sent: string[] = [];
  const auth = createAuth(db, {
    baseURL: "http://localhost:3000", disableRateLimit: true, turnstileSecret,
    sendMagicLink: async (email) => { sent.push(email); },
  });
  return { auth, sent };
}

test("with a Turnstile secret, a sign-in link needs a passed check: without one nothing is sent", async () => {
  const { auth, sent } = captchaAuth("secret");
  const res = await postMagicLink(auth);
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ code: "MISSING_RESPONSE" });
  expect(sent).toHaveLength(0);
});

test("with a Turnstile secret, Cloudflare's answer decides whether the link is sent", async () => {
  const { auth, sent } = captchaAuth("secret");
  const asked: unknown[] = [];
  let success = false;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    asked.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return Response.json({ success });
  }) as typeof fetch;
  try {
    expect((await postMagicLink(auth, { "x-captcha-response": "bad" })).status).toBe(403);
    expect(sent).toHaveLength(0);
    success = true;
    expect((await postMagicLink(auth, { "x-captcha-response": "good" })).status).toBe(200);
    expect(sent).toHaveLength(1);
  } finally {
    globalThis.fetch = real;
  }
  expect(asked.at(-1)).toMatchObject({ url: "https://challenges.cloudflare.com/turnstile/v0/siteverify", body: { secret: "secret", response: "good" } });
});

test("without a Turnstile secret (self-hosting, local) a sign-in link needs no check", async () => {
  const { auth, sent } = captchaAuth();
  expect((await postMagicLink(auth)).status).toBe(200);
  expect(sent).toHaveLength(1);
});

describe("onTeamCreated", () => {
  async function setup(plans: "cloud" | "off", onTeamCreated: NonNullable<Parameters<typeof createAuth>[1]["onTeamCreated"]>) {
    let link = "";
    const auth = createAuth(db, { baseURL: "http://localhost:3000", disableRateLimit: true, plans, onTeamCreated, sendMagicLink: async (_email, url) => { link = url; } });
    const email = `${randomUUID()}@test.local`;
    await auth.api.signInMagicLink({ body: { email, name: "Ana Levi" }, headers: new Headers() });
    const res = await auth.api.magicLinkVerify({ query: { token: new URL(link).searchParams.get("token") ?? "" }, headers: new Headers(), asResponse: true });
    const headers = new Headers({ cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") });
    return { email, create: () => auth.api.createOrganization({ body: { name: "Acme", slug: randomUUID() }, headers }) };
  }

  test("is told the team and who made it", async () => {
    const told: unknown[] = [];
    const { email, create } = await setup("cloud", (team) => { told.push(team); });
    const org = await create();
    expect(told).toEqual([{ accountId: org!.id, teamName: "Acme", user: { id: expect.any(String), name: "Ana Levi", email } }]);
  });

  test("a failure in it never fails creating the team", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { create } = await setup("cloud", async () => { throw new Error("no board for ana@acme.test"); });
    expect((await create())?.name).toBe("Acme");
    expect(JSON.stringify(logged.mock.calls)).not.toContain("ana@acme.test");
    logged.mockRestore();
  });

  test("is not called with plans off", async () => {
    const told = vi.fn();
    const { create } = await setup("off", told);
    await create();
    expect(told).not.toHaveBeenCalled();
  });
});
