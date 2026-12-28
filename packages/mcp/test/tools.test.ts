import { describeActions } from "@tuesday/core";
import { expect, test } from "vitest";
import { summarize } from "../src/summary.ts";
import type { ActionInfo, Execute } from "../src/types.ts";
import { addMember, connect, createAccount, seedBoard, text } from "./helpers.ts";

test("every action is listed as a tool with schemas and annotations", async () => {
  const { execute } = await createAccount();
  const { client } = await connect(execute);
  const { tools } = await client.listTools();
  expect(tools).toHaveLength(describeActions().length);
  const byName = new Map(tools.map((t) => [t.name, t]));
  expect(byName.get("items_update")).toMatchObject({
    inputSchema: { type: "object", required: ["itemId"] },
    outputSchema: { type: "object" },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  });
  expect(byName.get("boards_get")?.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true });
  expect(byName.get("items_delete")?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  expect(byName.get("items_delete")?.description).toMatch(/confirm/i);
});

test("tokens.* and the AI key settings are not MCP tools, and an MCP caller can't run tokens.* anyway", async () => {
  const { execute } = await createAccount();
  const { client } = await connect(execute);
  const { tools } = await client.listTools();
  // The team time zone (settings.getTimeZone / setTimeZone) stays an MCP tool: apps need it to schedule rules.
  expect(tools.filter((t) => t.name.startsWith("tokens_") || t.name === "settings_getAi" || t.name === "settings_setAiKey")).toEqual([]);
  await expect(client.callTool({ name: "tokens_create", arguments: { name: "stolen" } })).rejects.toThrow(/Tool tokens_create not found/);
  // The helper's caller is via "mcp": runAction refuses it even if a client reaches the action another way.
  await expect(execute("tokens.create", { name: "stolen" })).rejects.toMatchObject({ code: "forbidden", message: "Manage tokens in Tuesday's Settings → Connected apps." });
  await expect(execute("tokens.list", {})).rejects.toMatchObject({ code: "forbidden" });
});

test("registerTools skips actions marked uiOnly", async () => {
  const { execute } = await createAccount();
  const infos: ActionInfo[] = [
    { name: "members.list", description: "List members.", kind: "read", role: "member", inputSchema: { type: "object", properties: {} }, outputSchema: { type: "object" } },
    { name: "tokens.create", description: "Create a token.", kind: "write", role: "member", inputSchema: { type: "object", properties: {} }, outputSchema: { type: "object" }, uiOnly: true },
  ];
  const { client } = await connect(execute, { deps: { describe: () => infos } });
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["members_list"]);
});

