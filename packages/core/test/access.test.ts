import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, test } from "vitest";
import {
  grantAccess, listAccess, normalizeEmail, revokeAccess, signupAllowed, signupFromEnv, userExists,
} from "../src/access/access.ts";
import { invitation, user } from "../src/db/schema/auth.ts";
import { signupAccess } from "../src/db/schema/access.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

const fresh = () => `${randomUUID()}@test.local`;

async function invite(email: string, opts: { status?: string; expiresAt?: Date } = {}) {
  const inviterId = await insertUser();
  const organizationId = await insertAccount(inviterId);
  await db.insert(invitation).values({
    id: randomUUID(), organizationId, email, role: "member", inviterId,
    status: opts.status ?? "pending", expiresAt: opts.expiresAt ?? new Date(Date.now() + 86_400_000), createdAt: new Date(),
  });
}

test("normalizeEmail trims and lower-cases", () => {
  expect(normalizeEmail("  Alex@Example.COM ")).toBe("alex@example.com");
});

test("signupFromEnv defaults to open, reads invite and the owner list, and refuses other values", () => {
  expect(signupFromEnv({})).toEqual({ mode: "open", ownerEmails: [] });
  expect(signupFromEnv({ TUESDAY_SIGNUP: "invite", TUESDAY_OWNER_EMAILS: " A@x.io, b@y.io ,," }))
    .toEqual({ mode: "invite", ownerEmails: ["a@x.io", "b@y.io"] });
  expect(() => signupFromEnv({ TUESDAY_SIGNUP: "closed" })).toThrow(/TUESDAY_SIGNUP/);
});

test("signupAllowed: an owner email is allowed, ignoring case and spaces", async () => {
  expect(await signupAllowed(db, " Owner@Tuesday.Test ", ["owner@tuesday.test"])).toBe(true);
});

test("signupAllowed: a stranger is refused", async () => {
  expect(await signupAllowed(db, fresh(), ["owner@tuesday.test"])).toBe(false);
});

test("signupAllowed: a pending, unexpired invitation is allowed", async () => {
  const email = fresh();
  await invite(email.toUpperCase());
  expect(await signupAllowed(db, email, [])).toBe(true);
});

test("signupAllowed: an expired or accepted invitation is refused", async () => {
  const expired = fresh();
  await invite(expired, { expiresAt: new Date(Date.now() - 1000) });
  expect(await signupAllowed(db, expired, [])).toBe(false);
  const accepted = fresh();
  await invite(accepted, { status: "accepted" });
  expect(await signupAllowed(db, accepted, [])).toBe(false);
});

test("signupAllowed: an email on the access list is allowed", async () => {
  const email = fresh();
  await grantAccess(db, email.toUpperCase());
  expect(await signupAllowed(db, ` ${email} `, [])).toBe(true);
});

test("grantAccess adds, then updates the note; revokeAccess removes; listAccess is newest first", async () => {
  const a = fresh();
  const b = fresh();
  expect(await grantAccess(db, a, "friend")).toBe("granted");
  expect(await grantAccess(db, a, "waiting list")).toBe("updated");
  await grantAccess(db, b);
  const rows = (await listAccess(db)).filter((r) => r.email === a || r.email === b);
  expect(rows.map((r) => r.email)).toEqual([b, a]);
  expect(rows[1]).toMatchObject({ email: a, note: "waiting list" });
  expect(await revokeAccess(db, a.toUpperCase())).toBe(true);
  expect(await revokeAccess(db, a)).toBe(false);
  expect(await signupAllowed(db, a, [])).toBe(false);
});

test("grantAccess refuses something that isn't an email", async () => {
  await expect(grantAccess(db, "not-an-email")).rejects.toThrow(/email/i);
});

test("userExists finds a user by email, ignoring case", async () => {
  const id = await insertUser();
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
  expect(await userExists(db, row!.email.toUpperCase())).toBe(true);
  expect(await userExists(db, fresh())).toBe(false);
});

test("tuesday_app cannot read the access list", async () => {
  const attempt = db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    await tx.select().from(signupAccess);
  });
  const err = await attempt.then(() => null, (e: unknown) => e);
  expect(String((err as { cause?: unknown })?.cause ?? err)).toMatch(/permission denied/);
});
