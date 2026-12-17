import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { CREATOR_LEFT } from "../src/automation-text.ts";
import { automationRuns, automations } from "../src/db/schema/automations.ts";
import { activity } from "../src/db/schema/work.ts";
import { runAction } from "../src/runtime/run.ts";
import { addMember, bus, createTestAccount, db } from "./helpers.ts";

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const col = (title: string, scope: "item" | "subitem" = "item") => board.columns.find((c) => c.title === title && c.scope === scope)!;
  const label = (title: string, name: string) =>
    (col(title).settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === name)!.id;
  const done = await a.call("groups.create", { boardId: board.id, name: "Done" });
  const moveWhenDone = {
    trigger: { type: "column_changed" as const, columnId: col("Status").id, to: label("Status", "Done") },
    actions: [{ type: "move_to_group" as const, groupId: done.id }],
  };
  return { a, board, col, label, done, moveWhenDone };
}

test("create returns the rule with its sentence; list shows the board's rules in order", async () => {
  const { a, board, moveWhenDone } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, ...moveWhenDone });
  expect(rule).toMatchObject({
    boardId: board.id, name: "", enabled: true, sentence: "When Status changes to Done, move the item to Done", problems: [],
    disabledReason: null, createdBy: a.userId, createdByName: "Owner", canEdit: true, lastRun: null, nextRunAt: null, conditions: [],
  });
  const named = await a.call("automations.create", {
    boardId: board.id, name: "Greet", trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "Welcome, {item}" }],
  });
  expect((await a.call("automations.list", { boardId: board.id })).automations.map((r) => [r.id, r.name])).toEqual([[rule.id, ""], [named.id, "Greet"]]);
});

test("any member can create; the webhook secret is shown only to the creator and admins", async () => {
  const { a, board } = await setup();
  const mate = await addMember(a.accountId, "member");
  const rule = await mate.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example.com/t" }] });
  expect((await mate.call("automations.get", { automationId: rule.id })).webhookSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect((await a.call("automations.get", { automationId: rule.id })).webhookSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const other = await addMember(a.accountId, "member");
  expect(await other.call("automations.get", { automationId: rule.id })).toMatchObject({ webhookSecret: null, canEdit: false, createdByName: "Teammate" });
});

test("full webhook URLs go only to people who can edit the rule; others see the origin", async () => {
  const { a, board } = await setup();
  const mate = await addMember(a.accountId, "member");
  const other = await addMember(a.accountId, "member");
  const url = "https://hooks.example.com/services/T000/B000/secret-token";
  const rule = await mate.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "x" }, { type: "webhook", url }] });
  expect(rule.actions[1]).toEqual({ type: "webhook", url });
  expect((await a.call("automations.get", { automationId: rule.id })).actions[1]).toEqual({ type: "webhook", url });
  const seen = await other.call("automations.get", { automationId: rule.id });
  expect(seen.actions).toEqual([{ type: "post_comment", body: "x" }, { type: "webhook", url: "https://hooks.example.com/…" }]);
  expect(seen.sentence).toBe("When an item is created, post a comment and call a webhook at hooks.example.com");
  expect((await other.call("automations.list", { boardId: board.id })).automations[0]!.actions[1]).toEqual({ type: "webhook", url: "https://hooks.example.com/…" });
  // The creator edits other parts of the rule and the stored URL stays whole.
  await mate.call("automations.update", { automationId: rule.id, name: "Ping" });
  expect((await mate.call("automations.get", { automationId: rule.id })).actions[1]).toEqual({ type: "webhook", url });
});

test("every id is checked against the board, with field details", async () => {
  const { a, board, col } = await setup();
  const elsewhere = await setup();
  await expect(a.call("automations.create", {
    boardId: board.id,
    trigger: { type: "column_changed", columnId: elsewhere.col("Status").id },
    actions: [
      { type: "move_to_group", groupId: elsewhere.done.id },
      { type: "set_column", columnId: col("Status").id, value: "Finished" },
      { type: "assign_person", columnId: col("Owner").id, person: elsewhere.a.userId },
      { type: "webhook", url: "http://hooks.example.com" },
      { type: "webhook", url: "https://user:pass@hooks.example.com/t" },
      { type: "set_column", columnId: col("Priority").id, value: "today" },
    ],
  })).rejects.toMatchObject({
    code: "invalid",
    details: { fields: {
      "trigger.columnId": expect.stringContaining("No column"),
      "actions.0.groupId": expect.stringContaining("No group"),
      "actions.1.value": expect.stringContaining("To Do, In Progress, Stuck, Backlog, Done"),
      "actions.2.person": expect.stringContaining("not a member"),
      "actions.3.url": "Webhooks must use https://",
      "actions.4.url": "Webhook URLs can't include a user name or password.",
      "actions.5.value": expect.stringContaining("Low"),
    } },
  });
});