test("every tool works end to end", async () => {
  const { accountId, userId, execute } = await createAccount();
  const { client } = await connect(execute);
  const called = new Set<string>();
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError, `${name}: ${text(result)}`).toBeFalsy();
    called.add(name);
    return result.structuredContent;
  };

  const ws = await call("workspaces_create", { name: "Ops" });
  await call("workspaces_list");
  await call("workspaces_update", { workspaceId: ws.id, name: "Operations" });
  const board = await call("boards_create", { workspaceId: ws.id, name: "Launch" });
  await call("boards_list", { workspaceId: ws.id });
  await call("workspaces_get", { workspaceId: ws.id });
  await call("workspaces_overview", { workspaceId: ws.id });
  await call("boards_get", { boardId: board.id });
  expect((await call("boards_export", { boardId: board.id })).fileName).toMatch(/\.csv$/);
  await call("boards_update", { boardId: board.id, description: "Q4 launch" });
  const later = await call("groups_create", { boardId: board.id, name: "Later" });
  await call("groups_update", { groupId: later.id, name: "Backlog" });
  const notes = await call("columns_create", { boardId: board.id, type: "text", title: "Notes" });
  await call("columns_update", { columnId: notes.id, title: "Details" });
  const urgency = await call("columns_create", { boardId: board.id, type: "status", title: "Urgency" });
  await call("columns_convertToPriority", { columnId: urgency.id });
  const goalsBoard = await call("boards_create", { workspaceId: ws.id, name: "Goals", template: "goals" });
  const goalCol = goalsBoard.columns.find((c: { type: string; scope: string }) => c.type === "goal" && c.scope === "item");
  const goal = await call("items_create", { boardId: goalsBoard.id, name: "Ship it", values: { [goalCol.id]: { measure: { kind: "board_done", boardId: board.id } } } });
  expect((await call("goals_progress", { boardId: goalsBoard.id })).goals).toMatchObject([{ itemId: goal.id, kind: "board_done" }]);
  expect((await call("goals_forBoard", { boardId: board.id })).goals).toMatchObject([{ itemId: goal.id, boardId: goalsBoard.id }]);
  expect(await call("goals_preview", { value: { measure: { kind: "board_done", boardId: board.id } } })).toMatchObject({ problem: null, source: { boardId: board.id } });
  const item = await call("items_create", { boardId: board.id, name: "Write spec" });
  await call("items_get", { itemId: item.id });
  await call("items_list", { boardId: board.id });
  await call("items_search", { query: "spec" });
  await call("items_update", { itemId: item.id, values: { [notes.id]: "first draft" } });
  const { entries } = await call("activity_list", { targetId: item.id });
  await call("activity_undo", { activityId: entries.find((e: { action: string }) => e.action === "items.update").id });
  await call("items_bulkUpdate", { itemIds: [item.id], values: { [notes.id]: "bulk" } });
  await call("items_move", { itemId: item.id, groupId: later.id });
  const archive = await call("boards_create", { workspaceId: ws.id, name: "Archive" });
  const old = await call("items_create", { boardId: board.id, name: "Old idea" });
  await call("items_moveToBoard", { itemId: old.id, boardId: archive.id });
  const spare = await call("items_create", { boardId: board.id, name: "Spare" });
  expect((await call("items_bulkMove", { itemIds: [spare.id], groupId: later.id })).items).toHaveLength(1);
  expect(await call("items_bulkDelete", { itemIds: [spare.id], confirm: true })).toEqual({ deleted: 1 });
  await call("settings_getTimeZone");
  await call("team_get");
  await call("team_rename", { name: "Renamed team" });
  await call("profile_get");
  await call("profile_rename", { name: "Renamed person" });
  await call("settings_setTimeZone", { timeZone: "Europe/London" });
  const rule = await call("automations_create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "Welcome, {item}" }] });
  await call("automations_list", { boardId: board.id });
  await call("automations_get", { automationId: rule.id });
  await call("automations_update", { automationId: rule.id, name: "Greet" });
  await call("automations_setEnabled", { automationId: rule.id, enabled: false });
  await call("automations_runs", { automationId: rule.id });
  const check = await client.callTool({ name: "automations_checkMail", arguments: { automationId: rule.id } });
  expect(text(check)).toContain("Only rules that start with an email can check past mail.");
  called.add("automations_checkMail");
  await call("automations_delete", { automationId: rule.id, confirm: true });
  const form = await call("forms_create", { boardId: board.id, title: "Requests", questions: [{ columnId: "name", label: "Name", required: true }] });
  await call("forms_publish", { formId: form.id });
  await call("forms_addQuestion", { formId: form.id, type: "short_text" });
  await call("forms_list", { boardId: board.id });
  await call("forms_get", { formId: form.id });
  await call("forms_update", { formId: form.id, title: "Requests form" });
  await call("forms_regenerateToken", { formId: form.id });
  await call("forms_delete", { formId: form.id, confirm: true });
  await call("comments_create", { itemId: item.id, body: "Looks good" });
  await call("comments_list", { itemId: item.id });
  const folder = await call("folders_create", { workspaceId: ws.id, name: "Plans" });
  await call("folders_update", { folderId: folder.id, name: "Roadmap" });
  await call("folders_list", { workspaceId: ws.id });
  const doc = await call("docs_create", { workspaceId: ws.id, folderId: folder.id, title: "Launch plan", body: `See tuesday://item/${item.id}` });
  await call("docs_get", { docId: doc.id });
  await call("docs_list", { workspaceId: ws.id });
  await call("docs_update", { docId: doc.id, body: "Updated", expectedUpdatedAt: doc.updatedAt });
  await call("docs_links", { itemIds: [item.id] });
  const upload = await call("files_upload", { docId: doc.id, name: "notes.txt", contentBase64: Buffer.from("hello").toString("base64") });
  await call("files_list", { docId: doc.id });
  await call("files_get", { fileId: upload.file.id });
  const plan = await call("files_upload", { docId: doc.id, name: "plan.md", contentBase64: Buffer.from("# Plan").toString("base64") });
  await call("files_updateText", { fileId: plan.file.id, text: "# New plan" });
  expect((await call("files_getText", { fileId: plan.file.id })).text).toBe("# New plan");
  await call("folders_get", { folderId: folder.id });
  await call("files_delete", { fileId: upload.file.id, confirm: true });
  const imported = await call("import_start", { description: { workspaceId: ws.id, name: "Imported", groups: [{ name: "Todo" }], items: [{ group: "Todo", name: "One" }] } });
  await call("import_status", { jobId: imported.jobId });
  await call("import_step", { jobId: imported.jobId });
  await call("import_run", { jobId: imported.jobId });
  await call("members_list");
  await call("prefs_get");
  await call("prefs_update", { timeZone: "Europe/London", defaultBoardId: board.id });
  const added = await call("myWork_quickAdd", { text: "Call the printer" });
  await call("myWork_get");
  await call("myWork_refresh");
  await call("myWork_snooze", { itemId: item.id, preset: "tomorrow" });
  await call("myWork_planDay");
  await call("myWork_acceptPlan", { itemIds: [added.item.id] });
  await call("myWork_shutdown", { confirm: true });
  expect(await call("myWork_standup", { days: [1, 3] })).toMatchObject({ done: [], blocked: [] });
  expect(await call("myWork_hideBoard", { boardId: board.id, hidden: true })).toEqual({ boardId: board.id, hidden: true });
  await call("myWork_hideBoard", { boardId: board.id, hidden: false });
  // This server has no Google runtime, so calendar reads are empty and picking calendars says so.
  expect(await call("calendar_status")).toMatchObject({ available: false, connected: false });
  expect(await call("calendar_events")).toMatchObject({ connected: false, events: [] });
  const pick = await client.callTool({ name: "calendar_setCalendars", arguments: { calendarIds: [] } });
  expect(text(pick)).toContain("Google Calendar isn't set up on this server.");
  called.add("calendar_setCalendars");
  const doneEvent = await client.callTool({ name: "calendar_setEventDone", arguments: { eventId: "e1", day: "2026-12-08", done: true } });
  expect(text(doneEvent)).toContain("not_found: Google Calendar isn't connected");
  called.add("calendar_setEventDone");
  expect(await call("calendarSync_get", { boardId: board.id })).toEqual({ syncs: [] });
  const off = await client.callTool({ name: "calendarSync_disable", arguments: { syncId: "00000000-0000-4000-8000-000000000000", removeEvents: false, confirm: true } });
  expect(text(off)).toContain("not_found: Calendar sync not found");
  called.add("calendarSync_disable");
  // No plans on this server: the team has no plan record and nothing is limited.
  expect(await call("plan_get")).toMatchObject({ state: "full", status: null, memberLimit: null, mailboxLimit: null });
  // No geocoder either: place search says so, and the address can still be typed.
  const place = await client.callTool({ name: "locations_search", arguments: { query: "Lisbon" } });
  expect(text(place)).toContain("Search isn't available right now. You can still save the address as typed.");
  called.add("locations_search");
  // No mailbox runtime either: emails can be read, and sending says what the server needs.
  expect(await call("mailboxes_list")).toEqual({ available: false, mailboxes: [] });
  expect(await call("emails_list", { itemId: item.id })).toEqual({ mailboxes: [], addresses: [], threads: [] });
  const send = await client.callTool({ name: "emails_send", arguments: { itemId: item.id, to: ["dana@acme.test"], body: "Hi", confirm: true } });
  expect(text(send)).toContain("Email needs TUESDAY_SECRET_KEY on the server.");
  called.add("emails_send");
  const retry = await client.callTool({ name: "emails_retry", arguments: { messageId: "00000000-0000-4000-8000-000000000000" } });
  expect(text(retry)).toContain("Email needs TUESDAY_SECRET_KEY on the server.");
  called.add("emails_retry");
  // Reply conversations: none yet, and another id is not found.
  expect(await call("replies_list", { view: "all" })).toEqual({ replies: [], nextCursor: null, needsYou: 0 });
  const conversation = { mailboxId: "00000000-0000-4000-8000-000000000000", threadKey: "t-1" };
  for (const [name, args] of [
    ["replies_get", conversation], ["replies_markDone", { ...conversation, done: true }], ["replies_addAsLead", conversation],
    ["mailboxes_readWarmupTag", { mailboxId: conversation.mailboxId }],
  ] as const) {
    expect(text(await client.callTool({ name, arguments: args }))).toContain("not_found: Mailbox not found");
    called.add(name);
  }
  const label = await client.callTool({ name: "replies_setLabel", arguments: { messageId: conversation.mailboxId, label: "hot" } });
  expect(text(label)).toContain("not_found: Email not found");
  called.add("replies_setLabel");
  const mate = await addMember(accountId);
  await mate.execute("comments.create", { itemId: item.id, body: "Can you check this?", mentions: [userId] });
  await call("inbox_count");
  const inbox = await call("inbox_list");
  await call("inbox_snooze", { id: inbox.entries[0].id, preset: "tomorrow" });
  await call("inbox_markRead", { all: true });
  await call("inbox_clear", { allRead: true });
  await call("columns_delete", { columnId: notes.id, confirm: true });
  await call("items_delete", { itemId: item.id, confirm: true });
  await call("groups_delete", { groupId: later.id, moveItemsTo: board.groups[0].id, confirm: true });
  await call("boards_delete", { boardId: board.id, confirm: true });
  await call("docs_delete", { docId: doc.id, confirm: true });
  await call("folders_delete", { folderId: folder.id, recursive: true, confirm: true });
  await call("workspaces_delete", { workspaceId: ws.id, confirm: true });

  const { tools } = await client.listTools();
  expect([...called].sort()).toEqual(tools.map((t) => t.name).sort());
});

