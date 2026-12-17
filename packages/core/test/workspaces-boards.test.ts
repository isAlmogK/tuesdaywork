import { expect, test } from "vitest";
import { addMember, createTestAccount } from "./helpers.ts";

test("create, list, update and delete a workspace", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  expect((await a.call("workspaces.list", {})).workspaces.map((w) => w.name)).toEqual(["Ops"]);
  const renamed = await a.call("workspaces.update", { workspaceId: ws.id, name: "Operations" });
  expect(renamed.name).toBe("Operations");
  await a.call("workspaces.delete", { workspaceId: ws.id });
  expect((await a.call("workspaces.list", {})).workspaces).toHaveLength(0);
});

test("a new board has a default group and default columns", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  expect(board.groups.map((g) => g.name)).toEqual(["Tasks"]);
  expect(board.columns.filter((c) => c.scope === "item").map((c) => c.type)).toEqual(["people", "status", "date", "priority"]);
  expect(board.columns.filter((c) => c.scope === "subitem").map((c) => c.type)).toEqual(["people", "status", "date"]);
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards).toHaveLength(1);
});

test("deleted boards disappear from list and get", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  await a.call("boards.delete", { boardId: board.id });
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards).toHaveLength(0);
  await expect(a.call("boards.get", { boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
});

test("another account cannot see or change a board (cross-account)", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Secret" });
  await expect(b.call("boards.get", { boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("boards.update", { boardId: board.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("boards.create", { workspaceId: ws.id, name: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("workspaces.delete", { workspaceId: ws.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await b.call("workspaces.list", {})).workspaces).toHaveLength(0);
});

test("members.list returns only this account's members, with Tuesday roles", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const b = await createTestAccount();
  const res = await a.call("members.list", {});
  expect(res.members).toHaveLength(2);
  expect(res.members).toEqual(expect.arrayContaining([
    expect.objectContaining({ userId: a.userId, role: "admin" }),
    expect.objectContaining({ userId: mate.userId, role: "member" }),
  ]));
  expect(res.members.map((m) => m.userId)).not.toContain(b.userId);
});

test("cross-account: boards.list with another account's or a missing workspace id is not_found", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  await expect(b.call("boards.list", { workspaceId: ws.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(a.call("boards.list", { workspaceId: "00000000-0000-4000-8000-000000000000" })).rejects.toMatchObject({ code: "not_found" });
});

test("workspaces and boards have a default icon and color, and update changes them", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  expect(ws).toMatchObject({ icon: "folder", color: "gray" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  expect(board).toMatchObject({ icon: "layout-grid", color: "blue" });

  expect(await a.call("workspaces.update", { workspaceId: ws.id, icon: "rocket", color: "purple" })).toMatchObject({ name: "Ops", icon: "rocket", color: "purple" });
  expect(await a.call("boards.update", { boardId: board.id, icon: "bug", color: "red" })).toMatchObject({ name: "Launch", icon: "bug", color: "red" });
  expect((await a.call("workspaces.list", {})).workspaces[0]).toMatchObject({ icon: "rocket", color: "purple" });
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards[0]).toMatchObject({ icon: "bug", color: "red" });
  expect(await a.call("boards.get", { boardId: board.id })).toMatchObject({ icon: "bug", color: "red" });

  const styled = await a.call("boards.create", { workspaceId: ws.id, name: "Hiring", icon: "users", color: "teal" });
  expect(styled).toMatchObject({ icon: "users", color: "teal" });
});

test("icons and colors must come from the curated lists", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  await expect(a.call("workspaces.update", { workspaceId: ws.id, icon: "not-an-icon" } as never)).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("boards.update", { boardId: board.id, color: "chartreuse" } as never)).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("workspaces.create", { name: "X", icon: "music" } as never)).rejects.toMatchObject({ code: "invalid" });
});

test("cross-account: another account cannot change a workspace's or a board's icon", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Secret" });
  await expect(b.call("workspaces.update", { workspaceId: ws.id, icon: "bug" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("boards.update", { boardId: board.id, color: "red" })).rejects.toMatchObject({ code: "not_found" });
  expect(await a.call("boards.get", { boardId: board.id })).toMatchObject({ icon: "layout-grid", color: "blue" });
});

test("workspaces have a position: new ones go last, the list follows it and update moves one", async () => {
  const a = await createTestAccount();
  const one = await a.call("workspaces.create", { name: "One" });
  const two = await a.call("workspaces.create", { name: "Two" });
  const three = await a.call("workspaces.create", { name: "Three" });
  expect([one.position, two.position, three.position]).toEqual([1, 2, 3]);
  const names = async () => (await a.call("workspaces.list", {})).workspaces.map((w) => w.name);
  expect(await names()).toEqual(["One", "Two", "Three"]);
  const moved = await a.call("workspaces.update", { workspaceId: three.id, position: 0.5 });
  expect(moved.position).toBe(0.5);
  expect(await names()).toEqual(["Three", "One", "Two"]);
  // A move between two workspaces, then a new one still goes after the last.
  await a.call("workspaces.update", { workspaceId: two.id, position: 0.75 });
  expect(await names()).toEqual(["Three", "Two", "One"]);
  expect((await a.call("workspaces.create", { name: "Four" })).position).toBe(2);
  expect(await names()).toEqual(["Three", "Two", "One", "Four"]);
  // The move is logged with the old and new position.
  const { entries } = await a.call("activity.list", { targetId: two.id });
  expect(entries[0]).toMatchObject({ action: "workspaces.update", before: { position: 2 }, after: { position: 0.75 } });
  // Other accounts' workspaces don't count toward the next position.
  const b = await createTestAccount();
  expect((await b.call("workspaces.create", { name: "Theirs" })).position).toBe(1);
});

test("cross-account: another account cannot move a workspace", async () => {
  const a = await createTestAccount();
  const b = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  await expect(b.call("workspaces.update", { workspaceId: ws.id, position: 5 })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("workspaces.list", {})).workspaces[0]!.position).toBe(1);
});

test("only admins may delete a workspace", async () => {
  const owner = await createTestAccount();
  const ws = await owner.call("workspaces.create", { name: "Ops" });
  const board = await owner.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const member = await addMember(owner.accountId, "member");
  await expect(member.call("workspaces.delete", { workspaceId: ws.id })).rejects.toMatchObject({ code: "forbidden" });
  expect((await owner.call("workspaces.list", {})).workspaces.map((w) => w.id)).toEqual([ws.id]);
  const admin = await addMember(owner.accountId, "admin");
  await admin.call("workspaces.delete", { workspaceId: ws.id });
  expect((await owner.call("workspaces.list", {})).workspaces).toHaveLength(0);
  await expect(owner.call("boards.get", { boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
});
