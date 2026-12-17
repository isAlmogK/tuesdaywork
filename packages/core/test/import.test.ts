import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { importRunLimits } from "../src/actions/import.ts";
import { user } from "../src/db/schema/auth.ts";
import { importJobs } from "../src/db/schema/docs.ts";
import type { BoardDescriptionInput } from "../src/import/description.ts";
import { importKey } from "../src/storage/storage.ts";
import { addMember, createTestAccount, db, type TestAccount, testStorage } from "./helpers.ts";

const fixture = async (name: string) => new Uint8Array(await readFile(new URL(`./fixtures/${name}`, import.meta.url)));

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  return { a, ws, me: `${a.userId}@test.local` };
}

function description(workspaceId: string, ownerEmail: string): BoardDescriptionInput {
  return {
    workspaceId,
    name: "Launch",
    columns: [
      { title: "Status", type: "status", labels: [{ name: "Working on it", color: "orange" }, { name: "Done", color: "green" }, { name: "Stuck", color: "red" }] },
      { title: "Owner", type: "people" },
      { title: "Due", type: "date" },
      { title: "Budget", type: "numbers" },
    ],
    subitemColumns: [{ title: "Status", type: "status" }],
    groups: [{ name: "Todo" }, { name: "Later" }],
    items: [
      { group: "Todo", name: "Write brief", values: { Status: "working on it", Owner: [ownerEmail, "ghost@example.com"], Due: "2026-11-20", Budget: "1,200" }, subitems: [{ name: "Outline", values: { Status: "Done" } }] },
      { group: "Todo", name: "Book venue", values: { Status: "Stuck" } },
      { group: "Later", name: "Send invites", values: {} },
    ],
  };
}

async function upload(a: TestAccount, bytes: Uint8Array, fileName: string) {
  const uploadId = randomUUID();
  await testStorage.put(importKey(uploadId), bytes, bytes.length);
  await a.via("ui").call("import.upload", { uploadId, fileName, size: bytes.length });
  return uploadId;
}

test("an agent's description is checked and previewed; nothing is created yet", async () => {
  const { a, ws, me } = await setup();
  const p = await a.call("import.start", { description: description(ws.id, me) });
  expect(p).toMatchObject({ status: "previewed", source: "description", board: { name: "Launch", workspaceId: ws.id }, counts: { items: 3, subitems: 1, rows: 4 }, unmatchedPeople: ["ghost@example.com"] });
  expect(p.groups).toEqual([{ name: "Todo", items: 2 }, { name: "Later", items: 1 }]);
  expect(p.columns.map((c) => [c.scope, c.title, c.type])).toEqual([
    ["item", "Status", "status"], ["item", "Owner", "people"], ["item", "Due", "date"], ["item", "Budget", "numbers"], ["subitem", "Status", "status"],
  ]);
  expect(p.notes).toEqual(['The labels of "Status" were taken from its values.']);
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards).toEqual([]);
  expect(await a.call("import.status", { jobId: p.jobId })).toMatchObject({ status: "previewed", boardId: null, progress: { done: 0, total: 4 }, expired: false });
});

test("every problem comes back at once with its path", async () => {
  const { a, ws, me } = await setup();
  const bad = description(ws.id, me);
  bad.items![1]!.values = { Status: "Blocked", Nope: 1 };
  bad.items![2]!.group = "Someday";
  const err = await a.call("import.start", { description: bad }).catch((e: unknown) => e) as { code: string; message: string; details: { problems: unknown[] } };
  expect(err.code).toBe("invalid");
  expect(err.details.problems).toEqual([
    { path: "items[1].values.Status", message: '"Blocked" is not one of Working on it, Done, Stuck' },
    { path: "items[1].values.Nope", message: 'There is no column "Nope"' },
    { path: "items[2].group", message: '"Someday" is not one of the groups: Todo, Later' },
  ]);
  expect(err.message).toBe([
    "The board description has 3 problems. Fix them and call import.start again.",
    '- items[1].values.Status: "Blocked" is not one of Working on it, Done, Stuck',
    '- items[1].values.Nope: There is no column "Nope"',
    '- items[2].group: "Someday" is not one of the groups: Todo, Later',
  ].join("\n"));
});

