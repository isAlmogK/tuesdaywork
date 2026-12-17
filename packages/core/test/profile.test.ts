import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { user } from "../src/db/schema/auth.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

const nameOf = async (id: string) => (await db.select({ name: user.name }).from(user).where(eq(user.id, id)))[0]?.name;

test("profile.get returns the caller's own name and email", async () => {
  const a = await createTestAccount();
  const me = await a.call("profile.get", {});
  expect(me).toMatchObject({ id: a.userId, name: await nameOf(a.userId) });
  expect(typeof (me as { email: string }).email).toBe("string");
});

test("anyone renames themselves; the name is trimmed", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId, "member");
  expect(await mate.call("profile.rename", { name: "  Dana Cohen  " })).toMatchObject({ id: mate.userId, name: "Dana Cohen" });
  expect(await nameOf(mate.userId)).toBe("Dana Cohen");
  expect(await mate.call("profile.get", {})).toMatchObject({ name: "Dana Cohen" });
});

test("a blank or too-long name is invalid", async () => {
  const a = await createTestAccount();
  await expect(a.call("profile.rename", { name: "   " })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("profile.rename", { name: "x".repeat(101) })).rejects.toMatchObject({ code: "invalid" });
  expect(await a.call("profile.rename", { name: "x".repeat(100) })).toMatchObject({ name: "x".repeat(100) });
});

test("renaming yourself leaves teammates and other accounts alone", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId, "member");
  const b = await createTestAccount();
  const [mateBefore, bBefore] = [await nameOf(mate.userId), await nameOf(b.userId)];
  await a.call("profile.rename", { name: "Owner A" });
  expect(await nameOf(mate.userId)).toBe(mateBefore);
  expect(await nameOf(b.userId)).toBe(bBefore);
  expect(await nameOf(a.userId)).toBe("Owner A");
});
