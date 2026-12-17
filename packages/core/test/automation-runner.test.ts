import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { CREATOR_LEFT } from "../src/automation-text.ts";
import { claimJobs, type RunnerDeps, runJobs } from "../src/automations/runner.ts";
import type { WebhookDeps } from "../src/automations/webhook.ts";
import { member } from "../src/db/schema/auth.ts";
import { automationRuns, automations, jobs } from "../src/db/schema/automations.ts";
import { addMember, bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

function fakeWebhook(statuses: number[] = [200], gate?: () => Promise<void>) {
  const calls: { url: string; headers: Headers; body: string }[] = [];
  const deps: WebhookDeps = {
    transport: async (req) => {
      calls.push({ url: String(req.url), headers: new Headers(req.headers), body: req.body });
      const status = statuses[Math.min(calls.length - 1, statuses.length - 1)]!;
      await gate?.();
      return { status };
    },
    lookup: async () => [{ address: "93.184.216.34", family: 4 }],
    allowPrivate: false,
    timeoutMs: 1000,
  };
  return { calls, deps };
}

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const col = (title: string) => board.columns.find((c) => c.title === title && c.scope === "item")!;
  const label = (title: string, name: string) =>
    (col(title).settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === name)!.id;
  const done = await a.call("groups.create", { boardId: board.id, name: "Done" });
  const hook = fakeWebhook();
  const run = (over: Partial<RunnerDeps> = {}, now?: () => Date) =>
    runJobs({ db, bus, webhook: hook.deps, ...over }, { accountId: a.accountId, limit: 20, deadlineMs: 10_000, ...(now ? { now } : {}) });
  const comment = (body: string) =>
    a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body }] });
  return { a, board, col, label, done, hook, run, comment };
}

const runsOf = async (a: TestAccount, automationId: string) => (await a.call("automations.runs", { automationId, includeSkipped: true })).runs;

test("Status Done moves the item, as the rule's creator via automation, and the run succeeds", async () => {
  const { a, board, col, label, done, run } = await setup();
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "column_changed", columnId: col("Status").id, to: label("Status", "Done") }, actions: [{ type: "move_to_group", groupId: done.id }],
  });
  const item = await a.call("items.create", { boardId: board.id, name: "Write launch post" });
  await a.call("items.update", { itemId: item.id, values: { [col("Status").id]: label("Status", "Done") } });
  expect(await run()).toMatchObject({ claimed: 1, succeeded: 1 });
  expect((await a.call("items.get", { itemId: item.id })).groupId).toBe(done.id);
  expect(await runsOf(a, rule.id)).toMatchObject([{ status: "succeeded", itemId: item.id, steps: [{ type: "move_to_group", ok: true }], depth: 1 }]);
  const moved = (await a.call("activity.list", { targetId: item.id })).entries.find((e) => e.action === "items.move");
  expect(moved).toMatchObject({ via: "automation", actorId: a.userId, automationId: rule.id });
  expect(await run()).toMatchObject({ claimed: 0 });
});

test("set a column, assign the creator and a teammate, add a subitem and comment, with {item} and {board}", async () => {
  const { a, board, col, label, run } = await setup();
  const mate = await addMember(a.accountId);
  await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" },
    actions: [
      { type: "set_column", columnId: col("Priority").id, value: label("Priority", "High") },
      { type: "assign_person", columnId: col("Owner").id, person: "creator" },
      { type: "assign_person", columnId: col("Owner").id, person: mate.userId },
      { type: "create_subitem", name: "Check {item}" },
      { type: "post_comment", body: "Added to {board}" },
    ],
  });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  expect(await run()).toMatchObject({ succeeded: 1, failed: 0 });
  const after = await a.call("items.get", { itemId: item.id });
  expect(after.values[col("Priority").id]).toBe(label("Priority", "High"));
  expect(after.values[col("Owner").id]).toEqual([a.userId, mate.userId]);
  expect(after.subitems.map((s) => s.name)).toEqual(["Check Ship"]);
  expect((await a.call("comments.list", { itemId: item.id })).comments.map((c) => c.body)).toEqual(["Added to Launch"]);
});

test("set_column writes today's date, in the team's time zone, to a Date column", async () => {
  const { a, board, col, run } = await setup();
  await a.call("settings.setTimeZone", { timeZone: "Pacific/Kiritimati" });
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "set_column", columnId: col("Due date").id, value: "today" }],
  });
  expect(rule.sentence).toContain("today");
  const item = await a.call("items.create", { boardId: board.id, name: "New" });
  // 12:00 UTC is already the next day in Kiritimati (UTC+14).
  expect(await run({}, () => new Date("2099-01-01T12:00:00Z"))).toMatchObject({ succeeded: 1, failed: 0 });
  expect((await a.call("items.get", { itemId: item.id })).values[col("Due date").id]).toEqual({ date: "2099-01-02" });
});