test("limits are checked: 20,000 rows", async () => {
  const { a, ws } = await setup();
  const items = Array.from({ length: 20_001 }, (_, i) => ({ group: "G", name: `Row ${i}` }));
  await expect(a.call("import.start", { description: { workspaceId: ws.id, name: "Big", groups: [{ name: "G" }], items } }))
    .rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/at most 20,000 rows/) });
});

test("an uploaded CSV is parsed into a preview, and can be previewed again with another name", async () => {
  const { a, ws } = await setup();
  const uploadId = await upload(a, await fixture("plain.csv"), "plain.csv");
  const p = await a.call("import.start", { uploadId, workspaceId: ws.id });
  expect(p).toMatchObject({ jobId: uploadId, source: "file", board: { name: "plain" }, groups: [{ name: "Items", items: 3 }], counts: { items: 3, subitems: 0, rows: 3 }, unmatchedPeople: ["dana@example.com", "sam@example.com"] });
  expect(p.columns.map((c) => c.type)).toEqual(["people", "status", "date", "numbers", "link", "text"]);
  expect((await a.call("import.start", { uploadId, workspaceId: ws.id, name: "Roadmap" })).board.name).toBe("Roadmap");
});

test("a monday export is recognised", async () => {
  const { a, ws } = await setup();
  const uploadId = await upload(a, await fixture("monday-export.xlsx"), "monday-export.xlsx");
  const p = await a.call("import.start", { uploadId, workspaceId: ws.id });
  expect(p).toMatchObject({ board: { name: "Marketing Launch" }, groups: [{ name: "This week", items: 2 }, { name: "Next week", items: 2 }], counts: { items: 4, subitems: 3, rows: 7 } });
});

test("bad files and bad uploads are invalid", async () => {
  const { a, ws } = await setup();
  const corrupt = await upload(a, Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]), "broken.xlsx");
  await expect(a.call("import.start", { uploadId: corrupt, workspaceId: ws.id })).rejects.toMatchObject({ code: "invalid", message: "The file isn't a readable .xlsx workbook" });
  await expect(a.via("ui").call("import.upload", { uploadId: randomUUID(), fileName: "notes.txt", size: 3 })).rejects.toMatchObject({ code: "invalid", message: "Upload an .xlsx or .csv file" });
  const csv = await upload(a, await fixture("plain.csv"), "plain.csv");
  await expect(a.call("import.start", { uploadId: csv })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/workspace/) });
  await expect(a.call("import.upload", { uploadId: randomUUID(), fileName: "a.csv", size: 3 })).rejects.toMatchObject({ code: "forbidden" });
});

test("import.upload needs the stored bytes, and records an uploadId only once", async () => {
  const { a } = await setup();
  await expect(a.via("ui").call("import.upload", { uploadId: randomUUID(), fileName: "a.csv", size: 3 }))
    .rejects.toMatchObject({ code: "invalid", message: "Upload the file first" });
  const uploadId = await upload(a, new TextEncoder().encode("a,b"), "a.csv");
  await expect(a.via("ui").call("import.upload", { uploadId, fileName: "a.csv", size: 3 }))
    .rejects.toMatchObject({ code: "invalid", message: "This upload was already recorded" });
  const other = await createTestAccount();
  await expect(other.via("ui").call("import.upload", { uploadId, fileName: "a.csv", size: 3 }))
    .rejects.toMatchObject({ code: "invalid", message: "This upload was already recorded" });
});

test("a problem count past the 500 listed is the real total", async () => {
  const { a, ws, me } = await setup();
  const bad = description(ws.id, me);
  bad.items = Array.from({ length: 600 }, (_, i) => ({ group: "Todo", name: `Row ${i}`, values: { Budget: "lots" } }));
  const err = await a.call("import.start", { description: bad }).catch((e: unknown) => e) as { message: string; details: { problems: unknown[] } };
  expect(err.message.split("\n")[0]).toBe("The board description has 600 problems. Fix them and call import.start again.");
  expect(err.message.split("\n").at(-1)).toBe("- …and 500 more");
  expect(err.details.problems).toHaveLength(501);
});

test("only admins import", async () => {
  const { a, ws, me } = await setup();
  const mate = await addMember(a.accountId);
  const p = await a.call("import.start", { description: description(ws.id, me) });
  await expect(mate.call("import.start", { description: description(ws.id, me) })).rejects.toMatchObject({ code: "forbidden" });
  await expect(mate.call("import.status", { jobId: p.jobId })).rejects.toMatchObject({ code: "forbidden" });
});

