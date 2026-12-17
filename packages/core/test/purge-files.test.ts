import { eq, inArray, sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { docs, files, removedFiles } from "../src/db/schema/docs.ts";
import { boards, items } from "../src/db/schema/work.ts";
import { PURGE_AFTER_DAYS, purgeFiles } from "../src/plans/delete-team.ts";
import type { FileStorage } from "../src/storage/storage.ts";
import { fileKey } from "../src/storage/storage.ts";
import { createTestAccount, db, testStorage } from "./helpers.ts";

const DAY = 86_400_000;
const b64 = (s: string) => Buffer.from(s).toString("base64");
const deps = { db, storage: testStorage };

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const filesCol = await a.call("columns.create", { boardId: board.id, type: "files", title: "Files" });
  const attach = async (name: string) => {
    const item = await a.call("items.create", { boardId: board.id, name });
    const up = await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: `${name}.txt`, contentBase64: b64(name) });
    return { itemId: item.id, fileId: up.file.id };
  };
  return { a, ws, board, attach };
}

const ago = (days: number, now: Date) => new Date(now.getTime() - days * DAY);
const kept = async (fileId: string) => (await db.select().from(files).where(eq(files.id, fileId))).length === 1 && (await testStorage.exists(fileKey(fileId)));
const gone = async (fileId: string) => (await db.select().from(files).where(eq(files.id, fileId))).length === 0 && !(await testStorage.exists(fileKey(fileId)));

test("files deleted, or on an item deleted, over 30 days ago lose their bytes and rows; newer ones and restored items keep theirs", async () => {
  expect(PURGE_AFTER_DAYS).toBe(30);
  const now = new Date();
  const { a, attach } = await setup();
  const oldFile = await attach("old file");
  const newFile = await attach("new file");
  const oldItem = await attach("old item");
  const newItem = await attach("new item");
  const restored = await attach("restored item");
  const live = await attach("live");

  await a.call("files.delete", { fileId: oldFile.fileId });
  await a.call("files.delete", { fileId: newFile.fileId });
  for (const f of [oldItem, newItem, restored]) await a.call("items.delete", { itemId: f.itemId });
  const { entries } = await a.call("activity.list", { targetId: restored.itemId });
  await a.call("activity.undo", { activityId: entries.find((e) => e.action === "items.delete")!.id });

  // Just past and just short of the edge.
  const past = new Date(ago(PURGE_AFTER_DAYS, now).getTime() - 1000);
  const short = new Date(ago(PURGE_AFTER_DAYS, now).getTime() + 60_000);
  await db.update(files).set({ deletedAt: past }).where(eq(files.id, oldFile.fileId));
  await db.update(files).set({ deletedAt: short }).where(eq(files.id, newFile.fileId));
  await db.update(items).set({ deletedAt: past }).where(eq(items.id, oldItem.itemId));
  await db.update(items).set({ deletedAt: short }).where(eq(items.id, newItem.itemId));

  expect(await purgeFiles(deps, { now, limit: 1000 })).toBeGreaterThanOrEqual(2);
  expect(await gone(oldFile.fileId)).toBe(true);
  expect(await gone(oldItem.fileId)).toBe(true);
  for (const f of [newFile, newItem, restored, live]) expect(await kept(f.fileId), f.fileId).toBe(true);

  // Undoing the file's delete now says it can't be restored.
  const log = await a.call("activity.list", { targetId: oldFile.fileId });
  await expect(a.call("activity.undo", { activityId: log.entries.find((e) => e.action === "files.delete")!.id }))
    .rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("can't be restored") });
  // The newer one still can.
  const newer = await a.call("activity.list", { targetId: newFile.fileId });
  await a.call("activity.undo", { activityId: newer.entries.find((e) => e.action === "files.delete")!.id });
  expect(await kept(newFile.fileId)).toBe(true);
});

