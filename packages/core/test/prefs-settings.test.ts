import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { member } from "../src/db/schema/auth.ts";
import { runAction } from "../src/runtime/run.ts";
import { addMember, asTestAccount, bus, createTestAccount, db } from "./helpers.ts";

const DEFAULTS = { timeZone: null, defaultBoardId: null, hiddenBoardIds: [], standupDays: [], email: { mention: true, assigned: true, comment: true }, emailEnabled: false };

test("prefs default to nothing set and are per user", async () => {
  const a = await createTestAccount();
  expect(await a.call("prefs.get", {})).toEqual(DEFAULTS);
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  await a.call("prefs.update", { timeZone: "Asia/Jerusalem", defaultBoardId: board.id });
  expect(await a.call("prefs.get", {})).toEqual({ ...DEFAULTS, timeZone: "Asia/Jerusalem", defaultBoardId: board.id });
  const mate = await addMember(a.accountId);
  expect(await mate.call("prefs.get", {})).toEqual(DEFAULTS);
  await expect(a.call("prefs.update", { timeZone: "Mars/Olympus" })).rejects.toMatchObject({ code: "invalid" });
});

test("cross-account: a default board from another team is not found", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const ws = await b.call("workspaces.create", { name: "Theirs" });
  const board = await b.call("boards.create", { workspaceId: ws.id, name: "Private" });
  await expect(a.call("prefs.update", { defaultBoardId: board.id })).rejects.toMatchObject({ code: "not_found" });
});

test("email prefs: on by default, change only the kinds given, per team", async () => {
  const a = await createTestAccount();
  expect((await a.call("prefs.update", { email: { comment: false } })).email).toEqual({ mention: true, assigned: true, comment: false });
  expect((await a.call("prefs.update", { email: { mention: false }, timeZone: "UTC" })).email).toEqual({ mention: false, assigned: true, comment: false });
  expect((await a.call("prefs.get", {})).email).toEqual({ mention: false, assigned: true, comment: false });
  await expect(a.call("prefs.update", { email: { mention: "no" } } as never)).rejects.toMatchObject({ code: "invalid" });
});

test("cross-account: email prefs are per team; team B never sees team A's switches", async () => {
  const a = await createTestAccount();
  await a.call("prefs.update", { email: { mention: false } });
  const b = await createTestAccount();
  // The same person joins team B: B's prefs are their own.
  await db.insert(member).values({ id: randomUUID(), organizationId: b.accountId, userId: a.userId, role: "member", createdAt: new Date() });
  const aInB = asTestAccount(b.accountId, a.userId, "member");
  expect((await aInB.call("prefs.get", {})).email).toEqual({ mention: true, assigned: true, comment: true });
});

test("emailEnabled is true when the server has a mailer", async () => {
  const a = await createTestAccount();
  const out = await runAction({ db, bus, mail: { send: async () => {} } }, { name: "prefs.get", input: {}, accountId: a.accountId, actor: a.actor }) as { emailEnabled: boolean };
  expect(out.emailEnabled).toBe(true);
});