test("after 7 days a job's description and its upload are cleared", async () => {
  const { a, ws } = await setup();
  const uploadId = await upload(a, await fixture("plain.csv"), "plain.csv");
  await a.call("import.start", { uploadId, workspaceId: ws.id });
  await db.update(importJobs).set({ updatedAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(importJobs.id, uploadId));
  expect(await a.call("import.status", { jobId: uploadId })).toMatchObject({ expired: true, status: "previewed" });
  const [job] = await db.select().from(importJobs).where(eq(importJobs.id, uploadId));
  expect(job!.description).toBeNull();
  expect(await testStorage.get(importKey(uploadId))).toBeNull();
  await expect(a.call("import.start", { uploadId, workspaceId: ws.id })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/expired/) });
});

test("cross-account: another account's jobs, uploads and workspaces are not found", async () => {
  const { a, ws, me } = await setup();
  const p = await a.call("import.start", { description: description(ws.id, me) });
  const uploadId = await upload(a, await fixture("plain.csv"), "plain.csv");
  const b = await createTestAccount();
  const theirs = await b.call("workspaces.create", { name: "Theirs" });
  await expect(b.call("import.status", { jobId: p.jobId })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("import.start", { uploadId, workspaceId: theirs.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("import.start", { description: description(ws.id, me) })).rejects.toMatchObject({ code: "not_found" });
});

async function finish(a: TestAccount, jobId: string) {
  let status = await a.call("import.step", { jobId });
  while (status.status === "running") status = await a.call("import.step", { jobId });
  return status;
}

test("steps create the board, then rows; plain values become Tuesday values", async () => {
  const { a, ws, me } = await setup();
  const p = await a.call("import.start", { description: description(ws.id, me) });
  const first = await a.call("import.step", { jobId: p.jobId });
  expect(first).toMatchObject({ status: "running", progress: { done: 0, total: 4 } });
  const board = await a.call("boards.get", { boardId: first.boardId! });
  expect(board.groups.map((g) => g.name)).toEqual(["Todo", "Later"]);
  const titles = (scope: string) => board.columns.filter((c) => c.scope === scope).map((c) => `${c.title}:${c.type}`);
  expect(titles("item")).toEqual(["Status:status", "Owner:people", "Due:date", "Budget:numbers"]);
  expect(titles("subitem")).toEqual(["Status:status"]);

  const done = await a.call("import.step", { jobId: p.jobId });
  expect(done).toMatchObject({
    status: "done", progress: { done: 4, total: 4 },
    report: { created: { groups: 2, columns: 5, items: 3, subitems: 1 }, unmatchedPeople: ["ghost@example.com"], failure: null },
  });
  const col = (title: string, scope = "item") => board.columns.find((c) => c.title === title && c.scope === scope)!;
  const label = (title: string, name: string, scope = "item") => (col(title, scope).settings.labels as { id: string; name: string }[]).find((l) => l.name === name)!.id;
  const { items } = await a.call("items.list", { boardId: board.id, includeSubitems: true });
  const brief = items.find((i) => i.name === "Write brief")!;
  expect(brief.values).toEqual({
    [col("Status").id]: label("Status", "Working on it"), [col("Owner").id]: [a.userId],
    [col("Due").id]: { date: "2026-11-20" }, [col("Budget").id]: 1200,
  });
  expect(items.find((i) => i.name === "Outline")).toMatchObject({ parentId: brief.id, values: { [col("Status", "subitem").id]: label("Status", "Done", "subitem") } });
  expect(items.filter((i) => !i.parentId).map((i) => i.name)).toEqual(["Write brief", "Book venue", "Send invites"]);
  expect(col("Status").settings.doneLabelIds).toEqual([label("Status", "Done")]);
  expect(col("Status").settings).not.toHaveProperty("doneLabelId");
});

test("a monday export imports with its groups and subitems through import.run", async () => {
  const { a, ws } = await setup();
  const uploadId = await upload(a, await fixture("monday-export.xlsx"), "monday-export.xlsx");
  await a.call("import.start", { uploadId, workspaceId: ws.id });
  const s = await a.call("import.run", { jobId: uploadId });
  expect(s).toMatchObject({ status: "done", report: { boardName: "Marketing Launch", created: { groups: 2, columns: 7, items: 4, subitems: 3 } } });
  const { items } = await a.call("items.list", { boardId: s.boardId!, includeSubitems: true });
  const brief = items.find((i) => i.name === "Write brief")!;
  expect(items.filter((i) => i.parentId === brief.id).map((i) => i.name)).toEqual(["Draft outline", "Review outline", "Fix typos"]);
  expect(items.filter((i) => !i.parentId)).toHaveLength(4);
  await expect(a.call("import.start", { uploadId, workspaceId: ws.id })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/already imported/) });
});

