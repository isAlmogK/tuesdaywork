import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { runJobs } from "../src/automations/runner.ts";
import { files, folders } from "../src/db/schema/docs.ts";
import { items } from "../src/db/schema/work.ts";
import { fileKey } from "../src/storage/storage.ts";
import { addMember, bus, createTestAccount, db, testStorage } from "./helpers.ts";

const b64 = (s: string) => Buffer.from(s).toString("base64");
const read = async (id: string) => {
  const stream = await testStorage.get(fileKey(id));
  return stream ? new Response(stream).text() : null;
};

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const folder = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  const doc = await a.call("docs.create", { workspaceId: ws.id, folderId: folder.id, title: "Brief" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const filesCol = await a.call("columns.create", { boardId: board.id, type: "files", title: "Files" });
  const item = await a.call("items.create", { boardId: board.id, name: "Write brief" });
  return { a, ws, folder, doc, board, filesCol, item };
}

test("upload to a workspace root, a folder and a doc, then list and get", async () => {
  const { a, ws, folder, doc } = await setup();
  const root = await a.call("files.upload", { workspaceId: ws.id, name: "readme.txt", contentBase64: b64("root") });
  const inFolder = await a.call("files.upload", { folderId: folder.id, name: "plan.pdf", contentBase64: b64("pdf") });
  const onDoc = await a.call("files.upload", { docId: doc.id, name: "photo.png", contentBase64: b64("png") });
  expect(root).toMatchObject({ item: null, file: { name: "readme.txt", mime: "text/plain", size: 4, workspaceId: ws.id, folderId: null, docId: null, uploadedBy: a.userId } });
  expect(inFolder.file).toMatchObject({ folderId: folder.id, mime: "application/pdf" });
  expect(onDoc.file).toMatchObject({ docId: doc.id, mime: "image/png", downloadPath: `/api/files/${onDoc.file.id}` });
  expect(await read(root.file.id)).toBe("root");
  expect((await a.call("files.list", { workspaceId: ws.id })).files.map((f) => f.name)).toEqual(["readme.txt", "plan.pdf"]);
  expect((await a.call("files.list", { folderId: folder.id })).files.map((f) => f.name)).toEqual(["plan.pdf"]);
  expect((await a.call("files.list", { docId: doc.id })).files.map((f) => f.name)).toEqual(["photo.png"]);
  expect(await a.call("files.get", { fileId: onDoc.file.id })).toMatchObject({ name: "photo.png" });
  await expect(a.call("files.list", {})).rejects.toMatchObject({ code: "invalid" });
});

test("a Files cell lists uploaded ids; delete removes the id and undo puts it back", async () => {
  const { a, board, filesCol, item } = await setup();
  const one = await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "a.txt", contentBase64: b64("a") });
  const two = await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "b.txt", contentBase64: b64("b") });
  expect(two.item!.values[filesCol.id]).toEqual([one.file.id, two.file.id]);
  expect((await a.call("files.list", { itemId: item.id })).files).toHaveLength(2);
  expect((await a.call("files.list", { boardId: board.id })).files.map((f) => f.name)).toEqual(["a.txt", "b.txt"]);

  const removed = await a.call("files.delete", { fileId: one.file.id });
  expect(removed.item!.values[filesCol.id]).toEqual([two.file.id]);
  await expect(a.call("files.get", { fileId: one.file.id })).rejects.toMatchObject({ code: "not_found" });
  const { entries } = await a.call("activity.list", { targetId: one.file.id });
  await a.call("activity.undo", { activityId: entries.find((e) => e.action === "files.delete")!.id });
  expect((await a.call("items.get", { itemId: item.id })).values[filesCol.id]).toEqual([two.file.id, one.file.id]);

  await expect(a.call("items.update", { itemId: item.id, values: { [filesCol.id]: [] } })).rejects.toMatchObject({ code: "invalid" });
});

test("a Files cell holds at most 50 files", async () => {
  const { a, filesCol, item } = await setup();
  await db.update(items).set({ values: { [filesCol.id]: Array.from({ length: 50 }, () => randomUUID()) } }).where(eq(items.id, item.id));
  await expect(a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "51.txt", contentBase64: b64("x") }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/at most 50 files/) });
});

