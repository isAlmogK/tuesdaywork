import { asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, test } from "vitest";
import type { AiClient, AiJsonRequest, AiProvider, AiRuntime } from "../src/ai/client.ts";
import { summaryText } from "../src/automation-text.ts";
import { runJobs } from "../src/automations/runner.ts";
import { automations, type JobPayload, jobs } from "../src/db/schema/automations.ts";
import { emailMessages } from "../src/db/schema/mail.ts";
import { notifications } from "../src/db/schema/my-work.ts";
import { runLabel } from "../src/mailbox/label.ts";
import { queueUnknownSender, type UnknownSenderEvent } from "../src/mailbox/unknown.ts";
import type { MailFull } from "../src/mailbox/types.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { addMember, bus, createTestAccount, db, TEST_SECRET, testStorage } from "./helpers.ts";

const BOX = "sales@x.test";
const ME = { address: BOX, name: "Alex" };
const DANA = { address: "dana@acme.test", name: "Dana Smith" };

/** A fake AI that answers the label request from a script. */
const answers: unknown[] = [];
const client: AiClient = {
  async json<T>(req: AiJsonRequest<T>): Promise<T> {
    const next = answers.shift();
    if (next === undefined) throw new Error("fake AI: nothing queued");
    return req.schema.parse(next);
  },
  async check() {},
};
const provider: AiProvider = { client: () => client };
const labelAi: AiRuntime = { secret: TEST_SECRET, provider };
const answer = (label: string, reason = "", followUpOn: string | null = null) => ({ label, reason, followUpOn });

beforeEach(() => {
  fakeMail.reset();
  answers.length = 0;
});

let clock = Date.parse("2026-12-01T09:00:00.000Z");
const at = () => new Date((clock += 60_000)).toISOString();
const received = (threadId: string, from: { address: string; name: string }, over: Partial<Omit<MailFull, "from">> = {}) =>
  fakeMail.deliver(BOX, { from, threadId, subject: "Re: K9 records", text: "Tell me more", date: at(), ...over });

async function setup() {
  const a = (await createTestAccount()).via("ui");
  await a.call("settings.setAiKey", { key: "sk-ant-test-key" });
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const other = await a.call("boards.create", { workspaceId: ws.id, name: "Other" });
  const group = (await a.call("boards.get", { boardId: board.id })).groups[0]!;
  const status = board.columns.find((c) => c.title === "Status" && c.scope === "item")!;
  const labelId = (name: string) => (status.settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === name)!.id;
  const col = (type: string, title: string) => a.call("columns.create", { boardId: board.id, type, title } as never);
  const email = await col("email", "Company Email");
  const notes = await col("text", "Notes");
  const followUp = await col("date", "Follow Up");
  const acme = await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: DANA.address } });
  const box = await a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "p", boardId: board.id });
  let minutes = 0;
  const run = (o: { now?: Date } = {}) => {
    minutes += 2;
    const now = o.now ?? new Date(Date.now() + minutes * 60_000);
    return runJobs({ db, bus, storage: testStorage, mailboxes: testMailboxes, ai: labelAi }, { accountId: a.accountId, limit: 50, deadlineMs: 20_000, now: () => now });
  };
  const ruleJobs = async () => (await withAccount(db, a.accountId, (tx) => tx.select().from(jobs).orderBy(asc(jobs.createdAt))))
    .filter((j) => j.kind === "automation").map((j) => ({ key: j.idempotencyKey, payload: j.payload as JobPayload }));
  const runsOf = async (automationId: string) => (await a.call("automations.runs", { automationId, includeSkipped: true })).runs;
  const rowOf = async (messageId: string) =>
    (await withAccount(db, a.accountId, (tx) => tx.select().from(emailMessages))).find((e) => e.messageId === messageId)!;
  // The history pull connecting queued.
  await run();
  return { a, ws, board, other, group, status, labelId, email, notes, followUp, acme, box, run, ruleJobs, runsOf, rowOf };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const fieldsOf = async (p: Promise<unknown>): Promise<Record<string, string>> => {
  const err = (await p.then(() => { throw new Error("saved"); }, (e: unknown) => e)) as { code: string; details: { fields: Record<string, string> } };
  expect(err.code).toBe("invalid");
  return err.details.fields;
};

/** An email rule's create_item step with the sender's address in the Email column. */
const leadItem = (s: Setup, over: Record<string, unknown> = {}) =>
  ({ type: "create_item", groupId: s.group.id, name: "{sender.email}", values: { [s.email.id]: "{sender.email}" }, ...over });

