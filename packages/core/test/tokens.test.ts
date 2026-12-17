import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { activity } from "../src/db/schema/work.ts";
import { apiTokens } from "../src/db/schema/tokens.ts";
import type { Via } from "../src/runtime/types.ts";
import { addMember, createTestAccount, db, type TestAccount } from "./helpers.ts";

// Tokens are managed in the web UI only. Every test here calls as the UI unless it says otherwise.
const ui = async (account: Promise<TestAccount>) => (await account).via("ui");

test("create returns the plain token once; list shows only its prefix", async () => {
  const a = await ui(createTestAccount());
  const created = await a.call("tokens.create", { name: "Claude Code" });
  expect(created.token).toMatch(/^tue_[A-Za-z0-9_-]{43}$/);
  expect(created.prefix).toBe(created.token.slice(0, 12));
  const { tokens } = await a.call("tokens.list", {});
  expect(tokens).toEqual([
    expect.objectContaining({ id: created.id, name: "Claude Code", prefix: created.prefix, userId: a.userId, lastUsedAt: null, revokedAt: null }),
  ]);
  expect(tokens[0]).not.toHaveProperty("token");
  expect(JSON.stringify(tokens)).not.toContain(created.token);
});

test("members list their own tokens; admins can list everyone's", async () => {
  const owner = await ui(createTestAccount());
  const member = await ui(addMember(owner.accountId, "member"));
  await owner.call("tokens.create", { name: "owner's" });
  await member.call("tokens.create", { name: "member's" });
  expect((await member.call("tokens.list", {})).tokens.map((t) => t.name)).toEqual(["member's"]);
  await expect(member.call("tokens.list", { all: true })).rejects.toMatchObject({ code: "forbidden" });
  expect((await owner.call("tokens.list", { all: true })).tokens.map((t) => t.name).sort()).toEqual(["member's", "owner's"]);
});

test("users revoke their own tokens, admins revoke any; members can't reach others' tokens", async () => {
  const owner = await ui(createTestAccount());
  const member = await ui(addMember(owner.accountId, "member"));
  const ownersToken = await owner.call("tokens.create", { name: "owner's" });
  await expect(member.call("tokens.revoke", { tokenId: ownersToken.id })).rejects.toMatchObject({ code: "not_found" });
  const mine = await member.call("tokens.create", { name: "mine" });
  expect((await member.call("tokens.revoke", { tokenId: mine.id })).revokedAt).not.toBeNull();
  const another = await member.call("tokens.create", { name: "another" });
  expect((await owner.call("tokens.revoke", { tokenId: another.id })).revokedAt).not.toBeNull();
});

test("revoking twice keeps the first revocation time", async () => {
  const a = await ui(createTestAccount());
  const t = await a.call("tokens.create", { name: "once" });
  const first = await a.call("tokens.revoke", { tokenId: t.id });
  expect((await a.call("tokens.revoke", { tokenId: t.id })).revokedAt).toBe(first.revokedAt);
});

test("remove deletes your own revoked token at once and logs it", async () => {
  const a = await ui(createTestAccount());
  const t = await a.call("tokens.create", { name: "old laptop" });
  await a.call("tokens.revoke", { tokenId: t.id });
  expect(await a.call("tokens.remove", { tokenId: t.id })).toEqual({ deleted: true });
  expect((await a.call("tokens.list", {})).tokens).toEqual([]);
  expect(await db.select().from(apiTokens).where(eq(apiTokens.id, t.id))).toEqual([]);
  const logged = await db.select().from(activity).where(and(eq(activity.accountId, a.accountId), eq(activity.action, "tokens.remove")));
  expect(logged.map((e) => e.targetId)).toEqual([t.id]);
  await expect(a.call("tokens.remove", { tokenId: t.id })).rejects.toMatchObject({ code: "not_found" });
});

test("a token still in use can't be removed: revoke it first", async () => {
  const a = await ui(createTestAccount());
  const t = await a.call("tokens.create", { name: "live" });
  await expect(a.call("tokens.remove", { tokenId: t.id })).rejects.toMatchObject({ code: "invalid", message: "Revoke this token first." });
  expect((await a.call("tokens.list", {})).tokens).toHaveLength(1);
});

test("admins remove anyone's revoked token; members can't reach another's; another account's is not found", async () => {
  const owner = await ui(createTestAccount());
  const member = await ui(addMember(owner.accountId, "member"));
  const ownersToken = await owner.call("tokens.create", { name: "owner's" });
  await owner.call("tokens.revoke", { tokenId: ownersToken.id });
  await expect(member.call("tokens.remove", { tokenId: ownersToken.id })).rejects.toMatchObject({ code: "not_found" });
  const membersToken = await member.call("tokens.create", { name: "member's" });
  await member.call("tokens.revoke", { tokenId: membersToken.id });
  const other = await ui(createTestAccount());
  await expect(other.call("tokens.remove", { tokenId: membersToken.id })).rejects.toMatchObject({ code: "not_found" });
  await owner.call("tokens.remove", { tokenId: membersToken.id });
  expect((await owner.call("tokens.list", { all: true })).tokens.map((t) => t.name)).toEqual(["owner's"]);
});

test("another account's token id is not found", async () => {
  const a = await ui(createTestAccount());
  const b = await ui(createTestAccount());
  const t = await a.call("tokens.create", { name: "a's" });
  await expect(b.call("tokens.revoke", { tokenId: t.id })).rejects.toMatchObject({ code: "not_found" });
});

test("agent surfaces can't create, list, revoke or remove tokens, even for the same user", async () => {
  const owner = await ui(createTestAccount());
  const existing = await owner.call("tokens.create", { name: "mine" });
  const others: Via[] = ["api", "mcp", "cli", "ai_chat", "automation"];
  const refused = { code: "forbidden", message: "Manage tokens in Tuesday's Settings → Connected apps." };
  for (const via of others) {
    const agent = owner.via(via);
    await expect(agent.call("tokens.create", { name: via }), via).rejects.toMatchObject(refused);
    await expect(agent.call("tokens.list", {}), via).rejects.toMatchObject(refused);
    await expect(agent.call("tokens.revoke", { tokenId: existing.id }), via).rejects.toMatchObject(refused);
    await expect(agent.call("tokens.remove", { tokenId: existing.id }), via).rejects.toMatchObject(refused);
  }
  const rows = await db.select().from(apiTokens).where(eq(apiTokens.accountId, owner.accountId));
  expect(rows.map((r) => [r.name, r.revokedAt])).toEqual([["mine", null]]);
});