test("conditions are checked for their column type", async () => {
  const { a, board, col, label } = await setup();
  const create = (conditions: { columnId: string; op: "is" | "contains" | "before"; value?: unknown }[]) =>
    a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, conditions, actions: [{ type: "post_comment", body: "x" }] });
  await expect(create([
    { columnId: col("Status").id, op: "before", value: "today" },
    { columnId: col("Due date").id, op: "is", value: "next week" },
    { columnId: col("Status").id, op: "contains", value: "Do" },
  ])).rejects.toMatchObject({ details: { fields: {
    "conditions.0.op": "before works only on date columns.",
    "conditions.1.value": `Use a date like 2026-01-31, or "today".`,
    "conditions.2.op": expect.stringContaining("contains works on"),
  } } });
  const ok = await create([{ columnId: col("Status").id, op: "is", value: label("Status", "Done") }, { columnId: col("Due date").id, op: "before", value: "today" }]);
  expect(ok.sentence).toBe("When an item is created, and only if Status is Done and Due date is before today, then post a comment");
});

test("schedule rules allow only create_item, notify after it, and webhook, with no conditions", async () => {
  const { a, board, col, label, done } = await setup();
  await expect(a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "week", days: [1], time: "09:00" },
    conditions: [{ columnId: col("Status").id, op: "is_empty" }],
    actions: [{ type: "set_column", columnId: col("Status").id, value: label("Status", "Done") }, { type: "notify", person: a.userId, message: "x" }],
  })).rejects.toMatchObject({ details: { fields: {
    conditions: "Schedule rules have no item, so they can't have conditions.",
    "actions.0.type": "Schedule rules can only create an item, notify someone, send an email, call a webhook or send the replies summary.",
    "actions.1.type": expect.stringContaining("Create an item step before it"),
  } } });
  await expect(a.call("automations.create", { boardId: board.id, trigger: { type: "schedule", every: "week", time: "09:00" }, actions: [{ type: "webhook", url: "https://a.example" }] }))
    .rejects.toMatchObject({ code: "invalid" });
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "week", days: [1], time: "09:00" },
    actions: [{ type: "create_item", groupId: done.id, name: "Weekly check-in" }, { type: "notify", person: a.userId, message: "New check-in" }],
  });
  expect(rule.sentence).toBe("Every Monday at 09:00, create the item “Weekly check-in” in Done and notify Owner");
  expect(Date.parse(rule.nextRunAt!)).toBeGreaterThan(Date.now());
});

test("the activity log keeps only the origin of webhook URLs, which every member can read", async () => {
  const { a, board } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example.com/secret-1" }] });
  await a.call("automations.update", { automationId: rule.id, actions: [{ type: "webhook", url: "https://hooks.example.com/secret-2" }] });
  await a.call("automations.delete", { automationId: rule.id });
  const rows = await db.select().from(activity).where(eq(activity.targetId, rule.id));
  expect(JSON.stringify(rows)).not.toContain("secret-");
  expect(JSON.stringify(rows)).toContain("https://hooks.example.com/…");
});

test("a column-change trigger can't watch a Files column, whose changes carry no values", async () => {
  const { a, board } = await setup();
  const files = await a.call("columns.create", { boardId: board.id, type: "files", title: "Files" });
  await expect(a.call("automations.create", {
    boardId: board.id, trigger: { type: "column_changed", columnId: files.id }, actions: [{ type: "post_comment", body: "x" }],
  })).rejects.toMatchObject({ code: "invalid", details: { fields: { "trigger.columnId": "Rules can't watch Files columns." } } });
});

test("the list shows the last run that wasn't skipped, and problems for deleted columns", async () => {
  const { a, board, col, label } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "set_column", columnId: col("Priority").id, value: label("Priority", "High") }] });
  await db.insert(automationRuns).values([
    { accountId: a.accountId, automationId: rule.id, event: {}, status: "succeeded", startedAt: new Date("2026-01-01T10:00:00Z") },
    { accountId: a.accountId, automationId: rule.id, event: {}, status: "skipped", reason: "conditions_not_met", startedAt: new Date("2026-01-02T10:00:00Z") },
  ]);
  await a.call("columns.delete", { columnId: col("Priority").id });
  const [listed] = (await a.call("automations.list", { boardId: board.id })).automations;
  expect(listed).toMatchObject({
    lastRun: { status: "succeeded", at: "2026-01-01T10:00:00.000Z" },
    sentence: "When an item is created, set a deleted column", problems: ["Action 1: the column was deleted"],
  });
  expect((await db.select().from(automations).where(eq(automations.id, rule.id)))[0]!.webhookSecret).toHaveLength(43);
});

