import { expect, test } from "vitest";
import { notifications } from "../src/db/schema/my-work.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const owner = board.columns.find((c) => c.type === "people" && c.scope === "item")!;
  const item = await a.call("items.create", { boardId: board.id, name: "Write brief", values: { [owner.id]: [mate.userId] } });
  await a.call("comments.create", { itemId: item.id, body: "Please look", mentions: [mate.userId] });
  return { a, mate, board, item };
}

test("list, count, read, clear", async () => {
  const { mate, item } = await setup();
  const { entries } = await mate.call("inbox.list", {});
  expect(entries.map((e) => e.kind)).toEqual(["mention", "assigned"]);
  expect(entries[0]).toMatchObject({ itemId: item.id, itemName: "Write brief", boardName: "Launch", actorName: "Owner", summary: "Please look", readAt: null });
  expect(await mate.call("inbox.count", {})).toEqual({ unread: 2 });
  await mate.call("inbox.markRead", { ids: [entries[0]!.id] });
  expect(await mate.call("inbox.count", {})).toEqual({ unread: 1 });
  expect((await mate.call("inbox.list", { filter: "unread" })).entries).toHaveLength(1);
  await mate.call("inbox.clear", { allRead: true });
  expect((await mate.call("inbox.list", {})).entries.map((e) => e.kind)).toEqual(["assigned"]);
  await mate.call("inbox.markRead", { all: true });
  expect(await mate.call("inbox.count", {})).toEqual({ unread: 0 });
});

test("snoozed entries hide until their time", async () => {
  const { mate } = await setup();
  const [first] = (await mate.call("inbox.list", {})).entries;
  await mate.call("inbox.snooze", { id: first!.id, preset: "tomorrow" });
  expect((await mate.call("inbox.list", {})).entries.map((e) => e.id)).not.toContain(first!.id);
  expect(await mate.call("inbox.count", {})).toEqual({ unread: 1 });
  await mate.call("inbox.snooze", { id: first!.id, until: null });
  expect((await mate.call("inbox.list", {})).entries.map((e) => e.id)).toContain(first!.id);
});

test("entries for deleted items disappear", async () => {
  const { a, mate, item } = await setup();
  await a.call("items.delete", { itemId: item.id });
  expect((await mate.call("inbox.list", {})).entries).toHaveLength(0);
});

test("paging with a cursor", async () => {
  const { mate } = await setup();
  const page1 = await mate.call("inbox.list", { limit: 1 });
  expect(page1.entries).toHaveLength(1);
  const page2 = await mate.call("inbox.list", { limit: 1, cursor: page1.nextCursor! });
  expect(page2.entries[0]!.id).not.toBe(page1.entries[0]!.id);
});

test("each entry's cursor continues the list after that entry", async () => {
  const { mate } = await setup();
  const first = await mate.call("inbox.list", { limit: 1 });
  expect(first.entries[0]!.cursor).toBe(first.nextCursor);
  const next = await mate.call("inbox.list", { limit: 1, cursor: first.entries[0]!.cursor });
  expect(next.entries[0]!.id).not.toBe(first.entries[0]!.id);
});

test("cross-user and cross-account: nobody else can read or change your Inbox", async () => {
  const { a, mate } = await setup();
  const [entry] = (await mate.call("inbox.list", {})).entries;
  expect((await a.call("inbox.list", {})).entries).toHaveLength(0);
  await expect(a.call("inbox.snooze", { id: entry!.id, preset: "tomorrow" })).rejects.toMatchObject({ code: "not_found" });
  expect(await a.call("inbox.markRead", { ids: [entry!.id] })).toEqual({ updated: 0 });
  const b = await createTestAccount();
  await expect(b.call("inbox.snooze", { id: entry!.id, preset: "tomorrow" })).rejects.toMatchObject({ code: "not_found" });
  expect(await mate.call("inbox.count", {})).toEqual({ unread: 2 });
});

