import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { withAccount } from "../src/runtime/tenant.ts";
import { createTestAccount, db } from "./helpers.ts";

test("withAccount sets app.user_id when given, and leaves it empty otherwise", async () => {
  const a = await createTestAccount();
  const read = (opts?: { userId?: string }) =>
    withAccount(db, a.accountId, async (tx) => {
      const res = await tx.execute<{ v: string | null }>(sql`select current_setting('app.user_id', true) as v`);
      return res.rows[0]?.v;
    }, opts);
  expect(await read({ userId: a.userId })).toBe(a.userId);
  expect(await read()).toBeFalsy();
});
