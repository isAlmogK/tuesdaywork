import { expect, test } from "vitest";
import { addMember, bus, createTestAccount } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const leads = await a.call("boards.create", { workspaceId: ws.id, name: "Leads" });
  const pipeline = await a.call("boards.create", { workspaceId: ws.id, name: "Sales Pipeline" });
  const col = (board: { columns: { id: string; title: string; scope: string; settings: Record<string, unknown> }[] }, title: string, scope = "item") =>
    board.columns.find((c) => c.title === title && c.scope === scope)!;
  const label = (board: { columns: { id: string; title: string; scope: string; settings: Record<string, unknown> }[] }, title: string, name: string, scope = "item") =>
    (col(board, title, scope).settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === name)!.id;
  // Leads has Notes (text), Files and Budget; the pipeline has notes as long text, FILES and Budget.
  const notes = await a.call("columns.create", { boardId: leads.id, type: "text", title: "Notes" });
  const leadFiles = await a.call("columns.create", { boardId: leads.id, type: "files", title: "Files" });
  const budget = await a.call("columns.create", { boardId: leads.id, type: "numbers", title: "Budget" });
  await a.call("columns.create", { boardId: pipeline.id, type: "long_text", title: "notes" });
  const pipeFiles = await a.call("columns.create", { boardId: pipeline.id, type: "files", title: "FILES" });
  const pipeBudget = await a.call("columns.create", { boardId: pipeline.id, type: "numbers", title: "Budget" });
  // The pipeline's Priority has no "High".
  const prio = col(pipeline, "Priority");
  const prioLabels = (prio.settings as { labels: { id: string; name: string }[] }).labels;
  await a.call("columns.update", { columnId: prio.id, settings: { labels: prioLabels.filter((l) => l.name !== "High") } });
  return { a, ws, leads, pipeline, col, label, notes, leadFiles, budget, pipeFiles, pipeBudget };
}

test("values carry over by title and type, labels by name; the rest become one comment", async () => {
  const { a, leads, pipeline, col, label, notes, budget, pipeBudget } = await setup();
  const item = await a.call("items.create", {
    boardId: leads.id, name: "Acme",
    values: {
      [col(leads, "Status").id]: label(leads, "Status", "Done"), [col(leads, "Priority").id]: label(leads, "Priority", "High"),
      [col(leads, "Owner").id]: [a.userId], [col(leads, "Due date").id]: { date: "2026-12-01" }, [notes.id]: "Call back", [budget.id]: 5000,
    },
  });
  const moved = await a.call("items.moveToBoard", { itemId: item.id, boardId: pipeline.id });
  expect(moved).toMatchObject({ id: item.id, boardId: pipeline.id, groupId: pipeline.groups[0]!.id, notCarried: ["Priority: High", "Notes: Call back"] });
  expect(moved.values).toEqual({
    [col(pipeline, "Status").id]: label(pipeline, "Status", "Done"), [col(pipeline, "Owner").id]: [a.userId],
    [col(pipeline, "Due date").id]: { date: "2026-12-01" }, [pipeBudget.id]: 5000,
  });
  const { comments } = await a.call("comments.list", { itemId: item.id });
  expect(comments.map((c) => [c.body, c.authorId])).toEqual([["Not carried over from Leads: Priority: High; Notes: Call back", a.userId]]);
  expect((await a.call("items.list", { boardId: leads.id })).items).toEqual([]);
  expect((await a.call("items.list", { boardId: pipeline.id })).items.map((i) => i.id)).toEqual([item.id]);
});

