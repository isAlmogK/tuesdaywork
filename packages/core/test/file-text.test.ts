import { eq } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { files, removedFiles } from "../src/db/schema/docs.ts";
import { purgeFiles } from "../src/plans/delete-team.ts";
import { openFile } from "../src/storage/open-file.ts";
import { fileKey } from "../src/storage/storage.ts";
import { addMember, bus, createTestAccount, db, type TestAccount, testStorage } from "./helpers.ts";

const b64 = (s: string | Uint8Array) => Buffer.from(s as string).toString("base64");
const deps = { db, bus, storage: testStorage };

async function setup(name = "plan.md", content: string | Uint8Array = "# Plan\n") {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const { file } = await a.call("files.upload", { workspaceId: ws.id, name, contentBase64: b64(content) });
  return { a, ws, file };
}
const text = async (a: TestAccount, fileId: string) => (await a.call("files.getText", { fileId })).text;
const keyOf = async (fileId: string) => (await db.select({ key: files.storageKey }).from(files).where(eq(files.id, fileId)))[0]!.key;
const saves = async (a: TestAccount, fileId: string) =>
  (await a.call("activity.list", { targetId: fileId })).entries.filter((e) => e.action === "files.updateText");
const undo = (a: TestAccount, activityId: string) => a.call("activity.undo", { activityId });

test("a Markdown file's text can be read, saved in place and read again", async () => {
  const { a, file } = await setup();
  expect(file.updatedAt).toBe(file.createdAt);
  expect(await a.call("files.getText", { fileId: file.id })).toEqual({ file, text: "# Plan\n", truncated: false, editable: true });
  const mate = await addMember(a.accountId);
  const saved = await mate.call("files.updateText", { fileId: file.id, text: "# Plan ✓\n", expectedUpdatedAt: file.updatedAt });
  expect(saved).toEqual({ ...file, size: 11, updatedAt: saved.updatedAt });
  expect(saved.updatedAt > file.updatedAt).toBe(true);
  expect(await text(a, file.id)).toBe("# Plan ✓\n");
});

test("a save with an old expectedUpdatedAt is a conflict; without one it overwrites", async () => {
  const { a, file } = await setup();
  await a.call("files.updateText", { fileId: file.id, text: "theirs", expectedUpdatedAt: file.updatedAt });
  await expect(a.call("files.updateText", { fileId: file.id, text: "mine", expectedUpdatedAt: file.updatedAt })).rejects.toMatchObject({ code: "conflict" });
  expect(await text(a, file.id)).toBe("theirs");
  await a.call("files.updateText", { fileId: file.id, text: "mine" });
  expect(await text(a, file.id)).toBe("mine");
});

test("of two saves at once with the same expectedUpdatedAt, one is a conflict", async () => {
  const { a, file } = await setup();
  const out = await Promise.allSettled(["one", "two"].map((t) => a.call("files.updateText", { fileId: file.id, text: t, expectedUpdatedAt: file.updatedAt })));
  expect(out.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(await text(a, file.id)).toBe(out[0]!.status === "fulfilled" ? "one" : "two");
});

test("a save whose bytes can't be stored leaves the file as it was", async () => {
  const { a, file } = await setup();
  const put = vi.spyOn(testStorage, "put").mockRejectedValueOnce(new Error("storage is down"));
  await expect(a.call("files.updateText", { fileId: file.id, text: "new" })).rejects.toThrow();
  put.mockRestore();
  expect(await a.call("files.getText", { fileId: file.id })).toMatchObject({ file, text: "# Plan\n" });
});

test("only Markdown can be saved, and only text can be read", async () => {
  const { a, ws, file } = await setup();
  const up = async (name: string, content: string | Uint8Array) => (await a.call("files.upload", { workspaceId: ws.id, name, contentBase64: b64(content) })).file.id;
  const csv = await up("a.csv", "a,b\n1,2");
  expect(await a.call("files.getText", { fileId: csv })).toMatchObject({ text: "a,b\n1,2", editable: false });
  await expect(a.call("files.updateText", { fileId: csv, text: "x" })).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("Markdown") });
  await expect(a.call("files.getText", { fileId: await up("a.png", "png") })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("files.getText", { fileId: await up("a.txt", new Uint8Array([0x50, 0, 0, 1])) })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("files.updateText", { fileId: file.id, text: "" })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("files.updateText", { fileId: file.id, text: "x".repeat(200_001) })).rejects.toMatchObject({ code: "invalid" });
});

