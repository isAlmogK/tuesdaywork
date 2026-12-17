import { expect, test } from "vitest";
import { createTestAccount } from "./helpers.ts";

test("workspaces.get lists the root's boards, every folder with its path, boards and docs, root docs by title and root files", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops", icon: "rocket", color: "violet" });
  const plans = await a.call("folders.create", { workspaceId: ws.id, name: "Plans" });
  await a.call("folders.create", { workspaceId: ws.id, name: "Inside", parentId: plans.id });
  const launch = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const hiring = await a.call("boards.create", { workspaceId: ws.id, name: "Hiring" });
  await a.call("boards.update", { boardId: hiring.id, position: launch.position - 1 });
  await a.call("boards.create", { workspaceId: ws.id, name: "Nested", folderId: plans.id });
  const gone = await a.call("boards.create", { workspaceId: ws.id, name: "Gone" });
  await a.call("boards.delete", { boardId: gone.id });
  await a.call("docs.create", { workspaceId: ws.id, title: "Zebra notes" });
  await a.call("docs.create", { workspaceId: ws.id, title: "Alpha brief" });
  await a.call("docs.create", { workspaceId: ws.id, folderId: plans.id, title: "In a folder" });
  await a.call("docs.create", { workspaceId: ws.id, folderId: plans.id, title: "Another in a folder" });
  const goneDoc = await a.call("docs.create", { workspaceId: ws.id, folderId: plans.id, title: "Deleted doc" });
  await a.call("docs.delete", { docId: goneDoc.id });
  const b64 = (text: string) => Buffer.from(text).toString("base64");
  const rootFile = (await a.call("files.upload", { workspaceId: ws.id, name: "logo.txt", contentBase64: b64("root") })).file;
  await a.call("files.upload", { folderId: plans.id, name: "deep.txt", contentBase64: b64("deep") });
  await a.call("items.create", { boardId: launch.id, name: "Ship" });

  const got = await a.call("workspaces.get", { workspaceId: ws.id });
  expect(got.workspace).toMatchObject({ id: ws.id, name: "Ops", icon: "rocket", color: "violet" });
  expect(got.boards.map((b) => b.name)).toEqual(["Hiring", "Launch"]);
  expect(got.boards[1]).toMatchObject({ itemCount: 1, overdue: 0, status: expect.objectContaining({ none: 1 }) });
  expect(got.folders.map((f) => [f.path.join(" / "), f.name, f.boards.map((b) => b.name), f.docs.map((d) => d.title)])).toEqual([
    ["", "Plans", ["Nested"], ["Another in a folder", "In a folder"]],
    ["Plans", "Inside", [], []],
  ]);
  expect(got.docs.map((d) => d.title)).toEqual(["Alpha brief", "Zebra notes"]);
  expect(got.files.map((f) => f.id)).toEqual([rootFile.id]);
});

test("an empty workspace has empty lists", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Empty" });
  expect(await a.call("workspaces.get", { workspaceId: ws.id })).toMatchObject({ boards: [], folders: [], docs: [], files: [] });
});

test("cross-account: another account's workspace is not found", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ours" });
  const b = await createTestAccount();
  await expect(b.call("workspaces.get", { workspaceId: ws.id })).rejects.toMatchObject({ code: "not_found" });
});

test("folders come in tree order (siblings by position); a deleted folder and what's in it are left out", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const b = await a.call("folders.create", { workspaceId: ws.id, name: "B" });
  const aFolder = await a.call("folders.create", { workspaceId: ws.id, name: "A" });
  await a.call("folders.update", { folderId: aFolder.id, position: b.position - 1 });
  await a.call("folders.create", { workspaceId: ws.id, name: "A1", parentId: aFolder.id });
  const gone = await a.call("folders.create", { workspaceId: ws.id, name: "Gone" });
  await a.call("folders.create", { workspaceId: ws.id, name: "Gone child", parentId: gone.id });
  await a.call("folders.delete", { folderId: gone.id, recursive: true });
  const got = await a.call("workspaces.get", { workspaceId: ws.id });
  expect(got.folders.map((f) => [...f.path, f.name].join("/"))).toEqual(["A", "A/A1", "B"]);
});
