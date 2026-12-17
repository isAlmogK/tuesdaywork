import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { verifyApiToken } from "../src/auth/tokens.ts";
import { member } from "../src/db/schema/auth.ts";
import { apiTokens } from "../src/db/schema/tokens.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

test("a valid token resolves to its user, account and current role, and records its use", async () => {
  const owner = (await createTestAccount()).via("ui");
  const created = await owner.call("tokens.create", { name: "cli" });
  expect(await verifyApiToken(db, created.token)).toEqual({ userId: owner.userId, accountId: owner.accountId, role: "admin" });
  const [row] = await db.select().from(apiTokens).where(eq(apiTokens.id, created.id));
  expect(row!.lastUsedAt).toBeInstanceOf(Date);

  const teammate = (await addMember(owner.accountId, "member")).via("ui");
  const theirs = await teammate.call("tokens.create", { name: "theirs" });
  expect((await verifyApiToken(db, theirs.token))?.role).toBe("member");
});

test("revoked, unknown and malformed tokens are rejected", async () => {
  const a = (await createTestAccount()).via("ui");
  const created = await a.call("tokens.create", { name: "soon revoked" });
  await a.call("tokens.revoke", { tokenId: created.id });
  expect(await verifyApiToken(db, created.token)).toBeNull();
  expect(await verifyApiToken(db, `tue_${"x".repeat(43)}`)).toBeNull();
  expect(await verifyApiToken(db, "not-a-token")).toBeNull();
});

test("a token stops working when its user leaves the account", async () => {
  const owner = (await createTestAccount()).via("ui");
  const teammate = (await addMember(owner.accountId, "member")).via("ui");
  const { token } = await teammate.call("tokens.create", { name: "leaving" });
  await db.delete(member).where(and(eq(member.organizationId, owner.accountId), eq(member.userId, teammate.userId)));
  expect(await verifyApiToken(db, token)).toBeNull();
});
