import { expect, test } from "vitest";
import { googleCalendarConnections } from "../src/db/schema/calendar.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { createTestAccount, db, insertUser } from "./helpers.ts";

test("a person reads only their own Google connection", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const row = (userId: string) => ({ userId, accessTokenEnc: "x", expiresAt: new Date() });
  await withAccount(db, a.accountId, (tx) => tx.insert(googleCalendarConnections).values(row(a.userId)), { userId: a.userId });
  await withAccount(db, b.accountId, (tx) => tx.insert(googleCalendarConnections).values(row(b.userId)), { userId: b.userId });
  const seen = await withAccount(db, a.accountId, (tx) => tx.select().from(googleCalendarConnections), { userId: a.userId });
  expect(seen.map((r) => r.userId)).toEqual([a.userId]);
  // A real user with no connection yet, so only the policy's WITH CHECK can refuse the row (not the foreign key or the primary key).
  const other = await insertUser("Other");
  await expect(withAccount(db, a.accountId, (tx) => tx.insert(googleCalendarConnections).values(row(other)), { userId: a.userId }))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/violates row-level security policy/) } });
});