test("results are structured content plus a short text summary", async () => {
  const { execute } = await createAccount();
  const { board } = await seedBoard(execute);
  const { client } = await connect(execute);
  const result = await client.callTool({ name: "items_list", arguments: { boardId: board.id } });
  expect(result.structuredContent).toMatchObject({ items: [{ name: "Write spec" }] });
  expect(result.content).toEqual([
    { type: "text", text: "items.list: 1 items." },
    { type: "text", text: JSON.stringify(result.structuredContent) },
  ]);
  expect(summarize("items.delete", { deleted: true })).toBe("items.delete: deleted.");
  expect(summarize("items.get", { id: "i1", name: "Write spec", values: {} })).toBe('items.get: "Write spec" (i1).');
});

test("action errors come back as tool errors with a fix-it message", async () => {
  const { execute } = await createAccount();
  const { client } = await connect(execute);
  const invalid = await client.callTool({ name: "items_update", arguments: { itemId: "not-a-uuid" } });
  expect(invalid.isError).toBe(true);
  expect(text(invalid)).toContain("invalid: Invalid input for items.update");
  expect(text(invalid)).toContain("- itemId: ");
  expect(text(invalid)).toContain("Fix the input and call the tool again.");
  const missing = await client.callTool({ name: "items_get", arguments: { itemId: "00000000-0000-4000-8000-000000000000" } });
  expect(text(missing)).toContain("not_found: Item not found");
});