test("a plain CSV imports into one group", async () => {
  const { a, ws } = await setup();
  const uploadId = await upload(a, await fixture("plain.csv"), "plain.csv");
  await a.call("import.start", { uploadId, workspaceId: ws.id });
  const s = await finish(a, uploadId);
  const board = await a.call("boards.get", { boardId: s.boardId! });
  const estimate = board.columns.find((c) => c.title === "Estimate")!;
  const { items } = await a.call("items.list", { boardId: board.id });
  expect(board).toMatchObject({ name: "plain", groups: [{ name: "Items" }] });
  expect(items.map((i) => [i.name, i.values[estimate.id]])).toEqual([["Write spec", 3], ["Review spec", 1], ["Ship it", 5]]);
});

test("a failed step stops at that row, and the next step resumes there", async () => {
  const { a, ws, me } = await setup();
  const p = await a.call("import.start", { description: description(ws.id, me) });
  const first = await a.call("import.step", { jobId: p.jobId });
  const later = (await a.call("boards.get", { boardId: first.boardId! })).groups.find((g) => g.name === "Later")!;
  await a.call("groups.update", { groupId: later.id, name: "Someday" });

  const failed = await a.call("import.step", { jobId: p.jobId });
  expect(failed).toMatchObject({ status: "failed", progress: { done: 3 }, report: { failure: { path: "items[2]", message: 'Group "Later" is missing on the board' } } });

  await a.call("groups.update", { groupId: later.id, name: "Later" });
  const done = await a.call("import.step", { jobId: p.jobId });
  expect(done).toMatchObject({ status: "done", progress: { done: 4 }, report: { failure: null } });
  const { items } = await a.call("items.list", { boardId: first.boardId! });
  expect(items.map((i) => i.name)).toEqual(["Write brief", "Book venue", "Send invites"]);
});

test("a doubled or retried step never creates a row twice", async () => {
  const { a, ws } = await setup();
  const items = Array.from({ length: 450 }, (_, i) => ({ group: "Todo", name: `Row ${i + 1}` }));
  const p = await a.call("import.start", { description: { workspaceId: ws.id, name: "Big", groups: [{ name: "Todo" }], items } });
  await a.call("import.step", { jobId: p.jobId });
  const both = await Promise.all([a.call("import.step", { jobId: p.jobId }), a.call("import.step", { jobId: p.jobId })]);
  expect(both.map((s) => s.progress.done).sort((x, y) => x - y)).toEqual([200, 400]);
  const last = await a.call("import.step", { jobId: p.jobId });
  expect(last).toMatchObject({ status: "done", progress: { done: 450 } });
  expect(await a.call("import.step", { jobId: p.jobId })).toMatchObject({ status: "done", progress: { done: 450 } });
  expect((await a.call("items.list", { boardId: last.boardId! })).items).toHaveLength(450);
});

test("import.run reports progress after each step", async () => {
  const { a, ws } = await setup();
  const items = Array.from({ length: 450 }, (_, i) => ({ group: "Todo", name: `Row ${i + 1}` }));
  const p = await a.call("import.start", { description: { workspaceId: ws.id, name: "Big", groups: [{ name: "Todo" }], items } });
  const seen: { progress: number; total?: number }[] = [];
  const s = await a.callWith("import.run", { jobId: p.jobId }, { onProgress: async (u) => void seen.push(u) });
  expect(s.status).toBe("done");
  expect(seen.map((u) => [u.progress, u.total])).toEqual([[0, 450], [200, 450], [400, 450], [450, 450]]);
});

