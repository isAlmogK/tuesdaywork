import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { decryptSecret, encryptSecret } from "../src/ai/crypto.ts";
import { member, user } from "../src/db/schema/auth.ts";
import { accountSettings } from "../src/db/schema/my-work.ts";
import { TEST_SECRET, addMember, createTestAccount, db } from "./helpers.ts";

test("the key round-trips and a different secret cannot read it", () => {
  const blob = encryptSecret("sk-ant-test", TEST_SECRET);
  expect(blob).not.toContain("sk-ant-test");
  expect(decryptSecret(blob, TEST_SECRET)).toBe("sk-ant-test");
  expect(() => decryptSecret(blob, Buffer.alloc(32, 1).toString("base64"))).toThrow();
  expect(() => encryptSecret("x", "short")).toThrow(/32 bytes/);
});

test("admins set, check and remove the key; it is stored encrypted and never returned", async () => {
  const a = (await createTestAccount()).via("ui");
  expect(await a.call("settings.getAi", {})).toEqual({ aiKeySet: false, aiAvailable: true, key: null });
  expect(await a.call("settings.setAiKey", { key: "sk-ant-good" })).toMatchObject({ aiKeySet: true });
  const [row] = await db.select().from(accountSettings).where(eq(accountSettings.accountId, a.accountId));
  expect(row!.anthropicKey).not.toContain("sk-ant-good");
  expect(JSON.stringify(await a.call("settings.getAi", {}))).not.toContain("sk-ant");
  await expect(a.call("settings.setAiKey", { key: "sk-ant-bad" })).rejects.toMatchObject({ code: "ai_failed" });
  expect(await a.call("settings.setAiKey", { key: null })).toEqual({ aiKeySet: false, key: null });
});

const FAKE_KEY = "sk-ant-fake-test-key-x7Qa";

test("the saved key shows its last 4 characters, who added it and when, and nothing more", async () => {
  const a = (await createTestAccount()).via("ui");
  const before = Date.now();
  const saved = await a.call("settings.setAiKey", { key: FAKE_KEY });
  expect(saved).toEqual({ aiKeySet: true, key: { last4: "x7Qa", addedBy: { userId: a.userId, name: "Owner" }, addedAt: expect.any(String) } });
  expect(Date.parse(saved.key!.addedAt!)).toBeGreaterThanOrEqual(before - 1000);
  const read = await a.call("settings.getAi", {});
  expect(read).toEqual({ aiKeySet: true, aiAvailable: true, key: saved.key });
  for (const out of [saved, read]) expect(JSON.stringify(out)).not.toContain("fake-test-key");
});

test("another admin's replacement changes last4, who and when; removing clears them", async () => {
  const owner = (await createTestAccount()).via("ui");
  await owner.call("settings.setAiKey", { key: FAKE_KEY });
  const first = (await owner.call("settings.getAi", {})).key!;
  const admin = (await addMember(owner.accountId, "admin")).via("ui");
  await new Promise((r) => setTimeout(r, 5));
  await admin.call("settings.setAiKey", { key: "sk-ant-fake-other-key-B2c9" });
  const second = (await owner.call("settings.getAi", {})).key!;
  expect(second.last4).toBe("B2c9");
  expect(second.addedBy).toEqual({ userId: admin.userId, name: "Teammate" });
  expect(second.addedAt! > first.addedAt!).toBe(true);
  await owner.call("settings.setAiKey", { key: null });
  expect(await owner.call("settings.getAi", {})).toEqual({ aiKeySet: false, aiAvailable: true, key: null });
  const [row] = await db.select().from(accountSettings).where(eq(accountSettings.accountId, owner.accountId));
  expect([row!.anthropicKey, row!.anthropicKeyAddedBy, row!.anthropicKeyAddedAt]).toEqual([null, null, null]);
});

test("a key added by someone with no name shows their email, as boards do", async () => {
  const a = (await createTestAccount()).via("ui");
  const [row] = await db.update(user).set({ name: "" }).where(eq(user.id, a.userId)).returning();
  await a.call("settings.setAiKey", { key: FAKE_KEY });
  expect((await a.call("settings.getAi", {})).key!.addedBy).toEqual({ userId: a.userId, name: row!.email });
});

test("a key added by someone who left the team still shows their name; a deleted user shows no one", async () => {
  const owner = (await createTestAccount()).via("ui");
  const admin = (await addMember(owner.accountId, "admin")).via("ui");
  await admin.call("settings.setAiKey", { key: FAKE_KEY });
  await db.delete(member).where(eq(member.userId, admin.userId));
  expect((await owner.call("settings.getAi", {})).key!.addedBy).toEqual({ userId: admin.userId, name: "Teammate" });
  await db.delete(user).where(eq(user.id, admin.userId));
  expect((await owner.call("settings.getAi", {})).key).toMatchObject({ last4: "x7Qa", addedBy: null });
});

test("a key saved before who and when were kept has neither", async () => {
  const a = (await createTestAccount()).via("ui");
  await db.insert(accountSettings).values({ accountId: a.accountId, anthropicKey: encryptSecret(FAKE_KEY, TEST_SECRET) });
  expect((await a.call("settings.getAi", {})).key).toEqual({ last4: "x7Qa", addedBy: null, addedAt: null });
});

test("a key the server can't decrypt is still set, with last4 null", async () => {
  const a = (await createTestAccount()).via("ui");
  await a.call("settings.setAiKey", { key: FAKE_KEY });
  const other = encryptSecret(FAKE_KEY, Buffer.alloc(32, 1).toString("base64"));
  await db.update(accountSettings).set({ anthropicKey: other }).where(eq(accountSettings.accountId, a.accountId));
  expect(await a.call("settings.getAi", {})).toMatchObject({ aiKeySet: true, key: { last4: null, addedBy: { userId: a.userId } } });
});

test("a refused key's error never repeats the key", async () => {
  const a = (await createTestAccount()).via("ui");
  const key = "sk-ant-echo-fake-key-Zz99";
  const err = (await a.call("settings.setAiKey", { key }).then(() => null, (e: unknown) => e)) as Error;
  expect(err).toMatchObject({ code: "ai_failed" });
  expect(err.message).toMatch(/^Anthropic did not accept this key/);
  expect(err.message).not.toContain("echo-fake-key");
});

test("only admins, only from the web UI", async () => {
  const a = await createTestAccount();
  await expect(a.call("settings.setAiKey", { key: "sk-ant-good" })).rejects.toMatchObject({ code: "forbidden", message: "Manage the AI key in Tuesday's Settings → AI keys." });
  const member = (await addMember(a.accountId)).via("ui");
  await expect(member.call("settings.setAiKey", { key: "sk-ant-good" })).rejects.toMatchObject({ code: "forbidden" });
  await expect(member.call("settings.getAi", {})).rejects.toMatchObject({ code: "forbidden" });
});

test("cross-account: one team's key is invisible to another", async () => {
  const a = (await createTestAccount()).via("ui");
  await a.call("settings.setAiKey", { key: "sk-ant-good" });
  const b = (await createTestAccount()).via("ui");
  expect(await b.call("settings.getAi", {})).toEqual({ aiKeySet: false, aiAvailable: true, key: null });
});