describe("validation", () => {
  test("reply.label conditions work on email rules and reply rules only, with a label or engaged", async () => {
    const s = await setup();
    const create = (rule: Record<string, unknown>) => s.a.call("automations.create", { boardId: s.board.id, ...rule } as never);
    const engaged = { field: "reply.label", op: "is", value: "engaged" };

    const lead = await create({ trigger: { type: "email_from_unknown" }, conditions: [engaged], actions: [leadItem(s)] });
    expect(lead.sentence).toBe(`When an email arrives from someone not on this board, and only if AI reads it as Engaged, then create the item “{sender.email}” in ${s.group.name}`);
    const hot = await create({
      trigger: { type: "email_received" }, conditions: [{ field: "reply.label", op: "is", value: "hot" }, { field: "reply.label", op: "is_not", value: "needs_look" }],
      actions: [{ type: "set_column", columnId: s.status.id, value: s.labelId("In Progress") }],
    });
    expect(hot.sentence).toBe("When a reply arrives on an item, and only if AI reads it as Hot and AI does not read it as Needs a look, then set Status to In Progress");
    expect(hot.problems).toEqual([]);

    expect(await fieldsOf(create({ trigger: { type: "item_created" }, conditions: [engaged], actions: [{ type: "post_comment", body: "x" }] })))
      .toEqual({ "conditions.0.field": "AI label conditions work only on rules that start with an email or a reply." });
    expect(await fieldsOf(create({ trigger: { type: "email_received" }, conditions: [{ field: "reply.label", op: "is", value: "spam" }], actions: [{ type: "post_comment", body: "x" }] })))
      .toMatchObject({ "conditions.0.value": expect.stringContaining("engaged") });
    expect(await fieldsOf(create({ trigger: { type: "email_received" }, conditions: [{ field: "reply.label", op: "contains", value: "hot" }], actions: [{ type: "post_comment", body: "x" }] })))
      .toEqual({ "conditions.0.op": "AI label conditions use is or is not." });
    expect(await fieldsOf(create({ trigger: { type: "email_received" }, conditions: [{ field: "lookup.interest", op: "is", value: "interested" }], actions: [{ type: "post_comment", body: "x" }] })))
      .toHaveProperty("conditions.0.field");
    // A field the schema doesn't know at all.
    await expect(create({ trigger: { type: "email_received" }, conditions: [{ field: "reply.reason", op: "is", value: "x" }], actions: [{ type: "post_comment", body: "x" }] }))
      .rejects.toMatchObject({ code: "invalid" });
  });

  test("email_received takes item actions and checks another board the way item triggers do; reply_summary only on a schedule", async () => {
    const s = await setup();
    const create = (rule: Record<string, unknown>) => s.a.call("automations.create", { boardId: s.board.id, ...rule } as never);
    const otherGroup = (await s.a.call("boards.get", { boardId: s.other.id })).groups[0]!;
    const all = await create({
      trigger: { type: "email_received" },
      actions: [
        { type: "set_column", columnId: s.followUp.id, value: "{reply.follow_up}" }, { type: "set_column", columnId: s.notes.id, value: "{reply.reason}" },
        { type: "move_to_group", groupId: s.group.id }, { type: "post_comment", body: "{reply.label}: {reply.reason}" },
        { type: "create_item", boardId: s.other.id, groupId: otherGroup.id, name: "Follow up {item}" }, { type: "notify", person: s.a.userId, message: "{reply.reason}" },
      ],
    });
    expect(all.problems).toEqual([]);
    expect(await fieldsOf(create({ trigger: { type: "email_received" }, actions: [{ type: "create_item", boardId: crypto.randomUUID(), groupId: otherGroup.id, name: "x" }] })))
      .toHaveProperty("actions.0.boardId");
    expect(await fieldsOf(create({ trigger: { type: "email_received" }, actions: [{ type: "set_column", columnId: s.notes.id, value: "{reply.nothing}" }] })))
      .toHaveProperty("actions.0.value");
    expect(await fieldsOf(create({ trigger: { type: "email_received" }, actions: [{ type: "reply_summary", person: s.a.userId }] })))
      .toEqual({ "actions.0.type": "The replies summary runs on a schedule." });
    expect(await fieldsOf(create({ trigger: { type: "item_created" }, actions: [{ type: "reply_summary", person: s.a.userId }] })))
      .toEqual({ "actions.0.type": "The replies summary runs on a schedule." });

    const daily = { type: "schedule", every: "day", time: "09:00" };
    const summary = await create({ trigger: daily, actions: [{ type: "reply_summary", person: "creator" }] });
    expect(summary.sentence).toBe("Every day at 09:00, send the replies summary to the rule's creator");
    const mate = await addMember(s.a.accountId);
    expect((await create({ trigger: daily, actions: [{ type: "reply_summary", person: mate.userId }] })).sentence).toContain("send the replies summary to");
    expect(await fieldsOf(create({ trigger: daily, actions: [{ type: "reply_summary", person: "someone-else" }] }))).toHaveProperty("actions.0.person");
  });
});