test("paging walks every entry once, even entries written in the same instant", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const owner = board.columns.find((c) => c.type === "people" && c.scope === "item")!;
  const ids: string[] = [];
  for (const name of ["One", "Two", "Three"]) ids.push((await a.call("items.create", { boardId: board.id, name })).id);
  await a.call("items.bulkUpdate", { itemIds: ids, values: { [owner.id]: [mate.userId] } });
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await mate.call("inbox.list", { limit: 1, cursor });
    seen.push(...page.entries.map((e) => e.id));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(seen).toHaveLength(3);
  expect(new Set(seen).size).toBe(3);
});

test("a cursor that is not a nextCursor is refused", async () => {
  const { mate } = await setup();
  await expect(mate.call("inbox.list", { cursor: "2026-11-14T10:00:00.000Z" })).rejects.toMatchObject({ code: "invalid" });
  await expect(mate.call("inbox.list", { cursor: `2026-02-30T10:00:00.000000Z_${crypto.randomUUID()}` })).rejects.toMatchObject({ code: "invalid" });
});

test("an entry with no item (the replies summary) lists, counts, reads, snoozes and clears; another team's is not_found", async () => {
  const { a, mate, board } = await setup();
  const meta = { boardId: board.id, from: "2026-12-14T09:00:00.000Z", to: "2026-12-15T09:00:00.000Z" };
  const [row] = await withAccount(db, a.accountId, (tx) => tx.insert(notifications).values({
    accountId: a.accountId, userId: mate.userId, kind: "summary", itemId: null, summary: "Launch: 1 reply. 1 hot.", meta,
  }).returning());
  const { entries } = await mate.call("inbox.list", {});
  expect(entries.map((e) => e.kind)).toEqual(["summary", "mention", "assigned"]);
  expect(entries[0]).toMatchObject({ id: row!.id, itemId: null, itemName: null, boardId: board.id, boardName: "Launch", actorId: null, meta, summary: "Launch: 1 reply. 1 hot." });
  // Entries on items carry no meta.
  expect(entries[1]).toMatchObject({ meta: null, boardId: board.id });
  expect(await mate.call("inbox.count", {})).toEqual({ unread: 3 });
  expect(await mate.call("inbox.markRead", { ids: [row!.id] })).toEqual({ updated: 1 });
  expect(await mate.call("inbox.count", {})).toEqual({ unread: 2 });
  await mate.call("inbox.snooze", { id: row!.id, preset: "tomorrow" });
  expect((await mate.call("inbox.list", {})).entries.map((e) => e.id)).not.toContain(row!.id);
  await mate.call("inbox.snooze", { id: row!.id, until: null });
  const b = await createTestAccount();
  await expect(b.call("inbox.snooze", { id: row!.id, preset: "tomorrow" })).rejects.toMatchObject({ code: "not_found" });
  expect(await b.call("inbox.clear", { ids: [row!.id] })).toEqual({ updated: 0 });
  expect(await mate.call("inbox.clear", { ids: [row!.id] })).toEqual({ updated: 1 });
  expect((await mate.call("inbox.list", {})).entries.map((e) => e.kind)).toEqual(["mention", "assigned"]);
});

test("a summary whose board is deleted disappears", async () => {
  const { a, mate, board } = await setup();
  await withAccount(db, a.accountId, (tx) => tx.insert(notifications).values({
    accountId: a.accountId, userId: mate.userId, kind: "summary", itemId: null, summary: "Launch: 1 reply. 1 hot.",
    meta: { boardId: board.id, from: "2026-12-14T09:00:00.000Z", to: "2026-12-15T09:00:00.000Z" },
  }));
  await a.call("boards.delete", { boardId: board.id });
  expect((await mate.call("inbox.list", {})).entries).toEqual([]);
  expect(await mate.call("inbox.count", {})).toEqual({ unread: 0 });
});
