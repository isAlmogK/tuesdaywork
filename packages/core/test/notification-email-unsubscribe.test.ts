import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { member } from "../src/db/schema/auth.ts";
import { activity } from "../src/db/schema/work.ts";
import { signUnsubscribe } from "../src/notification-email/token.ts";
import { describeUnsubscribe, unsubscribeWithToken } from "../src/notification-email/unsubscribe.ts";
import { addMember, bus, createTestAccount, db } from "./helpers.ts";

const SECRET = "test-unsubscribe-secret";
const deps = { db, bus };

test("a good token turns off exactly the kinds it names, as that person, in that team", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const token = signUnsubscribe(SECRET, { accountId: a.accountId, userId: mate.userId, kinds: ["mention", "comment"] });
  const described = await describeUnsubscribe(deps, SECRET, token);
  expect(described).toEqual({ ok: true, teamName: expect.any(String), kinds: ["mention", "comment"] });
  expect((await mate.call("prefs.get", {})).email).toEqual({ mention: true, assigned: true, comment: true }); // describe writes nothing
  expect(await unsubscribeWithToken(deps, SECRET, token)).toEqual(described);
  expect((await mate.call("prefs.get", {})).email).toEqual({ mention: false, assigned: true, comment: false });
  expect((await a.call("prefs.get", {})).email).toEqual({ mention: true, assigned: true, comment: true });
  expect(await db.select().from(activity).where(and(eq(activity.accountId, a.accountId), eq(activity.via, "email")))).toEqual([]);
});

test("a bad token is refused and writes nothing", async () => {
  const a = await createTestAccount();
  const good = signUnsubscribe(SECRET, { accountId: a.accountId, userId: a.userId, kinds: ["mention"] });
  for (const bad of ["", "junk", `${good}x`, signUnsubscribe("other-secret", { accountId: a.accountId, userId: a.userId, kinds: ["mention"] })]) {
    expect(await describeUnsubscribe(deps, SECRET, bad)).toEqual({ ok: false });
    expect(await unsubscribeWithToken(deps, SECRET, bad)).toEqual({ ok: false });
  }
  expect((await a.call("prefs.get", {})).email.mention).toBe(true);
});

test("cross-account: a token for someone who left the team says done and writes nothing", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const token = signUnsubscribe(SECRET, { accountId: a.accountId, userId: mate.userId, kinds: ["assigned"] });
  await db.delete(member).where(and(eq(member.organizationId, a.accountId), eq(member.userId, mate.userId)));
  expect(await unsubscribeWithToken(deps, SECRET, token)).toEqual({ ok: true, teamName: expect.any(String), kinds: ["assigned"] });
  const b = await createTestAccount();
  const crossed = signUnsubscribe(SECRET, { accountId: b.accountId, userId: mate.userId, kinds: ["assigned"] });
  expect(await unsubscribeWithToken(deps, SECRET, crossed)).toEqual({ ok: true, teamName: expect.any(String), kinds: ["assigned"] });
  expect((await b.call("prefs.get", {})).email.assigned).toBe(true);
});