/** Queues one kept reply's email rules directly, as the label job does. */
async function queueReply(s: Setup, ruleIds: string[], n: number, reply: UnknownSenderEvent["reply"]) {
  const event: UnknownSenderEvent = {
    boardId: s.board.id, mailboxId: s.box.id, mailbox: BOX, messageId: `<reply-${n}@x.test>`, threadId: `t-reply-${n}`, uid: 0,
    from: { address: `lead${n}@new.test`, name: `Lead ${n}` }, subject: `Re: K9 ${n}`, date: new Date().toISOString(), ...(reply ? { reply } : {}),
  };
  await withAccount(db, s.a.accountId, (tx) => queueUnknownSender(tx, s.a.accountId, ruleIds, event));
}

test("an email rule with \"is engaged\" runs for engaged labels and writes no run for the others or for mail no AI read", async () => {
  const s = await setup();
  const rule = await s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "email_from_unknown" }, conditions: [{ field: "reply.label", op: "is", value: "engaged" }], actions: [leadItem(s)],
  } as never);
  await queueReply(s, [rule.id], 1, { label: "hot", reason: "", followUp: null });
  await queueReply(s, [rule.id], 2, { label: "question", reason: "", followUp: null });
  await queueReply(s, [rule.id], 3, { label: "needs_look", reason: "No AI key is set.", followUp: null });
  await queueReply(s, [rule.id], 4, { label: "not_interested", reason: "No budget", followUp: null });
  await queueReply(s, [rule.id], 5, undefined);
  await s.run();
  const runs = await s.runsOf(rule.id);
  expect(runs.map((r) => r.status)).toEqual(["succeeded", "succeeded", "succeeded"]);
  expect(runs.map((r) => r.itemName).sort()).toEqual(["lead1@new.test", "lead2@new.test", "lead3@new.test"]);
  // The two that didn't run are done all the same.
  expect((await withAccount(db, s.a.accountId, (tx) => tx.select().from(jobs))).filter((j) => j.kind === "automation").every((j) => j.status === "done")).toBe(true);
});

test("someone who asked to be removed becomes no lead, from a rule for engaged replies or from one for Not interested", async () => {
  const s = await setup();
  const rule = async (value: string) => s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "email_from_unknown" }, conditions: [{ field: "reply.label", op: "is", value }], actions: [leadItem(s)],
  } as never);
  const ids = [(await rule("engaged")).id, (await rule("not_interested")).id];
  await queueReply(s, ids, 1, { label: "remove_me", reason: "Asks to be taken off the list", followUp: null });
  await queueReply(s, ids, 2, { label: "not_interested", reason: "No budget", followUp: null });
  await s.run();
  expect((await s.a.call("items.list", { boardId: s.board.id })).items.map((i) => i.name).filter((n) => n.startsWith("lead"))).toEqual(["lead2@new.test"]);
});

test("an email rule fills the reply's label, reason and follow-up day", async () => {
  const s = await setup();
  const rule = await s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "email_from_unknown" },
    actions: [
      leadItem(s, { name: "{reply.label}: {sender.name}", values: { [s.email.id]: "{sender.email}", [s.notes.id]: "{reply.reason}", [s.followUp.id]: "{reply.follow_up}" } }),
      { type: "notify", person: s.a.userId, message: "New lead: {item} replied. {reply.reason}" },
    ],
  } as never);
  await queueReply(s, [rule.id], 1, { label: "not_now", reason: "Write again in March", followUp: "2027-03-01" });
  await queueReply(s, [rule.id], 2, { label: "hot", reason: "", followUp: null });
  await s.run();
  const all = (await s.a.call("items.list", { boardId: s.board.id })).items;
  const later = all.find((i) => i.name === "Not now: Lead 1")!;
  expect(later.values).toMatchObject({ [s.notes.id]: "Write again in March", [s.followUp.id]: { date: "2027-03-01" } });
  const hot = all.find((i) => i.name === "Hot: Lead 2")!;
  // No reason and no follow-up day: both are left unset.
  expect(hot.values[s.notes.id]).toBeUndefined();
  expect(hot.values[s.followUp.id]).toBeUndefined();
  const inbox = await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications).orderBy(asc(notifications.createdAt)));
  expect(inbox.map((n) => n.summary.split(" · ")[0]).sort()).toEqual(["New lead: Hot: Lead 2 replied.", "New lead: Not now: Lead 1 replied. Write again in March"]);
});

