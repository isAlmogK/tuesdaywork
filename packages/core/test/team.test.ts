import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { organization } from "../src/db/schema/auth.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

test("team.get returns the caller's team, for members too", async () => {
  const a = await createTestAccount();
  expect(await a.call("team.get", {})).toEqual({ id: a.accountId, name: "Test Co" });
  const mate = await addMember(a.accountId, "member");
  expect(await mate.call("team.get", {})).toEqual({ id: a.accountId, name: "Test Co" });
});

test("an admin renames the team; the name is trimmed and the slug stays", async () => {
  const a = await createTestAccount();
  const [before] = await db.select().from(organization).where(eq(organization.id, a.accountId));
  expect(await a.call("team.rename", { name: "  Acme Marketing  " })).toEqual({ id: a.accountId, name: "Acme Marketing" });
  expect(await a.call("team.get", {})).toEqual({ id: a.accountId, name: "Acme Marketing" });
  const [after] = await db.select().from(organization).where(eq(organization.id, a.accountId));
  expect(after!.slug).toBe(before!.slug);
  const admin = await addMember(a.accountId, "admin");
  expect(await admin.call("team.rename", { name: "Acme" })).toMatchObject({ name: "Acme" });
});

test("members can't rename the team", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId, "member");
  await expect(mate.call("team.rename", { name: "Mine now" })).rejects.toMatchObject({ code: "forbidden" });
  expect(await a.call("team.get", {})).toMatchObject({ name: "Test Co" });
});

test("a blank or too-long name is invalid", async () => {
  const a = await createTestAccount();
  await expect(a.call("team.rename", { name: "   " })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("team.rename", { name: "x".repeat(101) })).rejects.toMatchObject({ code: "invalid" });
  expect(await a.call("team.rename", { name: "x".repeat(100) })).toMatchObject({ name: "x".repeat(100) });
});

test("renaming one team leaves another account's team alone", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  await a.call("team.rename", { name: "Team A" });
  expect(await b.call("team.get", {})).toEqual({ id: b.accountId, name: "Test Co" });
  await b.call("team.rename", { name: "Team B" });
  expect(await a.call("team.get", {})).toEqual({ id: a.accountId, name: "Team A" });
});