test("another account's ids are not found", async () => {
  const a = await createAccount();
  const b = await createAccount();
  const { item } = await seedBoard(a.execute);
  const { client } = await connect(b.execute);
  const result = await client.callTool({ name: "items_get", arguments: { itemId: item.id } });
  expect(result.isError).toBe(true);
  expect(text(result)).toContain("not_found");
});

test("long actions can report progress to the client", async () => {
  const info: ActionInfo = {
    name: "demo.import", description: "A long action used to test progress.", kind: "write", role: "member",
    inputSchema: { type: "object", properties: {} },
    outputSchema: { type: "object", properties: { done: { type: "boolean" } }, required: ["done"] },
  };
  const execute: Execute = async (_name, _input, opts) => {
    await opts?.onProgress?.({ progress: 1, total: 2, message: "Halfway" });
    return { done: true };
  };
  const { client } = await connect(execute, { deps: { describe: () => [info] } });
  const seen: unknown[] = [];
  const result = await client.callTool({ name: "demo_import", arguments: {} }, { onprogress: (p) => seen.push(p) });
  expect(result.structuredContent).toEqual({ done: true });
  expect(seen).toEqual([{ progress: 1, total: 2, message: "Halfway" }]);
});

test("import_run sends a progress notification after each step", async () => {
  const { execute } = await createAccount();
  const { workspace } = await seedBoard(execute);
  const { client } = await connect(execute);
  const items = Array.from({ length: 250 }, (_, i) => ({ group: "Todo", name: `Row ${i + 1}` }));
  const start = await client.callTool({ name: "import_start", arguments: { description: { workspaceId: workspace.id, name: "Big", groups: [{ name: "Todo" }], items } } });
  const { jobId } = start.structuredContent as { jobId: string };
  const seen: { progress: number; total?: number }[] = [];
  const run = await client.callTool({ name: "import_run", arguments: { jobId } }, { onprogress: (p) => void seen.push(p) });
  expect(run.structuredContent).toMatchObject({ status: "done", progress: { done: 250, total: 250 } });
  expect(seen.map((p) => [p.progress, p.total])).toEqual([[0, 250], [200, 250], [250, 250]]);
});