test("email_received: the label job queues it once per rule and message for a reply on an item of the rule's board, and its conditions decide", async () => {
  const s = await setup();
  const working = s.labelId("In Progress");
  const rule = await s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "email_received" }, conditions: [{ field: "reply.label", op: "is", value: "hot" }],
    actions: [{ type: "set_column", columnId: s.status.id, value: working }, { type: "set_column", columnId: s.followUp.id, value: "{reply.follow_up}" }],
  } as never);
  const elsewhere = await s.a.call("automations.create", { boardId: s.other.id, trigger: { type: "email_received" }, actions: [{ type: "post_comment", body: "x" }] } as never);
  const off = await s.a.call("automations.create", { boardId: s.board.id, enabled: false, trigger: { type: "email_received" }, actions: [{ type: "post_comment", body: "x" }] } as never);

  const reply = received("t-1", DANA, { subject: "Re: Pricing" });
  answers.push(answer("hot", "Asks for pricing"));
  await s.run();
  const row = await s.rowOf(reply.messageId);
  await runLabel({ db, bus, ai: labelAi }, s.a.accountId, row.id, new Date());
  const keys = (await s.ruleJobs()).map((j) => j.key);
  expect(keys).toEqual([`${rule.id}:reply:${row.id}`]);
  expect(keys.some((k) => k.startsWith(elsewhere.id) || k.startsWith(off.id))).toBe(false);
  const acme = await s.a.call("items.get", { itemId: s.acme.id });
  expect(acme.values[s.status.id]).toBe(working);
  // The reply named no follow-up day: the Date column is left as it was.
  expect(acme.values[s.followUp.id]).toBeUndefined();
  expect(await s.runsOf(rule.id)).toMatchObject([{ status: "succeeded", itemId: s.acme.id, summary: "Reply from dana@acme.test: Re: Pricing" }]);

  // An interested reply: no run at all.
  received("t-2", DANA);
  answers.push(answer("interested", "Sounds keen"));
  await s.run();
  expect(await s.runsOf(rule.id)).toHaveLength(1);
  expect(await s.ruleJobs()).toHaveLength(2);
});

test("email_received fills the reply's variables in its steps", async () => {
  const s = await setup();
  const rule = await s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "email_received" },
    actions: [
      { type: "set_column", columnId: s.followUp.id, value: "{reply.follow_up}" }, { type: "set_column", columnId: s.notes.id, value: "{reply.reason}" },
      { type: "post_comment", body: "{reply.label} from {sender.name}: {reply.reason}" },
    ],
  } as never);
  received("t-1", DANA);
  answers.push(answer("not_now", "Write again in March", "2027-03-01"));
  await s.run();
  expect(await s.runsOf(rule.id)).toMatchObject([{ status: "succeeded" }]);
  const acme = await s.a.call("items.get", { itemId: s.acme.id });
  expect(acme.values).toMatchObject({ [s.followUp.id]: { date: "2027-03-01" }, [s.notes.id]: "Write again in March" });
  const comments = (await s.a.call("comments.list", { itemId: s.acme.id })).comments;
  expect(comments.map((c) => c.body)).toEqual(["Not now from Dana Smith: Write again in March"]);
});