test("another team's board and rules are not found", async () => {
  const { a, board, moveWhenDone } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, ...moveWhenDone });
  const other = await createTestAccount();
  await expect(other.call("automations.list", { boardId: board.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("automations.get", { automationId: rule.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(other.call("automations.create", { boardId: board.id, ...moveWhenDone })).rejects.toMatchObject({ code: "not_found" });
});

const forbidden = { code: "forbidden", message: "Only the person who made this rule, or an admin, can change it" };

test("only the creator or an admin can edit, switch or delete a rule", async () => {
  const { a, board, moveWhenDone } = await setup();
  const mate = await addMember(a.accountId, "member");
  const rule = await a.call("automations.create", { boardId: board.id, ...moveWhenDone });
  await expect(mate.call("automations.update", { automationId: rule.id, name: "Mine" })).rejects.toMatchObject(forbidden);
  await expect(mate.call("automations.setEnabled", { automationId: rule.id, enabled: false })).rejects.toMatchObject(forbidden);
  await expect(mate.call("automations.delete", { automationId: rule.id })).rejects.toMatchObject(forbidden);
  const theirs = await mate.call("automations.create", { boardId: board.id, ...moveWhenDone });
  expect((await mate.call("automations.update", { automationId: theirs.id, name: "Tidy" })).name).toBe("Tidy");
  expect((await a.call("automations.update", { automationId: theirs.id, name: "Tidier" })).name).toBe("Tidier");
});

test("update checks the rule again and recomputes the schedule", async () => {
  const { a, board, done, moveWhenDone } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, ...moveWhenDone });
  await expect(a.call("automations.update", { automationId: rule.id, actions: [{ type: "move_to_group", groupId: rule.id }] }))
    .rejects.toMatchObject({ code: "invalid", details: { fields: { "actions.0.groupId": expect.stringContaining("No group") } } });
  const scheduled = await a.call("automations.update", {
    automationId: rule.id, trigger: { type: "schedule", every: "day", time: "09:00" }, actions: [{ type: "create_item", groupId: done.id, name: "Daily" }],
  });
  expect(scheduled).toMatchObject({ sentence: "Every day at 09:00, create the item “Daily” in Done" });
  expect(Date.parse(scheduled.nextRunAt!)).toBeGreaterThan(Date.now());
});

test("switching a rule on clears the reason Tuesday switched it off", async () => {
  const { a, board, moveWhenDone } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, ...moveWhenDone });
  await db.update(automations).set({ enabled: false, disabledReason: CREATOR_LEFT }).where(eq(automations.id, rule.id));
  expect((await a.call("automations.get", { automationId: rule.id }))).toMatchObject({ enabled: false, disabledReason: CREATOR_LEFT });
  expect(await a.call("automations.setEnabled", { automationId: rule.id, enabled: true })).toMatchObject({ enabled: true, disabledReason: null });
  expect(await a.call("automations.setEnabled", { automationId: rule.id, enabled: false })).toMatchObject({ enabled: false, disabledReason: null });
});

test("delete removes the rule and its run history", async () => {
  const { a, board, moveWhenDone } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, ...moveWhenDone });
  await db.insert(automationRuns).values({ accountId: a.accountId, automationId: rule.id, event: {}, status: "succeeded" });
  expect(await a.call("automations.delete", { automationId: rule.id })).toEqual({ deleted: true });
  await expect(a.call("automations.get", { automationId: rule.id })).rejects.toMatchObject({ code: "not_found" });
  expect(await db.select().from(automationRuns).where(eq(automationRuns.automationId, rule.id))).toEqual([]);
});