test("files on a board or doc deleted over 30 days ago go too", async () => {
  const now = new Date();
  const { a, ws, board, attach } = await setup();
  const onBoard = await attach("on board");
  const doc = await a.call("docs.create", { workspaceId: ws.id, title: "Brief" });
  const onDoc = (await a.call("files.upload", { docId: doc.id, name: "d.txt", contentBase64: b64("d") })).file.id;
  await db.update(boards).set({ deletedAt: ago(31, now) }).where(eq(boards.id, board.id));
  await db.update(docs).set({ deletedAt: ago(31, now) }).where(eq(docs.id, doc.id));
  await purgeFiles(deps, { now, limit: 1000 });
  expect(await gone(onBoard.fileId)).toBe(true);
  expect(await gone(onDoc)).toBe(true);
});

test("without storage nothing is purged; a file whose bytes fail to delete keeps its row; limit caps a run", async () => {
  const now = new Date();
  const { a, attach } = await setup();
  const made = [await attach("one"), await attach("two"), await attach("three")];
  for (const f of made) await a.call("files.delete", { fileId: f.fileId });
  const ids = made.map((f) => f.fileId);
  await db.update(files).set({ deletedAt: ago(40, now) }).where(inArray(files.id, ids));

  expect(await purgeFiles({ db }, { now, limit: 1000 })).toBe(0);
  for (const id of ids) expect(await kept(id)).toBe(true);

  const stuck = fileKey(made[0]!.fileId);
  const flaky: FileStorage = {
    put: testStorage.put.bind(testStorage), get: testStorage.get.bind(testStorage), exists: testStorage.exists.bind(testStorage),
    size: testStorage.size.bind(testStorage), move: testStorage.move.bind(testStorage),
    delete: async (key) => { if (key === stuck) throw new Error("storage is down"); await testStorage.delete(key); },
  };
  await purgeFiles({ db, storage: flaky }, { now, limit: 1000 });
  expect(await kept(made[0]!.fileId)).toBe(true);
  expect(await gone(made[1]!.fileId)).toBe(true);
  expect(await gone(made[2]!.fileId)).toBe(true);

  expect(await purgeFiles(deps, { now, limit: 1 })).toBe(1);
  expect(await gone(made[0]!.fileId)).toBe(true);
});

test("files whose rows went with their workspace lose their bytes 30 days later, and another team's stay", async () => {
  const { a, ws, attach } = await setup();
  const other = await setup();
  const mine = await attach("mine"), theirs = await other.attach("theirs");
  await a.call("workspaces.delete", { workspaceId: ws.id });
  expect(await db.select().from(files).where(eq(files.id, mine.fileId))).toEqual([]);
  const key = fileKey(mine.fileId);

  const now = new Date();
  await purgeFiles(deps, { now, limit: 1000 });
  expect(await testStorage.exists(key)).toBe(true);

  await db.update(removedFiles).set({ removedAt: ago(31, now) }).where(eq(removedFiles.storageKey, key));
  // A storage failure keeps the key for the next run.
  const down: FileStorage = {
    put: testStorage.put.bind(testStorage), get: testStorage.get.bind(testStorage), exists: testStorage.exists.bind(testStorage),
    size: testStorage.size.bind(testStorage), move: testStorage.move.bind(testStorage), delete: async () => { throw new Error("storage is down"); },
  };
  await purgeFiles({ db, storage: down }, { now, limit: 1000 });
  expect(await testStorage.exists(key)).toBe(true);
  expect(await purgeFiles(deps, { now, limit: 1000 })).toBeGreaterThanOrEqual(1);
  expect(await testStorage.exists(key)).toBe(false);
  expect(await db.select().from(removedFiles).where(eq(removedFiles.storageKey, key))).toEqual([]);
  expect(await kept(theirs.fileId)).toBe(true);
});

test("a team can't read the list of removed files", async () => {
  await expect(db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    await tx.select().from(removedFiles);
  })).rejects.toThrow();
});