test("only admins step and run; another account's jobs are not found; expired jobs can't step", async () => {
  const { a, ws, me } = await setup();
  const p = await a.call("import.start", { description: description(ws.id, me) });
  const mate = await addMember(a.accountId);
  await expect(mate.call("import.step", { jobId: p.jobId })).rejects.toMatchObject({ code: "forbidden" });
  await expect(mate.call("import.run", { jobId: p.jobId })).rejects.toMatchObject({ code: "forbidden" });
  const b = await createTestAccount();
  await expect(b.call("import.step", { jobId: p.jobId })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("import.run", { jobId: p.jobId })).rejects.toMatchObject({ code: "not_found" });
  await db.update(importJobs).set({ updatedAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(importJobs.id, p.jobId));
  await expect(a.call("import.step", { jobId: p.jobId })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/expired/) });
});

test("a subitem that fails rolls back its whole item, and the step resumes at that item", async () => {
  const { a, ws, me } = await setup();
  const p = await a.call("import.start", { description: description(ws.id, me) });
  const first = await a.call("import.step", { jobId: p.jobId });
  const sub = (await a.call("boards.get", { boardId: first.boardId! })).columns.find((c) => c.scope === "subitem")!;
  await a.call("columns.update", { columnId: sub.id, title: "State" });

  const failed = await a.call("import.step", { jobId: p.jobId });
  expect(failed).toMatchObject({
    status: "failed", progress: { done: 0 },
    report: { created: { items: 0, subitems: 0 }, failure: { path: "items[0].subitems[0]", message: 'Column "Status" is missing on the board' } },
  });
  expect((await a.call("items.list", { boardId: first.boardId!, includeSubitems: true })).items).toEqual([]);
  const [job] = await db.select({ cursor: importJobs.cursor }).from(importJobs).where(eq(importJobs.id, p.jobId));
  expect(job!.cursor).toBe(0);

  await a.call("columns.update", { columnId: sub.id, title: "Status" });
  const done = await a.call("import.step", { jobId: p.jobId });
  expect(done).toMatchObject({
    status: "done", progress: { done: 4, total: 4 },
    report: { created: { groups: 2, columns: 5, items: 3, subitems: 1 }, failure: null },
  });
  const { items } = await a.call("items.list", { boardId: first.boardId!, includeSubitems: true });
  expect(items.filter((i) => !i.parentId).map((i) => i.name)).toEqual(["Write brief", "Book venue", "Send invites"]);
  expect(items.filter((i) => i.parentId).map((i) => i.name)).toEqual(["Outline"]);
});

test("people match a member whose email is stored in another case", async () => {
  const { a, ws, me } = await setup();
  await db.update(user).set({ email: me.toUpperCase() }).where(eq(user.id, a.userId));
  const p = await a.call("import.start", { description: description(ws.id, me) });
  const s = await finish(a, p.jobId);
  expect(s.report.unmatchedPeople).toEqual(["ghost@example.com"]);
  const owner = (await a.call("boards.get", { boardId: s.boardId! })).columns.find((c) => c.title === "Owner")!;
  const { items } = await a.call("items.list", { boardId: s.boardId! });
  expect(items.find((i) => i.name === "Write brief")!.values[owner.id]).toEqual([a.userId]);
});

/** Starts import.run and pauses it at its first progress report, until release() is called. */
function pausedRun(a: TestAccount, jobId: string) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let reached!: () => void;
  const paused = new Promise<void>((r) => (reached = r));
  const run = a.callWith("import.run", { jobId }, { onProgress: async () => { reached(); await gate; } });
  return { run, paused, release };
}

const bigDescription = (workspaceId: string) => ({
  workspaceId, name: "Big", groups: [{ name: "Todo" }], items: Array.from({ length: 450 }, (_, i) => ({ group: "Todo", name: `Row ${i + 1}` })),
});

test("a second import.run of the same job is refused while the first is running", async () => {
  const { a, ws } = await setup();
  const p = await a.call("import.start", { description: bigDescription(ws.id) });
  const first = pausedRun(a, p.jobId);
  await first.paused;
  await expect(a.call("import.run", { jobId: p.jobId })).rejects.toMatchObject({ code: "invalid", message: "This import is already running." });
  first.release();
  expect(await first.run).toMatchObject({ status: "done", progress: { done: 450 } });
  // The lock ends with the first run's transaction.
  expect(await a.call("import.run", { jobId: p.jobId })).toMatchObject({ status: "done", progress: { done: 450 } });
});