test("runs are newest first, 50 a page, with skipped runs hidden unless asked", async () => {
  const { a, board, moveWhenDone } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, ...moveWhenDone });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship it" });
  const base = { accountId: a.accountId, automationId: rule.id, event: {}, itemId: item.id };
  const start = Date.parse("2026-01-01T00:00:00Z");
  await db.insert(automationRuns).values([
    ...Array.from({ length: 52 }, (_, i) => ({ ...base, status: "succeeded" as const, startedAt: new Date(start + i * 60_000) })),
    { ...base, status: "skipped" as const, reason: "conditions_not_met" as const, startedAt: new Date(start + 100 * 60_000) },
    {
      ...base, status: "failed" as const, startedAt: new Date(start + 200 * 60_000), error: "Step 2 (webhook): hooks.example.com answered 500",
      steps: [{ type: "move_to_group", ok: true }, { type: "webhook", ok: false, error: { code: "webhook", message: "hooks.example.com answered 500" } }],
    },
  ]);
  const first = await a.call("automations.runs", { automationId: rule.id });
  expect(first.runs).toHaveLength(50);
  expect(first.runs[0]).toMatchObject({ status: "failed", failedStep: 1, itemId: item.id, itemName: "Ship it", error: "Step 2 (webhook): hooks.example.com answered 500" });
  expect(first.runs[1]).toMatchObject({ status: "succeeded", failedStep: null, reason: null });
  expect(first.runs.some((r) => r.status === "skipped")).toBe(false);
  const second = await a.call("automations.runs", { automationId: rule.id, cursor: first.nextCursor! });
  expect(second).toMatchObject({ nextCursor: null });
  expect(second.runs).toHaveLength(3);
  const withSkipped = await a.call("automations.runs", { automationId: rule.id, includeSkipped: true });
  expect(withSkipped.runs[1]).toMatchObject({ status: "skipped", reason: "conditions_not_met" });
  await expect(a.call("automations.runs", { automationId: rule.id, cursor: "nope" })).rejects.toMatchObject({ code: "invalid" });
});

test("another team can't update, switch, delete or read the runs of a rule", async () => {
  const { a, board, moveWhenDone } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, ...moveWhenDone });
  const other = await createTestAccount();
  const gone = { code: "not_found" };
  await expect(other.call("automations.update", { automationId: rule.id, name: "x" })).rejects.toMatchObject(gone);
  await expect(other.call("automations.setEnabled", { automationId: rule.id, enabled: false })).rejects.toMatchObject(gone);
  await expect(other.call("automations.delete", { automationId: rule.id })).rejects.toMatchObject(gone);
  await expect(other.call("automations.runs", { automationId: rule.id })).rejects.toMatchObject(gone);
});

test("rules can watch a form, send email and act on another board", async () => {
  const { a, board, col, label } = await setup();
  const sales = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Sales Pipeline" });
  const form = await a.call("forms.create", { boardId: board.id, title: "Demo Request", questions: [{ columnId: "name", label: "Company", required: true }] });
  const emailing = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created", formId: form.id },
    actions: [
      { type: "send_email", to: a.userId, subject: "New demo request: {item}", body: "**{item}** asked for a demo." },
      { type: "send_email", to: col("Owner").id, subject: "s", body: "b" },
      { type: "create_item", boardId: sales.id, groupId: sales.groups[0]!.id, name: "Follow up {item}", copyValues: true },
    ],
  });
  expect(emailing.sentence).toBe("When the Demo Request form is submitted, email Owner, email the people in Owner and create the item “Follow up {item}” in Tasks on Sales Pipeline with this item's values");
  expect(emailing.problems).toEqual([]);
  const moving = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "column_changed", columnId: col("Status").id, to: label("Status", "Done") },
    actions: [{ type: "move_to_board", boardId: sales.id, groupId: sales.groups[0]!.id }],
  });
  expect(moving.sentence).toBe("When Status changes to Done, move the item to Tasks on Sales Pipeline");
  const arriving = await a.call("automations.create", { boardId: sales.id, trigger: { type: "moved_to_board", fromBoardId: board.id }, actions: [{ type: "post_comment", body: "Welcome" }] });
  expect(arriving.sentence).toBe("When an item is moved to this board from Launch, post a comment");
  const listed = await a.call("automations.list", { boardId: board.id });
  expect(listed).toMatchObject({ emailEnabled: false, forms: [{ id: form.id, title: "Demo Request" }] });
  expect(listed.boards.map((b) => [b.name, b.groups.map((g) => g.name)])).toEqual([["Launch", ["Tasks", "Done"]], ["Sales Pipeline", ["Tasks"]]]);
  const withMail = (await runAction({ db, bus, mail: { send: async () => undefined } }, {
    name: "automations.list", input: { boardId: board.id }, accountId: a.accountId, actor: a.actor,
  })) as { emailEnabled: boolean };
  expect(withMail.emailEnabled).toBe(true);
  // Deleting the other board shows up as Needs fixing.
  await a.call("boards.delete", { boardId: sales.id });
  expect((await a.call("automations.get", { automationId: moving.id })).problems).toEqual(["Action 1: the board was deleted"]);
});

