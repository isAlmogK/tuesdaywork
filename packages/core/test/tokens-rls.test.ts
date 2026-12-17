import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { apiTokens } from "../src/db/schema/tokens.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { db, insertAccount, insertUser } from "./helpers.ts";

const tokenRow = (accountId: string, userId: string, name: string) => ({
  accountId, userId, name, tokenHash: `hash-${randomUUID()}`, prefix: "tue_test1234",
});

test("row-level security hides other accounts' tokens", async () => {
  const userA = await insertUser();
  const a = await insertAccount(userA);
  const b = await insertAccount(await insertUser());
  await withAccount(db, a, (tx) => tx.insert(apiTokens).values(tokenRow(a, userA, "A token")));

  const seenByB = await withAccount(db, b, (tx) => tx.select().from(apiTokens));
  expect(seenByB.find((t) => t.accountId === a)).toBeUndefined();
  const seenByA = await withAccount(db, a, (tx) => tx.select().from(apiTokens));
  expect(seenByA.map((t) => t.name)).toContain("A token");
});

test("row-level security blocks writing tokens for another account", async () => {
  const a = await insertAccount(await insertUser());
  const userB = await insertUser();
  const b = await insertAccount(userB);
  await expect(withAccount(db, a, (tx) => tx.insert(apiTokens).values(tokenRow(b, userB, "sneaky"))))
    .rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
});

test("tuesday_app can create, revoke and delete its account's tokens", async () => {
  const user = await insertUser();
  const a = await insertAccount(user);
  await withAccount(db, a, async (tx) => {
    const [row] = await tx.insert(apiTokens).values(tokenRow(a, user, "ok")).returning();
    await tx.update(apiTokens).set({ revokedAt: new Date() }).where(eq(apiTokens.id, row!.id));
    const deleted = await tx.delete(apiTokens).where(eq(apiTokens.id, row!.id)).returning();
    expect(deleted.map((t) => t.name)).toEqual(["ok"]);
  });
});

test("row-level security blocks deleting another account's tokens", async () => {
  const userA = await insertUser();
  const a = await insertAccount(userA);
  const b = await insertAccount(await insertUser());
  const [row] = await withAccount(db, a, (tx) => tx.insert(apiTokens).values(tokenRow(a, userA, "kept")).returning());

  // No account filter on purpose: only the policy stands between B and A's row.
  const deleted = await withAccount(db, b, (tx) => tx.delete(apiTokens).where(eq(apiTokens.id, row!.id)).returning());
  expect(deleted).toEqual([]);
  const left = await withAccount(db, a, (tx) => tx.select().from(apiTokens).where(eq(apiTokens.id, row!.id)));
  expect(left.map((t) => t.name)).toEqual(["kept"]);
});