describe("the replies summary", () => {
  it("reads as a line of counts in the label order, with up to three reasons after not interested", () => {
    expect(summaryText("Pipeline", { hot: 1 }, [])).toBe("Pipeline: 1 reply. 1 hot.");
    expect(summaryText("Pipeline", { not_interested: 4, hot: 2, needs_look: 1, auto_reply: 1 }, ["No budget", "", "Has a vendor", "Too small", "Retired"]))
      .toBe("Pipeline: 8 replies. 2 hot, 1 needs a look, 4 not interested (No budget; Has a vendor; Too small), 1 auto-reply.");
    expect(summaryText("Pipeline", { not_interested: 1 }, [])).toBe("Pipeline: 1 reply. 1 not interested.");
    expect(summaryText("Pipeline", { remove_me: 1, not_interested: 1 }, ["No budget"])).toBe("Pipeline: 2 replies. 1 not interested (No budget), 1 asked to be removed.");
  });

  async function summarySetup() {
    const s = await setup();
    const mate = await addMember(s.a.accountId);
    const rule = await s.a.call("automations.create", {
      boardId: s.board.id, trigger: { type: "schedule", every: "day", time: "09:00" }, actions: [{ type: "reply_summary", person: mate.userId }],
    } as never);
    const now = Date.now();
    const ago = (hours: number) => new Date(now - hours * 3_600_000);
    const msg = (thread: string, hours: number, over: Partial<typeof emailMessages.$inferInsert> = {}) => ({
      accountId: s.a.accountId, mailboxId: s.box.id, mailboxAddress: BOX, itemId: null, boardId: s.board.id, threadKey: thread,
      messageId: `<${thread}-${hours}@x.test>`, direction: "in" as const, fromAddress: `${thread}@lead.test`, sentAt: ago(hours), createdAt: ago(hours), status: "received" as const, ...over,
    });
    await withAccount(db, s.a.accountId, (tx) => tx.insert(emailMessages).values([
      msg("on-item", 1, { itemId: s.acme.id, label: "hot", fromAddress: DANA.address }),
      msg("budget", 2, { label: "not_interested", labelReason: "No budget" }),
      msg("vendor", 3, { label: "not_interested", labelReason: "Has a vendor" }),
      msg("unread", 4),
      msg("asked", 30, { label: "hot" }), msg("asked", 5, { label: "question" }),
      msg("old", 30, { label: "hot" }),
      msg("answered", 2, { label: "interested" }), msg("answered", 1, { direction: "out", status: "sent", fromAddress: BOX }),
      msg("elsewhere", 1, { boardId: s.other.id, label: "hot" }),
    ]));
    /** Makes the schedule due and runs it at `when`. */
    const runSchedule = async (when: Date) => {
      await db.update(automations).set({ nextRunAt: new Date(when.getTime() - 1000) }).where(eq(automations.id, rule.id));
      return s.run({ now: when });
    };
    return { ...s, mate, rule, now, runSchedule, msg };
  }

  it("counts the board's conversations by their latest received message since the last run, 24 hours the first time", async () => {
    const s = await summarySetup();
    const first = new Date(s.now + 60_000);
    await s.runSchedule(first);
    const rows = await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: s.mate.userId, kind: "summary", itemId: null, emailState: null,
      summary: "Pipeline: 6 replies. 1 hot, 1 interested, 1 question, 1 needs a look, 2 not interested (No budget; Has a vendor).",
      meta: { boardId: s.board.id, from: new Date(first.getTime() - 86_400_000).toISOString(), to: first.toISOString() },
    });
    expect(await s.runsOf(s.rule.id)).toMatchObject([{ status: "succeeded", steps: [{ type: "reply_summary", ok: true }] }]);

    const { entries } = await s.mate.call("inbox.list", {});
    expect(entries).toMatchObject([{
      kind: "summary", itemId: null, itemName: null, boardId: s.board.id, boardName: "Pipeline", summary: rows[0]!.summary,
      meta: { boardId: s.board.id, from: new Date(first.getTime() - 86_400_000).toISOString(), to: first.toISOString() },
    }]);

    // Right after: nothing new, so no entry, and a skipped run.
    await s.runSchedule(new Date(first.getTime() + 60_000));
    expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications))).toHaveLength(1);
    expect((await s.runsOf(s.rule.id))[0]).toMatchObject({ status: "skipped", reason: "no_replies" });
  });

  it("counts a reply sent before the last run that Tuesday stored after it, and leaves out old mail a history pull brought in", async () => {
    const s = await summarySetup();
    const first = new Date(s.now + 60_000);
    await s.runSchedule(first);
    const after = new Date(first.getTime() + 30_000);
    await withAccount(db, s.a.accountId, (tx) => tx.insert(emailMessages).values([
      // Sent two minutes before the first run, stored half a minute after it, then read.
      s.msg("late", 0, { sentAt: new Date(first.getTime() - 120_000), createdAt: after, label: "hot" }),
      // A history pull: stored now, sent a month ago, never read.
      s.msg("history", 0, { messageId: "<history@x.test>", sentAt: new Date(s.now - 30 * 86_400_000), createdAt: after }),
    ]));
    await s.runSchedule(new Date(first.getTime() + 120_000));
    const rows = await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications).orderBy(asc(notifications.createdAt)));
    expect(rows.map((r) => r.summary)).toEqual([expect.any(String), "Pipeline: 1 reply. 1 hot."]);
  });

  it("sends to the rule's creator for \"creator\"", async () => {
    const s = await summarySetup();
    await s.a.call("automations.update", { automationId: s.rule.id, actions: [{ type: "reply_summary", person: "creator" }] } as never);
    await s.runSchedule(new Date(s.now + 60_000));
    const rows = await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications));
    expect(rows.map((r) => r.userId)).toEqual([s.a.userId]);
  });
});