test("Markdown that is too long, or isn't UTF-8, is read-only", async () => {
  const long = await setup("long.md", "x".repeat(200_001));
  expect(await long.a.call("files.getText", { fileId: long.file.id })).toMatchObject({ truncated: false, editable: false });
  await expect(long.a.call("files.updateText", { fileId: long.file.id, text: "short" })).rejects.toMatchObject({ code: "invalid" });
  const latin = await setup("latin.md", new Uint8Array([0x63, 0x61, 0x66, 0xe9]));
  expect(await latin.a.call("files.getText", { fileId: latin.file.id })).toMatchObject({ text: "café", editable: false });
  await expect(latin.a.call("files.updateText", { fileId: latin.file.id, text: "cafe" })).rejects.toMatchObject({ code: "invalid" });
  const huge = await setup("huge.txt", "x".repeat(1024 * 1024 + 5));
  const read = await huge.a.call("files.getText", { fileId: huge.file.id });
  expect([read.text.length, read.truncated]).toEqual([1024 * 1024, true]);
});

test("a file on a posted update is read-only", async () => {
  const { a, ws } = await setup();
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const item = await a.call("items.create", { boardId: board.id, name: "Write brief" });
  const { file } = await a.call("files.upload", { itemId: item.id, forUpdate: true, name: "u.md", contentBase64: b64("said") });
  await a.call("comments.create", { itemId: item.id, body: "Here", fileIds: [file.id] });
  expect(await a.call("files.getText", { fileId: file.id })).toMatchObject({ text: "said", editable: false });
  await expect(a.call("files.updateText", { fileId: file.id, text: "changed" })).rejects.toMatchObject({ code: "invalid" });
});