test("import.run refuses to start when too many imports are running in this process", async () => {
  const { a, ws } = await setup();
  const one = await a.call("import.start", { description: bigDescription(ws.id) });
  const two = await a.call("import.start", { description: bigDescription(ws.id) });
  const before = importRunLimits.concurrent;
  importRunLimits.concurrent = 1;
  try {
    const first = pausedRun(a, one.jobId);
    await first.paused;
    await expect(a.call("import.run", { jobId: two.jobId })).rejects.toMatchObject({ code: "invalid", message: "Too many imports are running. Try again in a minute." });
    first.release();
    expect(await first.run).toMatchObject({ status: "done" });
    // A finished run frees its place.
    expect(await a.call("import.run", { jobId: two.jobId })).toMatchObject({ status: "done", progress: { done: 450 } });
  } finally {
    importRunLimits.concurrent = before;
  }
});

test("a big board imports in chunks: later chunks add to the board after its items", async () => {
  const { a, ws, me } = await setup();
  const first = await a.call("import.start", { description: description(ws.id, me) });
  expect(first.boardId).toBeNull();
  const { boardId } = await a.call("import.run", { jobId: first.jobId });
  const before = await a.call("boards.get", { boardId: boardId! });
  const status = before.columns.find((c) => c.title === "Status" && c.scope === "item")!;
  const subStatus = before.columns.find((c) => c.title === "Status" && c.scope === "subitem")!;

  const p = await a.call("import.start", { description: {
    boardId: boardId!,
    columns: [{ title: "status", type: "status" }, { title: "Budget", type: "numbers" }],
    groups: [{ name: "Shipped", color: "green" }],
    items: [
      { group: "Todo", name: "Order food", values: { Status: "Done", Budget: 5 }, subitems: [{ name: "Menu", values: { Status: "Blocked" } }] },
      { group: "Shipped", name: "Retro", values: { Status: "Shipped" } },
      { group: "todo", name: "Clean up", values: {} },
    ],
  } });
  expect(p).toMatchObject({ boardId, board: { name: "Launch", workspaceId: ws.id }, counts: { items: 3, subitems: 1, rows: 4 } });
  expect(p.notes).toEqual([
    'Label "Shipped" will be added to "Status".',
    'Label "Blocked" will be added to subitem column "Status".',
    'Group "Shipped" will be added to the board.',
  ]);

  const s = await a.call("import.run", { jobId: p.jobId });
  expect(s).toMatchObject({ status: "done", boardId, report: { boardName: "Launch", created: { groups: 1, columns: 0, items: 3, subitems: 1 }, failure: null } });
  expect((await a.call("boards.list", { workspaceId: ws.id })).boards).toHaveLength(1);

  const after = await a.call("boards.get", { boardId: boardId! });
  expect(after.groups.map((g) => g.name)).toEqual(["Todo", "Later", "Shipped"]);
  const labels = (id: string) => (after.columns.find((c) => c.id === id)!.settings.labels as { id: string; name: string }[]);
  const oldLabels = status.settings.labels as { id: string; name: string }[];
  expect(labels(status.id).slice(0, oldLabels.length)).toEqual(oldLabels);
  expect(labels(status.id).map((l) => l.name)).toEqual(["Working on it", "Done", "Stuck", "Shipped"]);
  expect(after.columns.find((c) => c.id === status.id)!.settings.doneLabelIds).toEqual(status.settings.doneLabelIds);
  expect(labels(subStatus.id).map((l) => l.name)).toEqual(["Done", "Blocked"]);

  const { items } = await a.call("items.list", { boardId: boardId!, includeSubitems: true });
  expect(items.filter((i) => !i.parentId).map((i) => i.name)).toEqual(["Write brief", "Book venue", "Order food", "Clean up", "Send invites", "Retro"]);
  const food = items.find((i) => i.name === "Order food")!;
  const shipped = labels(status.id).find((l) => l.name === "Shipped")!.id;
  expect(items.find((i) => i.name === "Retro")!.values[status.id]).toBe(shipped);
  expect(items.filter((i) => i.parentId === food.id).map((i) => i.name)).toEqual(["Menu"]);
});