test("a rule that creates items stops at depth 3 with a chain_limit run", async () => {
  const { a, board, done, run } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "create_item", groupId: done.id, name: "Next {item}" }] });
  await a.call("items.create", { boardId: board.id, name: "A" });
  expect(await run()).toMatchObject({ succeeded: 3 });
  expect((await a.call("items.list", { boardId: board.id })).items.map((i) => i.name).sort()).toEqual(["A", "Next A", "Next Next A", "Next Next Next A"]);
  expect((await runsOf(a, rule.id)).map((r) => [r.status, r.reason, r.depth]))
    .toEqual([["skipped", "chain_limit", 4], ["succeeded", null, 3], ["succeeded", null, 2], ["succeeded", null, 1]]);
});

test("conditions are checked against the item as it is when the job runs", async () => {
  const { a, board, col, label, run } = await setup();
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "column_changed", columnId: col("Status").id },
    conditions: [{ columnId: col("Priority").id, op: "is", value: label("Priority", "High") }], actions: [{ type: "post_comment", body: "High and moving" }],
  });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  await a.call("items.update", { itemId: item.id, values: { [col("Status").id]: label("Status", "Stuck") } });
  expect(await run()).toMatchObject({ skipped: 1 });
  await a.call("items.update", { itemId: item.id, values: { [col("Status").id]: label("Status", "Done") } });
  await a.call("items.update", { itemId: item.id, values: { [col("Priority").id]: label("Priority", "High") } });
  expect(await run()).toMatchObject({ succeeded: 1 });
  expect((await runsOf(a, rule.id)).map((r) => [r.status, r.reason])).toEqual([["succeeded", null], ["skipped", "conditions_not_met"]]);
});

test("a switched-off rule is skipped, a deleted rule leaves no run, a deleted item is item_gone", async () => {
  const { a, board, run, comment } = await setup();
  const off = await comment("x");
  const removed = await comment("x");
  await a.call("items.create", { boardId: board.id, name: "Ship" });
  await a.call("automations.setEnabled", { automationId: off.id, enabled: false });
  await a.call("automations.delete", { automationId: removed.id });
  expect(await run()).toMatchObject({ claimed: 2, skipped: 2 });
  expect((await runsOf(a, off.id)).map((r) => r.reason)).toEqual(["rule_off"]);
  const gone = await comment("x");
  const other = await a.call("items.create", { boardId: board.id, name: "Gone" });
  await a.call("items.delete", { itemId: other.id });
  expect(await run()).toMatchObject({ skipped: 1 });
  expect((await runsOf(a, gone.id)).map((r) => [r.reason, r.itemId])).toEqual([["item_gone", other.id]]);
});

test("5xx webhooks retry after 1, 5 and 30 minutes, then fail; finished steps don't run again", async () => {
  const { a, board, run } = await setup();
  const hook = fakeWebhook([503]);
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" },
    actions: [{ type: "post_comment", body: "Before the hook" }, { type: "webhook", url: "https://hooks.example.com/t" }],
  });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  let clock = Date.now();
  const tick = () => run({ webhook: hook.deps }, () => new Date(clock));
  expect(await tick()).toMatchObject({ retried: 1 });
  expect(await tick()).toMatchObject({ claimed: 0 });
  for (const minutes of [1, 5]) {
    clock += minutes * 60_000 + 1000;
    expect(await tick()).toMatchObject({ retried: 1 });
  }
  clock += 30 * 60_000 + 1000;
  expect(await tick()).toMatchObject({ failed: 1 });
  expect(hook.calls).toHaveLength(4);
  expect((await a.call("comments.list", { itemId: item.id })).comments).toHaveLength(1);
  expect((await runsOf(a, rule.id))[0]).toMatchObject({ status: "failed", failedStep: 1, error: "Step 2 (webhook): hooks.example.com answered 503" });
  expect((await db.select().from(jobs).where(eq(jobs.accountId, a.accountId)))[0]).toMatchObject({ status: "failed", attempts: 4 });
});

test("a 4xx answer fails at once, and a rule with a deleted column fails as Needs fixing", async () => {
  const { a, board, col, label, run } = await setup();
  const hook = fakeWebhook([404]);
  const hooked = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example.com/t" }] });
  const fixing = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "set_column", columnId: col("Priority").id, value: label("Priority", "High") }] });
  await a.call("columns.delete", { columnId: col("Priority").id });
  await a.call("items.create", { boardId: board.id, name: "Ship" });
  expect(await run({ webhook: hook.deps })).toMatchObject({ failed: 2, retried: 0 });
  expect((await runsOf(a, hooked.id))[0]).toMatchObject({ status: "failed", error: "Step 1 (webhook): hooks.example.com answered 404" });
  expect((await runsOf(a, fixing.id))[0]).toMatchObject({ status: "failed", failedStep: null, error: "Needs fixing: Action 1: the column was deleted" });
});