test("another account's file, and a deleted one, are not found", async () => {
  const { a, file } = await setup();
  const b = await createTestAccount();
  const who = { accountId: b.accountId, actor: b.actor };
  await expect(b.call("files.getText", { fileId: file.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("files.updateText", { fileId: file.id, text: "x" })).rejects.toMatchObject({ code: "not_found" });
  await expect(openFile(deps, who, file.id)).rejects.toMatchObject({ code: "not_found" });
  await a.call("files.delete", { fileId: file.id });
  await expect(a.call("files.updateText", { fileId: file.id, text: "x" })).rejects.toMatchObject({ code: "not_found" });
});

test("undo puts the previous text back, one save at a time", async () => {
  const { a, file } = await setup();
  await a.call("files.updateText", { fileId: file.id, text: "second" });
  const two = await a.call("files.updateText", { fileId: file.id, text: "third!" });
  const [last, first] = await saves(a, file.id);
  // The file changed again after the first save, so that one can't be undone yet.
  await expect(undo(a, first!.id)).rejects.toMatchObject({ code: "conflict" });
  await undo(a, last!.id);
  const back = await a.call("files.getText", { fileId: file.id });
  expect(back).toMatchObject({ text: "second", file: { size: 6 } });
  // Someone who had the file open can't save over the undo unnoticed.
  expect(back.file.updatedAt > two.updatedAt).toBe(true);
  await undo(a, first!.id);
  expect(await a.call("files.getText", { fileId: file.id })).toMatchObject({ text: "# Plan\n", file: { size: 7 } });
});

test("the activity log never shows a storage key", async () => {
  const { a, file } = await setup();
  await a.call("files.updateText", { fileId: file.id, text: "second" });
  const [entry] = await saves(a, file.id);
  expect(entry).toMatchObject({ before: { size: 7 }, after: { size: 6, name: "plan.md" } });
  expect(JSON.stringify(entry)).not.toContain("files/");
});

test("openFile gives the key of the current bytes", async () => {
  const { a, file } = await setup();
  const who = { accountId: a.accountId, actor: a.actor };
  expect(await openFile(deps, who, file.id)).toEqual({ file, storageKey: fileKey(file.id) });
  const saved = await a.call("files.updateText", { fileId: file.id, text: "second" });
  const open = await openFile(deps, who, file.id);
  expect(open.file).toEqual(saved);
  expect(open.storageKey).not.toBe(fileKey(file.id));
  expect(await new Response(await testStorage.get(open.storageKey)).text()).toBe("second");
});

test("replaced bytes are deleted 30 days later; the current ones stay, also after an undo", async () => {
  const { a, file } = await setup();
  const original = await keyOf(file.id);
  await a.call("files.updateText", { fileId: file.id, text: "second" });
  const second = await keyOf(file.id);
  const now = new Date();
  await purgeFiles({ db, storage: testStorage }, { now, limit: 1000 });
  expect(await testStorage.exists(original)).toBe(true);

  await undo(a, (await saves(a, file.id))[0]!.id);
  expect(await keyOf(file.id)).toBe(original);
  const past = new Date(now.getTime() - 31 * 86_400_000);
  for (const key of [original, second]) await db.update(removedFiles).set({ removedAt: past }).where(eq(removedFiles.storageKey, key));
  await purgeFiles({ db, storage: testStorage }, { now, limit: 1000 });
  expect([await testStorage.exists(original), await testStorage.exists(second)]).toEqual([true, false]);
  expect(await text(a, file.id)).toBe("# Plan\n");
});

test("a save can't be undone once its previous bytes are gone", async () => {
  const { a, file } = await setup();
  const original = await keyOf(file.id);
  await a.call("files.updateText", { fileId: file.id, text: "second" });
  await testStorage.delete(original);
  await expect(undo(a, (await saves(a, file.id))[0]!.id)).rejects.toMatchObject({ code: "conflict" });
  expect(await text(a, file.id)).toBe("second");
});

test("a file's byte order mark is kept, and isn't part of its text", async () => {
  const { a, file } = await setup("bom.md", "\uFEFF# Plan\n");
  expect(await text(a, file.id)).toBe("# Plan\n");
  const saved = await a.call("files.updateText", { fileId: file.id, text: "# Plan B\n" });
  expect(saved.size).toBe(12);
  expect(Buffer.from(await new Response(await testStorage.get(await keyOf(file.id))).arrayBuffer()).toString("hex")).toBe(Buffer.from("\uFEFF# Plan B\n").toString("hex"));
  expect(await text(a, file.id)).toBe("# Plan B\n");
});

test("text with a NUL character can't be saved: it could not be read again", async () => {
  const { a, file } = await setup();
  await expect(a.call("files.updateText", { fileId: file.id, text: "a\u0000b" })).rejects.toMatchObject({ code: "invalid" });
  expect(await text(a, file.id)).toBe("# Plan\n");
});

test("a save made before the file was posted on an update can't be undone after it", async () => {
  const { a, ws } = await setup();
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const item = await a.call("items.create", { boardId: board.id, name: "Write brief" });
  const { file } = await a.call("files.upload", { itemId: item.id, forUpdate: true, name: "u.md", contentBase64: b64("draft") });
  await a.call("files.updateText", { fileId: file.id, text: "posted" });
  await a.call("comments.create", { itemId: item.id, body: "Here", fileIds: [file.id] });
  await expect(undo(a, (await saves(a, file.id))[0]!.id)).rejects.toMatchObject({ code: "conflict" });
  expect(await text(a, file.id)).toBe("posted");
});