test("files.upload checks its content and its target", async () => {
  const { a, ws, board, item, doc } = await setup();
  const status = board.columns.find((c) => c.type === "status" && c.scope === "item")!;
  await expect(a.call("files.upload", { workspaceId: ws.id, name: "x", contentBase64: "not base64!" }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/not valid base64/) });
  await expect(a.call("files.upload", { workspaceId: ws.id, name: "big.bin", contentBase64: Buffer.alloc(3 * 1024 * 1024 + 1).toString("base64") }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/at most 3 MB/) });
  await expect(a.call("files.upload", { itemId: item.id, columnId: status.id, name: "x", contentBase64: b64("x") }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/not a Files column/) });
  await expect(a.call("files.upload", { itemId: item.id, name: "x", contentBase64: b64("x") })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("files.upload", { docId: doc.id, folderId: doc.folderId!, name: "x", contentBase64: b64("x") }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/one place/) });
  expect((await a.call("files.upload", { workspaceId: ws.id, name: "../../etc/passwd", contentBase64: b64("x") })).file.name).toBe(".._.._etc_passwd");
});

test("files.create records bytes the web app stored, and only the web app may call it", async () => {
  const { a, ws } = await setup();
  const fileId = randomUUID();
  await testStorage.put(fileKey(fileId), new TextEncoder().encode("from the route"), 14);
  await expect(a.call("files.create", { fileId, workspaceId: ws.id, name: "r.txt", size: 14 })).rejects.toMatchObject({ code: "forbidden" });
  const out = await a.via("ui").call("files.create", { fileId, workspaceId: ws.id, name: "r.txt", mime: "text/plain", size: 14 });
  expect(out.file).toMatchObject({ id: fileId, name: "r.txt", size: 14, mime: "text/plain" });
  expect(await read(fileId)).toBe("from the route");
});

test("members can upload; folders.get lists subfolders, docs and files", async () => {
  const { a, ws, folder, doc } = await setup();
  const mate = await addMember(a.accountId);
  await mate.call("files.upload", { folderId: folder.id, name: "m.txt", contentBase64: b64("m") });
  const sub = await a.call("folders.create", { workspaceId: ws.id, name: "Q1", parentId: folder.id });
  expect(await mate.call("folders.get", { folderId: folder.id })).toMatchObject({
    folder: { id: folder.id }, path: [{ id: folder.id, name: "Plans" }], folders: [{ id: sub.id }], docs: [{ id: doc.id }], files: [{ name: "m.txt" }],
  });
});