test("subitems move with their values; files, comments and activity stay with the item", async () => {
  const { a, leads, pipeline, col, label, leadFiles, pipeFiles } = await setup();
  const item = await a.call("items.create", { boardId: leads.id, name: "Acme" });
  const sub = await a.call("items.create", { boardId: leads.id, parentId: item.id, name: "Send deck", values: { [col(leads, "Status", "subitem").id]: label(leads, "Status", "Done", "subitem") } });
  const upload = await a.call("files.upload", { itemId: item.id, columnId: leadFiles.id, name: "brief.txt", contentBase64: Buffer.from("hi").toString("base64") });
  await a.call("comments.create", { itemId: item.id, body: "Met at the expo" });
  const mate = await addMember(a.accountId);
  await a.call("items.update", { itemId: item.id, values: { [col(leads, "Owner").id]: [mate.userId] } });
  const moved = await a.call("items.moveToBoard", { itemId: item.id, boardId: pipeline.id, groupId: pipeline.groups[0]!.id });
  expect(moved.values[pipeFiles.id]).toEqual([upload.file.id]);
  const after = await a.call("items.get", { itemId: item.id });
  expect(after.subitems).toMatchObject([{ id: sub.id, boardId: pipeline.id, groupId: pipeline.groups[0]!.id, values: { [col(pipeline, "Status", "subitem").id]: label(pipeline, "Status", "Done", "subitem") } }]);
  expect(await a.call("files.get", { fileId: upload.file.id })).toMatchObject({ itemId: item.id, columnId: pipeFiles.id });
  expect((await a.call("files.list", { boardId: pipeline.id })).files.map((f) => f.id)).toEqual([upload.file.id]);
  expect((await a.call("comments.list", { itemId: item.id })).comments.map((c) => c.body)).toEqual(["Met at the expo"]);
  const { entries } = await a.call("activity.list", { targetId: item.id });
  expect(entries.find((e) => e.action === "items.moveToBoard")).toMatchObject({
    before: { boardId: leads.id, boardName: "Leads" }, after: { boardId: pipeline.id, boardName: "Sales Pipeline" },
  });
  expect(entries.some((e) => e.action === "items.update")).toBe(true);
});

test("files without a matching column are named in the comment and stay on the item", async () => {
  const { a, ws, leads, leadFiles } = await setup();
  const bare = await a.call("boards.create", { workspaceId: ws.id, name: "Archive" });
  const item = await a.call("items.create", { boardId: leads.id, name: "Acme" });
  const upload = await a.call("files.upload", { itemId: item.id, columnId: leadFiles.id, name: "brief.txt", contentBase64: Buffer.from("hi").toString("base64") });
  const moved = await a.call("items.moveToBoard", { itemId: item.id, boardId: bare.id });
  expect(moved.notCarried).toEqual(["Files: brief.txt"]);
  expect(await a.call("files.get", { fileId: upload.file.id })).toMatchObject({ itemId: item.id, columnId: null });
  expect((await a.call("files.list", { itemId: item.id })).files).toHaveLength(1);
});

test("the event names both boards and the item keeps its id", async () => {
  const { a, leads, pipeline } = await setup();
  const item = await a.call("items.create", { boardId: leads.id, name: "Acme" });
  const seen: Record<string, unknown>[] = [];
  const off = bus.on((e) => {
    if (e.type === "item.moved_to_board") seen.push(e.payload);
  });
  await a.call("items.moveToBoard", { itemId: item.id, boardId: pipeline.id });
  off();
  expect(seen).toEqual([{ itemId: item.id, boardId: pipeline.id, fromBoardId: leads.id, groupId: pipeline.groups[0]!.id, parentId: null, activityId: expect.any(String) }]);
});

test("refuses subitems, the same board and another board's group; another team's board is not_found", async () => {
  const { a, leads, pipeline } = await setup();
  const item = await a.call("items.create", { boardId: leads.id, name: "Acme" });
  const sub = await a.call("items.create", { boardId: leads.id, parentId: item.id, name: "Sub" });
  await expect(a.call("items.moveToBoard", { itemId: sub.id, boardId: pipeline.id })).rejects.toMatchObject({ code: "invalid", message: "Subitems move with their parent item" });
  await expect(a.call("items.moveToBoard", { itemId: item.id, boardId: leads.id })).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("already on this board") });
  await expect(a.call("items.moveToBoard", { itemId: item.id, boardId: pipeline.id, groupId: leads.groups[0]!.id }))
    .rejects.toMatchObject({ code: "invalid", message: "groupId must be a group on the target board" });
  const other = await createTestAccount();
  const ows = await other.call("workspaces.create", { name: "Theirs" });
  const theirs = await other.call("boards.create", { workspaceId: ows.id, name: "Theirs" });
  await expect(a.call("items.moveToBoard", { itemId: item.id, boardId: theirs.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("items.moveToBoard", { itemId: item.id, boardId: theirs.id })).rejects.toMatchObject({ code: "not_found" });
});