test("forms, other boards and email recipients are checked against the team, with field details", async () => {
  const { a, board, col, label } = await setup();
  const other = await setup();
  const sales = await a.call("boards.create", { workspaceId: board.workspaceId, name: "Sales Pipeline" });
  await expect(a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created", formId: randomUUID() },
    actions: [
      { type: "move_to_board", boardId: other.board.id, groupId: other.board.groups[0]!.id },
      { type: "move_to_board", boardId: sales.id, groupId: board.groups[0]!.id },
      { type: "move_to_board", boardId: board.id, groupId: board.groups[0]!.id },
      { type: "create_item", boardId: sales.id, groupId: sales.groups[0]!.id, name: "x", values: { [col("Status").id]: label("Status", "Done") } },
      { type: "send_email", to: other.a.userId, subject: "s", body: "b" },
    ],
  })).rejects.toMatchObject({ code: "invalid", details: { fields: {
    "trigger.formId": expect.stringContaining("No form"),
    "actions.0.boardId": expect.stringContaining("No board"),
    "actions.1.groupId": expect.stringContaining("No group"),
    "actions.2.boardId": expect.stringContaining("That's this board"),
    "actions.3.values": expect.stringContaining("Unknown column"),
    "actions.4.to": expect.stringContaining("not a member"),
  } } });
  await expect(a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "day", time: "09:00" },
    actions: [
      { type: "create_item", groupId: board.groups[0]!.id, name: "Daily", copyValues: true },
      { type: "send_email", to: col("Owner").id, subject: "s", body: "b" },
      { type: "move_to_board", boardId: sales.id, groupId: sales.groups[0]!.id },
    ],
  })).rejects.toMatchObject({ details: { fields: {
    "actions.0.copyValues": "Schedule rules have no item to copy values from.",
    "actions.1.to": "A schedule has no item: pick a person or type an address.",
    "actions.2.type": "Schedule rules can only create an item, notify someone, send an email, call a webhook or send the replies summary.",
  } } });
  await expect(a.call("automations.create", { boardId: board.id, trigger: { type: "moved_to_board", fromBoardId: board.id }, actions: [{ type: "post_comment", body: "x" }] }))
    .rejects.toMatchObject({ details: { fields: { "trigger.fromBoardId": expect.stringContaining("Pick another board") } } });
  const daily = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "day", time: "09:00" },
    actions: [{ type: "create_item", boardId: sales.id, groupId: sales.groups[0]!.id, name: "Daily on the pipeline" }, { type: "send_email", to: a.userId, subject: "Daily", body: "Made {item}" }],
  });
  expect(daily.sentence).toBe("Every day at 09:00, create the item “Daily on the pipeline” in Tasks on Sales Pipeline and email Owner");
});

test("send_email takes a typed address or an Email column; both are checked, and a deleted Email column needs fixing", async () => {
  const { a, board } = await setup();
  const other = await setup();
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Email" });
  const theirs = await other.a.call("columns.create", { boardId: other.board.id, type: "email", title: "Email" });
  const send = (to: string) => ({ type: "send_email" as const, to, subject: "s", body: "b" });
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [send("client@acme.com"), send(email.id)] });
  expect(rule).toMatchObject({ sentence: "When an item is created, email client@acme.com and email the address in Email", problems: [] });
  await expect(a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" }, actions: [send("ana@"), send("ana@acme"), send(theirs.id)],
  })).rejects.toMatchObject({ code: "invalid", details: { fields: {
    "actions.0.to": "Enter a valid email address.",
    "actions.1.to": "Enter a valid email address.",
    // Another team's Email column isn't on this board, so it is checked as a person, and isn't one.
    "actions.2.to": expect.stringContaining("not a member"),
  } } });
  await expect(a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "day", time: "09:00" }, actions: [send(email.id), send("client@acme.com")],
  })).rejects.toMatchObject({ code: "invalid", details: { fields: { "actions.0.to": "A schedule has no item: pick a person or type an address." } } });
  await expect(a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [send(`${"a".repeat(250)}@acme.com`)] }))
    .rejects.toMatchObject({ code: "invalid" });
  await a.call("columns.delete", { columnId: email.id });
  expect((await a.call("automations.get", { automationId: rule.id })).problems).toEqual(["Action 2: the column was deleted"]);
});
