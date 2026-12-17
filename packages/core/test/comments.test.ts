import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { notifications } from "../src/db/schema/my-work.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

const b64 = (s: string) => Buffer.from(s).toString("base64");

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const item = await a.call("items.create", { boardId: board.id, name: "Write brief" });
  const draft = async (name = "shot.png", itemId = item.id, by = a) =>
    (await by.call("files.upload", { itemId, forUpdate: true, name, contentBase64: b64(name) })).file;
  return { a, ws, board, item, draft };
}

test("posting an update with files links the drafts to it", async () => {
  const { a, item, draft } = await setup();
  const one = await draft("one.png");
  const two = await draft("two.pdf");
  const posted = await a.call("comments.create", { itemId: item.id, body: "See attached", fileIds: [one.id, two.id] });
  expect(posted.files.map((f) => f.id)).toEqual([one.id, two.id]);
  expect(posted.files[0]).toMatchObject({ itemId: item.id, columnId: null, commentId: posted.id });
  const { comments } = await a.call("comments.list", { itemId: item.id });
  expect(comments).toEqual([expect.objectContaining({ id: posted.id, body: "See attached", files: [
    expect.objectContaining({ id: one.id, name: "one.png", commentId: posted.id }),
    expect.objectContaining({ id: two.id, name: "two.pdf", commentId: posted.id }),
  ] })]);
  const { entries } = await a.call("activity.list", { targetId: item.id });
  expect(entries.find((e) => e.action === "comments.create")!.after).toMatchObject({ commentId: posted.id, fileCount: 2 });
});

test("an update without files has an empty files list; the body may be empty only with files", async () => {
  const { a, item, draft } = await setup();
  const plain = await a.call("comments.create", { itemId: item.id, body: "Just text" });
  expect(plain.files).toEqual([]);
  await expect(a.call("comments.create", { itemId: item.id, body: "" })).rejects.toMatchObject({ code: "invalid" });
  await expect(a.call("comments.create", { itemId: item.id, body: "  ", fileIds: [] })).rejects.toMatchObject({ code: "invalid" });
  const f = await draft();
  const onlyFile = await a.call("comments.create", { itemId: item.id, body: "", fileIds: [f.id] });
  expect(onlyFile).toMatchObject({ body: "", files: [{ id: f.id }] });
  expect((await a.call("comments.list", { itemId: item.id })).comments.map((c) => c.files.length)).toEqual([0, 1]);
});

test("only the poster's own live drafts on the same item can be attached", async () => {
  const { a, board, item, draft } = await setup();
  const other = await a.call("items.create", { boardId: board.id, name: "Other" });
  const mate = await addMember(a.accountId);
  const filesCol = await a.call("columns.create", { boardId: board.id, type: "files", title: "Files" });
  const theirs = await draft("theirs.png", item.id, mate);
  const elsewhere = await draft("elsewhere.png", other.id);
  const deleted = await draft("deleted.png");
  await a.call("files.delete", { fileId: deleted.id });
  const inCell = (await a.call("files.upload", { itemId: item.id, columnId: filesCol.id, name: "cell.txt", contentBase64: b64("c") })).file;
  const posted = await draft("posted.png");
  await a.call("comments.create", { itemId: item.id, body: "first", fileIds: [posted.id] });
  for (const id of [theirs.id, elsewhere.id, deleted.id, inCell.id, posted.id]) {
    await expect(a.call("comments.create", { itemId: item.id, body: "x", fileIds: [id] })).rejects.toMatchObject({ code: "invalid" });
  }
  // A rejected post links nothing.
  const ok = await draft("ok.png");
  await expect(a.call("comments.create", { itemId: item.id, body: "x", fileIds: [ok.id, theirs.id] })).rejects.toMatchObject({ code: "invalid" });
  expect(await a.call("files.get", { fileId: ok.id })).toMatchObject({ commentId: null });
});

test("an update holds at most 10 files", async () => {
  const { a, item, draft } = await setup();
  const ids: string[] = [];
  for (let i = 0; i < 11; i++) ids.push((await draft(`f${i}.txt`)).id);
  await expect(a.call("comments.create", { itemId: item.id, body: "many", fileIds: ids })).rejects.toMatchObject({ code: "invalid" });
  expect((await a.call("comments.create", { itemId: item.id, body: "ten", fileIds: ids.slice(0, 10) })).files).toHaveLength(10);
});

test("an update with files and no text notifies as 'attached N files'", async () => {
  const { a, item, draft } = await setup();
  const mate = await addMember(a.accountId);
  const one = await draft("one.png");
  await a.call("comments.create", { itemId: item.id, body: "", mentions: [mate.userId], fileIds: [one.id] });
  const two = [await draft("a.png"), await draft("b.png")];
  await a.call("comments.create", { itemId: item.id, body: "", mentions: [mate.userId], fileIds: two.map((f) => f.id) });
  const rows = await db.select().from(notifications).where(eq(notifications.userId, mate.userId));
  expect(rows.map((r) => r.summary).sort()).toEqual(["attached 1 file", "attached 2 files"]);
});

test("cross-account: another account's item is not found and its drafts can't be attached", async () => {
  const { a, item, draft } = await setup();
  const f = await draft();
  const b = await createTestAccount();
  const bws = await b.call("workspaces.create", { name: "B" });
  const bboard = await b.call("boards.create", { workspaceId: bws.id, name: "B" });
  const bitem = await b.call("items.create", { boardId: bboard.id, name: "B item" });
  await expect(b.call("comments.create", { itemId: item.id, body: "x", fileIds: [f.id] })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("comments.create", { itemId: bitem.id, body: "x", fileIds: [f.id] })).rejects.toMatchObject({ code: "invalid" });
  await expect(b.call("files.upload", { itemId: item.id, forUpdate: true, name: "x", contentBase64: b64("x") })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("comments.list", { itemId: item.id })).rejects.toMatchObject({ code: "not_found" });
  expect(await a.call("files.get", { fileId: f.id })).toMatchObject({ commentId: null });
});