test("files in a deleted folder are gone with it; another account's ids are not found", async () => {
  const { a, ws, folder, item, filesCol } = await setup();
  const f = await a.call("files.upload", { folderId: folder.id, name: "f.txt", contentBase64: b64("f") });
  const b = await createTestAccount();
  await expect(b.call("files.get", { fileId: f.file.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("files.delete", { fileId: f.file.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("files.list", { folderId: folder.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("files.upload", { workspaceId: ws.id, name: "x", contentBase64: b64("x") })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "x", contentBase64: b64("x") })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("folders.get", { folderId: folder.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.via("ui").call("files.create", { fileId: randomUUID(), workspaceId: ws.id, name: "x", size: 1 })).rejects.toMatchObject({ code: "not_found" });
  await a.call("folders.delete", { folderId: folder.id, recursive: true });
  await expect(a.call("files.get", { fileId: f.file.id })).rejects.toMatchObject({ code: "not_found" });
});

const undoDelete = async (a: Awaited<ReturnType<typeof setup>>["a"], fileId: string) => {
  const { entries } = await a.call("activity.list", { targetId: fileId });
  return a.call("activity.undo", { activityId: entries.find((e) => e.action === "files.delete")!.id });
};

test("undoing a file delete after its folder is gone puts the file at the workspace root", async () => {
  const { a, ws, folder } = await setup();
  const f = await a.call("files.upload", { folderId: folder.id, name: "f.txt", contentBase64: b64("f") });
  await a.call("files.delete", { fileId: f.file.id });
  await a.call("folders.delete", { folderId: folder.id, recursive: true });
  await undoDelete(a, f.file.id);
  expect(await a.call("files.get", { fileId: f.file.id })).toMatchObject({ folderId: null, workspaceId: ws.id });
  expect((await a.call("files.list", { workspaceId: ws.id })).files.map((x) => x.id)).toEqual([f.file.id]);
});

test("undoing a file delete fails while its doc is gone, and works once the doc is back", async () => {
  const { a, doc } = await setup();
  const f = await a.call("files.upload", { docId: doc.id, name: "d.txt", contentBase64: b64("d") });
  await a.call("files.delete", { fileId: f.file.id });
  await a.call("docs.delete", { docId: doc.id });
  await expect(undoDelete(a, f.file.id)).rejects.toMatchObject({ code: "conflict" });
  await expect(a.call("files.get", { fileId: f.file.id })).rejects.toMatchObject({ code: "not_found" });
  const { entries } = await a.call("activity.list", { targetId: doc.id });
  await a.call("activity.undo", { activityId: entries.find((e) => e.action === "docs.delete")!.id });
  await undoDelete(a, f.file.id);
  expect(await a.call("files.get", { fileId: f.file.id })).toMatchObject({ docId: doc.id });
});

test("undoing a file delete fails while its item is gone", async () => {
  const { a, item, filesCol } = await setup();
  const f = await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "i.txt", contentBase64: b64("i") });
  await a.call("files.delete", { fileId: f.file.id });
  await a.call("items.delete", { itemId: item.id });
  await expect(undoDelete(a, f.file.id)).rejects.toMatchObject({ code: "conflict" });
  const [row] = await db.select().from(items).where(eq(items.id, item.id));
  expect(row!.values[filesCol.id]).toBeUndefined();
});

test("undoing a file delete fails while its Files cell is full, and restores nothing", async () => {
  const { a, item, filesCol } = await setup();
  const f = await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "i.txt", contentBase64: b64("i") });
  await a.call("files.delete", { fileId: f.file.id });
  const full = Array.from({ length: 50 }, () => randomUUID());
  await db.update(items).set({ values: { [filesCol.id]: full } }).where(eq(items.id, item.id));
  await expect(undoDelete(a, f.file.id)).rejects.toMatchObject({ code: "conflict" });
  await expect(a.call("files.get", { fileId: f.file.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await a.call("items.get", { itemId: item.id })).values[filesCol.id]).toEqual(full);
});

test("files.create refuses a fileId with no stored bytes", async () => {
  const { a, ws } = await setup();
  await expect(a.via("ui").call("files.create", { fileId: randomUUID(), workspaceId: ws.id, name: "r.txt", size: 3 }))
    .rejects.toMatchObject({ code: "invalid", message: "Upload the file first" });
});

test("files.create checks the stored bytes without opening them (no stream left open)", async () => {
  const { a, ws } = await setup();
  const fileId = randomUUID();
  await testStorage.put(fileKey(fileId), new TextEncoder().encode("abc"), 3);
  const get = vi.spyOn(testStorage, "get");
  try {
    await a.via("ui").call("files.create", { fileId, workspaceId: ws.id, name: "r.txt", size: 3 });
    expect(get).not.toHaveBeenCalled();
  } finally {
    get.mockRestore();
  }
});

test("files.list for a workspace leaves out files in a deleted folder", async () => {
  const { a, ws, folder } = await setup();
  await a.call("files.upload", { workspaceId: ws.id, name: "root.txt", contentBase64: b64("r") });
  await a.call("files.upload", { folderId: folder.id, name: "gone.txt", contentBase64: b64("g") });
  await db.update(folders).set({ deletedAt: new Date() }).where(eq(folders.id, folder.id));
  expect((await a.call("files.list", { workspaceId: ws.id })).files.map((f) => f.name)).toEqual(["root.txt"]);
});

test("an upload for an update is a draft on the item, outside any Files cell", async () => {
  const { a, item, filesCol } = await setup();
  const up = await a.call("files.upload", { itemId: item.id, forUpdate: true, name: "shot.png", contentBase64: b64("png") });
  expect(up).toMatchObject({ item: null, file: { itemId: item.id, columnId: null, commentId: null, docId: null, folderId: null, uploadedBy: a.userId, mime: "image/png" } });
  expect((await a.call("items.get", { itemId: item.id })).values[filesCol.id]).toBeUndefined();
  // The board's file list (its Files cells) leaves out drafts and update files.
  expect((await a.call("files.list", { boardId: item.boardId })).files.map((f) => f.id)).not.toContain(up.file.id);
  await a.call("comments.create", { itemId: item.id, body: "", fileIds: [up.file.id] });
  expect((await a.call("files.list", { boardId: item.boardId })).files.map((f) => f.id)).not.toContain(up.file.id);
  const fileId = randomUUID();
  await testStorage.put(fileKey(fileId), new TextEncoder().encode("abc"), 3);
  const created = await a.via("ui").call("files.create", { fileId, itemId: item.id, forUpdate: true, name: "r.txt", size: 3 });
  expect(created.file).toMatchObject({ id: fileId, itemId: item.id, columnId: null, commentId: null });
  // A draft is deleted with files.delete (the chip's ✕ before posting).
  await a.call("files.delete", { fileId });
  await expect(a.call("files.get", { fileId })).rejects.toMatchObject({ code: "not_found" });
});

test("forUpdate needs an item and no column; an item without forUpdate still needs a Files column", async () => {
  const { a, ws, item, filesCol } = await setup();
  await expect(a.call("files.upload", { workspaceId: ws.id, forUpdate: true, name: "x", contentBase64: b64("x") })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("files.upload", { itemId: item.id, columnId: filesCol.id, forUpdate: true, name: "x", contentBase64: b64("x") })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("files.upload", { itemId: item.id, forUpdate: false, name: "x", contentBase64: b64("x") })).rejects.toMatchObject({ code: "invalid" });
  await a.call("items.delete", { itemId: item.id });
  await expect(a.call("files.upload", { itemId: item.id, forUpdate: true, name: "x", contentBase64: b64("x") })).rejects.toMatchObject({ code: "not_found" });
});

test("files.list for an item returns its Files cell and update files, newest first, and leaves out drafts", async () => {
  const { a, item, filesCol } = await setup();
  const cell = (await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "cell.txt", contentBase64: b64("c") })).file;
  const attached = (await a.call("files.upload", { itemId: item.id, forUpdate: true, name: "update.png", contentBase64: b64("u") })).file;
  const posted = await a.call("comments.create", { itemId: item.id, body: "see", fileIds: [attached.id] });
  await a.call("files.upload", { itemId: item.id, forUpdate: true, name: "draft.png", contentBase64: b64("d") });
  const { files: listed } = await a.call("files.list", { itemId: item.id });
  expect(listed.map((f) => [f.name, f.columnId, f.commentId])).toEqual([
    ["update.png", null, posted.id],
    ["cell.txt", filesCol.id, null],
  ]);
  const b = await createTestAccount();
  await expect(b.call("files.list", { itemId: item.id })).rejects.toMatchObject({ code: "not_found" });
});

test("a file on a posted update can't be deleted", async () => {
  const { a, item } = await setup();
  const f = (await a.call("files.upload", { itemId: item.id, forUpdate: true, name: "a.png", contentBase64: b64("a") })).file;
  await a.call("comments.create", { itemId: item.id, body: "", fileIds: [f.id] });
  await expect(a.call("files.delete", { fileId: f.id })).rejects.toMatchObject({ code: "invalid", message: "Files on a posted update can't be removed yet." });
  expect(await a.call("files.get", { fileId: f.id })).toMatchObject({ id: f.id });
});

test("maintenance soft-deletes drafts older than 24 hours, and nothing else", async () => {
  const { a, item, filesCol } = await setup();
  const up = (input: Record<string, unknown>, name: string) =>
    a.call("files.upload", { ...input, name, contentBase64: b64(name) } as never).then((r) => (r as { file: { id: string } }).file);
  const oldDraft = await up({ itemId: item.id, forUpdate: true }, "old-draft.png");
  const newDraft = await up({ itemId: item.id, forUpdate: true }, "new-draft.png");
  const oldPosted = await up({ itemId: item.id, forUpdate: true }, "old-posted.png");
  await a.call("comments.create", { itemId: item.id, body: "", fileIds: [oldPosted.id] });
  const oldCell = await up({ itemId: item.id, columnId: filesCol.id }, "old-cell.txt");
  const dayAgo = new Date(Date.now() - 25 * 3_600_000);
  await db.update(files).set({ createdAt: dayAgo }).where(inArray(files.id, [oldDraft.id, oldPosted.id, oldCell.id]));
  await db.update(files).set({ draftAt: dayAgo }).where(eq(files.id, oldDraft.id));
  await runJobs({ db, bus }, { accountId: a.accountId, limit: 5, deadlineMs: 5_000 });
  const rows = await db.select({ id: files.id, deletedAt: files.deletedAt }).from(files).where(inArray(files.id, [oldDraft.id, newDraft.id, oldPosted.id, oldCell.id]));
  const gone = new Set(rows.filter((r) => r.deletedAt).map((r) => r.id));
  expect(gone).toEqual(new Set([oldDraft.id]));
});

test("a file items.moveToBoard left without a column is neither cleaned up nor attachable", async () => {
  const { a, ws, item, filesCol } = await setup();
  const bare = await a.call("boards.create", { workspaceId: ws.id, name: "Archive" });
  const f = (await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "brief.txt", contentBase64: b64("hi") })).file;
  await a.call("items.moveToBoard", { itemId: item.id, boardId: bare.id });
  expect(await a.call("files.get", { fileId: f.id })).toMatchObject({ itemId: item.id, columnId: null, commentId: null });
  expect((await a.call("files.list", { itemId: item.id })).files.map((x) => x.id)).toEqual([f.id]);
  await db.update(files).set({ createdAt: new Date(Date.now() - 48 * 3_600_000) }).where(eq(files.id, f.id));
  await runJobs({ db, bus }, { accountId: a.accountId, limit: 5, deadlineMs: 5_000 });
  expect(await a.call("files.get", { fileId: f.id })).toMatchObject({ id: f.id });
  await expect(a.call("comments.create", { itemId: item.id, body: "x", fileIds: [f.id] })).rejects.toMatchObject({ code: "invalid" });
  expect(await a.call("files.get", { fileId: f.id })).toMatchObject({ commentId: null });
});
