// packages/core/test/team-export.test.ts
import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { automations } from "../src/db/schema/automations.ts";
import { forms } from "../src/db/schema/forms.ts";
import { EXPORT_KINDS } from "../src/actions/export.ts";
import { addMember, createTestAccount, db, type TestAccount } from "./helpers.ts";

async function filled() {
  const acct = (await createTestAccount()).via("ui");
  const ws = await acct.call("workspaces.create", { name: "Studio" });
  const folder = await acct.call("folders.create", { workspaceId: ws.id, name: "Clients" });
  const board = await acct.call("boards.create", { workspaceId: ws.id, name: "Launch", folderId: folder.id });
  const doc = await acct.call("docs.create", { workspaceId: ws.id, folderId: folder.id, title: "Notes", body: "Hello" });
  const item = await acct.call("items.create", { boardId: board.id, name: "Write the post" });
  await acct.call("comments.create", { itemId: item.id, body: "First draft is in" });
  await acct.call("files.upload", { itemId: item.id, forUpdate: true, name: "draft.txt", contentBase64: Buffer.from("not posted").toString("base64") });
  const docFile = await acct.call("files.upload", { docId: doc.id, name: "logo.txt", contentBase64: Buffer.from("logo").toString("base64") });
  const form = await acct.call("forms.create", { boardId: board.id, title: "Contact" });
  const rule = await acct.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example/x" }],
  });
  return { acct, ws, folder, board, doc, item, docFile, form, rule };
}

/** Every page of one kind. */
async function all(acct: TestAccount, kind: (typeof EXPORT_KINDS)[number], limit?: number) {
  const out: Record<string, unknown>[] = [];
  let after: string | undefined;
  for (let i = 0; i < 50; i++) {
    const page = await acct.call("export.records", { kind, ...(after ? { after } : {}), ...(limit ? { limit } : {}) });
    out.push(...page.records);
    if (!page.next) return out;
    after = page.next;
  }
  throw new Error("the pages never end");
}

test("the manifest lists what the team has, without what was deleted", async () => {
  const { acct, ws, folder, board, doc, docFile } = await filled();
  const gone = await acct.call("boards.create", { workspaceId: ws.id, name: "Old" });
  await acct.call("boards.delete", { boardId: gone.id });
  const m = await acct.call("export.manifest", {});
  expect(m.team).toEqual({ id: acct.accountId, name: "Test Co" });
  expect(m.workspaces).toEqual([{ id: ws.id, name: "Studio" }]);
  expect(m.folders).toEqual([{ id: folder.id, workspaceId: ws.id, parentId: null, name: "Clients" }]);
  expect(m.boards).toEqual([{ id: board.id, workspaceId: ws.id, folderId: folder.id, name: "Launch" }]);
  expect(m.docs).toEqual([{ id: doc.id, workspaceId: ws.id, folderId: folder.id, title: "Notes" }]);
  expect(m.files).toEqual([{ id: docFile.file.id, workspaceId: ws.id, folderId: null, docId: doc.id, boardId: null, name: "logo.txt", size: 4 }]);
  expect(m.filesBytes).toBe(4);
});

test("every kind of record comes back whole, a page at a time", async () => {
  const { acct, board, item } = await filled();
  for (let i = 0; i < 4; i++) await acct.call("items.create", { boardId: board.id, name: `Item ${i}` });
  const items = await all(acct, "items", 2);
  expect(items.map((r) => r.name).sort()).toEqual(["Item 0", "Item 1", "Item 2", "Item 3", "Write the post"]);
  expect(items.find((r) => r.id === item.id)).toMatchObject({ boardId: board.id, parentId: null, values: {}, createdBy: acct.userId });
  const [b] = await all(acct, "boards");
  expect((b!.groups as { name: string }[]).map((g) => g.name)).toEqual(["Tasks"]);
  expect((b!.columns as { title: string }[]).map((c) => c.title)).toContain("Due date");
  expect((await all(acct, "updates")).map((r) => r.body)).toEqual(["First draft is in"]);
  expect((await all(acct, "members"))[0]).toMatchObject({ userId: acct.userId, role: "admin" });
  for (const kind of ["workspaces", "folders", "docs", "automations", "forms", "files"] as const) expect(await all(acct, kind), kind).toHaveLength(1);
  expect(await all(acct, "emails")).toEqual([]);
});

test("what was deleted, and what hangs from it, stays out", async () => {
  const { acct, board, item } = await filled();
  await acct.call("items.delete", { itemId: item.id });
  expect(await all(acct, "items")).toEqual([]);
  expect(await all(acct, "updates")).toEqual([]);
  await acct.call("boards.delete", { boardId: board.id });
  for (const kind of ["boards", "automations", "forms"] as const) expect(await all(acct, kind), kind).toEqual([]);
});

test("no secret is in any record", async () => {
  const { acct, form, rule } = await filled();
  const [f] = await db.select({ token: forms.token }).from(forms).where(and(eq(forms.accountId, acct.accountId), eq(forms.id, form.id)));
  const [a] = await db.select({ secret: automations.webhookSecret }).from(automations).where(eq(automations.id, rule.id));
  expect(f!.token.length).toBeGreaterThan(8);
  expect(a!.secret.length).toBeGreaterThan(8);
  const text = JSON.stringify(await Promise.all(EXPORT_KINDS.map((k) => all(acct, k))));
  expect(text).not.toContain(f!.token);
  expect(text).not.toContain(a!.secret);
  expect(text).not.toMatch(/secret|"token"|storageKey|ipHash/i);
});

test("only admins, only from the web app, and only their own team", async () => {
  const { acct } = await filled();
  const mate = (await addMember(acct.accountId)).via("ui");
  await expect(mate.call("export.manifest", {})).rejects.toMatchObject({ code: "forbidden" });
  await expect(mate.call("export.records", { kind: "items" })).rejects.toMatchObject({ code: "forbidden" });
  await expect(acct.via("mcp").call("export.manifest", {})).rejects.toMatchObject({ code: "forbidden" });
  const other = (await createTestAccount()).via("ui");
  const m = await other.call("export.manifest", {});
  expect([m.workspaces, m.folders, m.boards, m.docs, m.files, m.filesBytes]).toEqual([[], [], [], [], [], 0]);
  for (const kind of EXPORT_KINDS) if (kind !== "members") expect(await all(other, kind), kind).toEqual([]);
  expect(await all(other, "members")).toHaveLength(1);
});