test("a job whose worker crashed is claimed again when its lock passes", async () => {
  const { a, board, run, comment } = await setup();
  await comment("Hello");
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  expect(await claimJobs(db, { limit: 10, accountId: a.accountId, now: new Date() })).toHaveLength(1);
  expect(await run()).toMatchObject({ claimed: 0 });
  const later = new Date(Date.now() + 3 * 60_000);
  expect(await run({}, () => later)).toMatchObject({ claimed: 1, succeeded: 1 });
  expect((await a.call("comments.list", { itemId: item.id })).comments).toHaveLength(1);
});

test("when the rule's creator has left, the run fails and the rule switches off", async () => {
  const { a, board, run } = await setup();
  const mate = await addMember(a.accountId);
  const rule = await mate.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "x" }] });
  await db.delete(member).where(and(eq(member.organizationId, a.accountId), eq(member.userId, mate.userId)));
  await a.call("items.create", { boardId: board.id, name: "Ship" });
  expect(await run()).toMatchObject({ failed: 1 });
  expect(await a.call("automations.get", { automationId: rule.id })).toMatchObject({ enabled: false, disabledReason: CREATOR_LEFT });
  expect((await runsOf(a, rule.id))[0]).toMatchObject({ status: "failed", error: CREATOR_LEFT });
});

test("notify writes an automation Inbox entry for a People column, even to whoever made the change", async () => {
  const { a, board, col, run } = await setup();
  await a.call("automations.create", { boardId: board.id, trigger: { type: "comment_added" }, actions: [{ type: "notify", person: col("Owner").id, message: "New comment on {item}" }] });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship", values: { [col("Owner").id]: [a.userId] } });
  await a.call("comments.create", { itemId: item.id, body: "Looks good" });
  expect(await run()).toMatchObject({ succeeded: 1 });
  expect((await a.call("inbox.list", {})).entries).toMatchObject([
    { kind: "automation", itemId: item.id, summary: "New comment on Ship · When a comment is added, notify the people in Owner" },
  ]);
});

test("webhooks post the rule, event, item and board, signed with the rule's secret", async () => {
  const { a, board, hook, run } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, name: "Ping", trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example.com/t" }] });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  expect(await run()).toMatchObject({ succeeded: 1 });
  const sent = hook.calls[0]!;
  expect(JSON.parse(sent.body)).toMatchObject({
    rule: { id: rule.id, name: "Ping", sentence: "When an item is created, call a webhook at hooks.example.com" },
    event: { type: "item.created", payload: { itemId: item.id } },
    item: { id: item.id, name: "Ship", subitems: [] },
    board: { id: board.id, name: "Launch" },
  });
  const { webhookSecret } = await a.call("automations.get", { automationId: rule.id });
  expect(sent.headers.get("x-tuesday-signature")).toBe(`sha256=${createHmac("sha256", webhookSecret!).update(sent.body).digest("hex")}`);
});

async function seedHistory(a: TestAccount, automationId: string) {
  const day = 86_400_000;
  const payload = { automationId, itemId: null, event: { type: "x", payload: {} }, depth: 1, steps: [] };
  await db.insert(jobs).values([
    { accountId: a.accountId, kind: "automation", status: "done", idempotencyKey: "old-done", updatedAt: new Date(Date.now() - 8 * day), payload },
    { accountId: a.accountId, kind: "automation", status: "failed", idempotencyKey: "old-failed", updatedAt: new Date(Date.now() - 8 * day), payload },
    { accountId: a.accountId, kind: "automation", status: "failed", idempotencyKey: "new-failed", payload },
  ]);
  await db.insert(automationRuns).values([
    { accountId: a.accountId, automationId, event: {}, status: "succeeded", startedAt: new Date(Date.now() - 91 * day) },
    { accountId: a.accountId, automationId, event: {}, status: "succeeded" },
  ]);
}
const jobKeys = async (a: TestAccount) =>
  (await db.select({ key: jobs.idempotencyKey }).from(jobs).where(eq(jobs.accountId, a.accountId))).map((r) => r.key).sort();

test("the runner deletes done and failed jobs after 7 days and runs after 90", async () => {
  const { a, run, comment } = await setup();
  const rule = await comment("x");
  await seedHistory(a, rule.id);
  await run();
  expect(await jobKeys(a)).toEqual(["new-failed"]);
  expect(await runsOf(a, rule.id)).toHaveLength(1);
});