test("appending: problems, other accounts' and deleted boards, and non-admins", async () => {
  const { a, ws, me } = await setup();
  const { boardId } = await a.call("import.run", { jobId: (await a.call("import.start", { description: description(ws.id, me) })).jobId });
  const chunk = { boardId: boardId!, items: [{ group: "Todo", name: "More" }] };

  const err = await a.call("import.start", { description: { ...chunk, columns: [{ title: "Owner", type: "text" }] } }).catch((e: unknown) => e) as { code: string; details: { problems: unknown[] } };
  expect(err.code).toBe("invalid");
  expect(err.details.problems).toEqual([{ path: "columns[0].type", message: '"Owner" is a people column on the board, not text' }]);

  const b = await createTestAccount();
  await b.call("workspaces.create", { name: "Theirs" });
  await expect(b.call("import.start", { description: chunk })).rejects.toMatchObject({ code: "not_found" });
  const mate = await addMember(a.accountId);
  await expect(mate.call("import.start", { description: chunk })).rejects.toMatchObject({ code: "forbidden" });

  // Deleted after the preview: the first step fails; deleted before it: not found.
  const p = await a.call("import.start", { description: chunk });
  await a.call("boards.delete", { boardId: boardId! });
  expect(await a.call("import.step", { jobId: p.jobId })).toMatchObject({ status: "failed", boardId: null, report: { failure: { path: "board", message: "The board was deleted. Start the import again." } } });
  await expect(a.call("import.start", { description: chunk })).rejects.toMatchObject({ code: "not_found" });
});

test("appending a Done label to a status column with no done label marks it done", async () => {
  const { a, ws } = await setup();
  const p = await a.call("import.start", { description: { workspaceId: ws.id, name: "Ops", columns: [{ title: "Status", type: "status" }], groups: [{ name: "Todo" }], items: [{ group: "Todo", name: "One", values: { Status: "Working on it" } }] } });
  const { boardId } = await a.call("import.run", { jobId: p.jobId });
  const next = await a.call("import.start", { description: { boardId: boardId!, items: [{ group: "Todo", name: "Two", values: { Status: "Done" } }] } });
  await a.call("import.run", { jobId: next.jobId });
  const col = (await a.call("boards.get", { boardId: boardId! })).columns.find((c) => c.title === "Status")!;
  const done = (col.settings.labels as { id: string; name: string }[]).find((l) => l.name === "Done")!;
  expect(col.settings.doneLabelIds).toEqual([done.id]);
});

test("created and last updated cells become the items' timestamps", async () => {
  const { a, ws } = await setup();
  const p = await a.call("import.start", { description: {
    workspaceId: ws.id, name: "Old",
    columns: [{ title: "Creation log", type: "creation_log" }, { title: "Last updated", type: "last_updated" }],
    subitemColumns: [{ title: "Created", type: "created" }],
    groups: [{ name: "Todo" }],
    items: [{
      group: "Todo", name: "Legacy", values: { "Creation log": "2024-08-27 14:40:10 UTC", "Last updated": "2025-01-02 08:00:00 UTC" },
      subitems: [{ name: "Part", values: { Created: "2024-09-01" } }],
    }],
  } });
  expect(p.status).toBe("previewed");
  const { boardId } = await a.call("import.run", { jobId: p.jobId });
  const { items } = await a.call("items.list", { boardId: boardId!, includeSubitems: true });
  expect(items.find((i) => i.name === "Legacy")).toMatchObject({ createdAt: "2024-08-27T14:40:10.000Z", updatedAt: "2025-01-02T08:00:00.000Z", values: {} });
  expect(items.find((i) => i.name === "Part")).toMatchObject({ createdAt: "2024-09-01T00:00:00.000Z", values: {} });

  // A later chunk matches the board's created column by its monday name too.
  const next = await a.call("import.start", { description: {
    boardId: boardId!, columns: [{ title: "creation log", type: "creation_log" }], groups: [{ name: "Todo" }],
    items: [{ group: "Todo", name: "Older", values: { "Creation log": "2023-01-01 00:00:00 UTC" } }],
  } });
  expect(next.status).toBe("previewed");
  await a.call("import.run", { jobId: next.jobId });
  const after = await a.call("items.list", { boardId: boardId! });
  expect(after.items.find((i) => i.name === "Older")!.createdAt).toBe("2023-01-01T00:00:00.000Z");
});