test("a kick (maintenance: false) runs queued jobs only: no due schedules, no cleanup", async () => {
  const { a, board, run, comment } = await setup();
  const rule = await comment("x");
  await seedHistory(a, rule.id);
  const schedule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "hours", hours: 1 }, actions: [{ type: "create_item", groupId: board.groups[0]!.id, name: "Hourly" }],
  });
  const due = new Date(Date.now() - 60_000);
  await db.update(automations).set({ nextRunAt: due }).where(eq(automations.id, schedule.id));
  await a.call("items.create", { boardId: board.id, name: "Ship" });
  expect(await runJobs({ db, bus }, { accountId: a.accountId, limit: 20, deadlineMs: 10_000, maintenance: false })).toMatchObject({ claimed: 1, succeeded: 1 });
  expect((await a.call("automations.get", { automationId: schedule.id })).nextRunAt).toBe(due.toISOString());
  expect(await jobKeys(a)).toEqual(expect.arrayContaining(["old-done", "old-failed"]));
  expect(await runsOf(a, rule.id)).toHaveLength(3);
});

test("the deadline is checked before each job, and jobs not started stay queued", async () => {
  const { a, board, run } = await setup();
  const slow = fakeWebhook([200], () => new Promise((resolve) => setTimeout(resolve, 150)));
  await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example.com/t" }] });
  for (const name of ["A", "B", "C"]) await a.call("items.create", { boardId: board.id, name });
  expect(await runJobs({ db, bus, webhook: slow.deps }, { accountId: a.accountId, limit: 20, deadlineMs: 100 })).toMatchObject({ claimed: 1, succeeded: 1 });
  const statuses = (await db.select({ status: jobs.status, lockedUntil: jobs.lockedUntil, attempts: jobs.attempts }).from(jobs).where(eq(jobs.accountId, a.accountId)));
  expect(statuses.filter((j) => j.status === "queued")).toEqual([
    { status: "queued", lockedUntil: null, attempts: 0 }, { status: "queued", lockedUntil: null, attempts: 0 },
  ]);
  expect(await run({ webhook: slow.deps })).toMatchObject({ claimed: 2, succeeded: 2 });
});

test("a runner whose lock passed can't finish a job another runner reclaimed", async () => {
  const { a, board, run } = await setup();
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  let first = true;
  const hook = fakeWebhook([200], () => {
    if (!first) return Promise.resolve();
    first = false;
    return held;
  });
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "webhook", url: "https://hooks.example.com/t" }] });
  await a.call("items.create", { boardId: board.id, name: "Ship" });
  const slow = run({ webhook: hook.deps });
  while (hook.calls.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
  const later = new Date(Date.now() + 3 * 60_000);
  expect(await run({ webhook: hook.deps }, () => later)).toMatchObject({ claimed: 1, succeeded: 1 });
  release();
  expect(await slow).toMatchObject({ claimed: 1, succeeded: 0, skipped: 1 });
  expect(await runsOf(a, rule.id)).toMatchObject([{ status: "succeeded" }]);
  expect((await db.select().from(jobs).where(eq(jobs.accountId, a.accountId)))[0]).toMatchObject({ status: "done", attempts: 2 });
});

test("a retry after the rule's earlier actions changed starts again; after a later action changed it carries on", async () => {
  const { a, board, run } = await setup();
  const failing = fakeWebhook([503]);
  const fine = fakeWebhook([200]);
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" },
    actions: [{ type: "post_comment", body: "A" }, { type: "webhook", url: "https://hooks.example.com/t" }],
  });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  let clock = Date.now();
  const tick = (webhook: WebhookDeps) => run({ webhook }, () => new Date(clock));
  expect(await tick(failing.deps)).toMatchObject({ retried: 1 });
  // Only the webhook URL changed: the comment step it already ran is the same, so the retry carries on.
  await a.call("automations.update", { automationId: rule.id, actions: [{ type: "post_comment", body: "A" }, { type: "webhook", url: "https://hooks.example.com/u" }] });
  clock += 61_000;
  expect(await tick(failing.deps)).toMatchObject({ retried: 1 });
  expect(failing.calls.map((c) => c.url)).toEqual(["https://hooks.example.com/t", "https://hooks.example.com/u"]);
  // The first action changed: the saved step belonged to another action, so the run starts again.
  await a.call("automations.update", { automationId: rule.id, actions: [{ type: "post_comment", body: "B" }, { type: "webhook", url: "https://hooks.example.com/u" }] });
  clock += 5 * 60_000 + 1000;
  expect(await tick(fine.deps)).toMatchObject({ succeeded: 1 });
  expect((await a.call("comments.list", { itemId: item.id })).comments.map((c) => c.body)).toEqual(["A", "B"]);
  expect((await runsOf(a, rule.id))[0]).toMatchObject({ status: "succeeded", steps: [{ type: "post_comment", ok: true }, { type: "webhook", ok: true }] });
});
