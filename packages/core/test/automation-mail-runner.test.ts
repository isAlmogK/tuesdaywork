import { and, asc, eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { type RunnerDeps, runJobs } from "../src/automations/runner.ts";
import type { WebhookDeps } from "../src/automations/webhook.ts";
import { type JobPayload, jobs } from "../src/db/schema/automations.ts";
import { lookupSources } from "../src/db/schema/lookup.ts";
import { emailMessages } from "../src/db/schema/mail.ts";
import { notifications } from "../src/db/schema/my-work.ts";
import { queueUnknownSender } from "../src/mailbox/unknown.ts";
import { runAction } from "../src/runtime/run.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeLookup, GOOD_KEY, testLookups } from "./fake-lookup.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

const BOX = "sales@x.test";
let clock = Date.now();
beforeEach(() => {
  fakeMail.reset();
  fakeLookup.reset();
});

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const group = (await a.call("boards.get", { boardId: board.id })).groups[0]!;
  const status = board.columns.find((c) => c.title === "Status" && c.scope === "item")!;
  const done = (status.settings as { labels: { id: string; name: string }[] }).labels.find((l) => l.name === "Done")!.id;
  const col = (type: string, title: string, scope: "item" | "subitem" = "item") => a.call("columns.create", { boardId: board.id, type, title, scope } as never);
  const website = await col("link", "Website");
  const phone = await col("phone", "Company Phone");
  const followUp = await col("date", "Follow Up");
  const assigned = await col("people", "Assigned");
  const campaign = await col("text", "Campaign");
  const contactEmail = await col("email", "Email", "subitem");
  const contactTitle = await col("text", "Title", "subitem");
  await a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "abcd efgh ijkl mnop", boardId: board.id } as never);
  const { source } = await a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY });
  // Connecting checks the key with one call: count only the lookups the rules make.
  fakeLookup.calls = [];

  const hooks: { body: string }[] = [];
  const webhook: WebhookDeps = { transport: async (req) => { hooks.push({ body: req.body }); return { status: 200 }; }, lookup: async () => [{ address: "93.184.216.34", family: 4 }], allowPrivate: false, timeoutMs: 1000 };
  /** One worker pass, `seconds` after the last (61 makes the mailbox due for a check). */
  const run = (seconds = 61, over: Partial<RunnerDeps> = {}) => {
    const at = new Date((clock += seconds * 1000));
    return runJobs({ db, bus, mailboxes: testMailboxes, lookups: testLookups, webhook, ...over }, { accountId: a.accountId, limit: 30, deadlineMs: 20_000, now: () => at });
  };
  const item = { type: "create_item", groupId: group.id, name: "{lookup.company | sender.name | sender.email}" };
  const subitem = { type: "create_subitem", name: "{lookup.name | sender.name}", values: { [contactEmail.id]: "{sender.email}", [contactTitle.id]: "{lookup.title}" } };
  /** The recipe's two rules. */
  const leadRule = (over: Record<string, unknown> = {}) => a.call("automations.create", {
    boardId: board.id, name: "New lead from a cold email reply", trigger: { type: "email_from_unknown", lookup: { sourceId: source.id } },
    conditions: [
      { field: "lookup.interest", op: "is_not", value: "not_interested" }, { field: "lookup.interest", op: "is_not", value: "out_of_office" },
      { field: "lookup.interest", op: "is_not", value: "unsubscribed" },
    ],
    actions: [
      { ...item, values: { [website.id]: { url: "{lookup.website}" }, [phone.id]: "{lookup.phone}", [followUp.id]: "today", [assigned.id]: "creator", [campaign.id]: "{lookup.campaign}" } },
      subitem,
      { type: "notify", person: a.userId, message: "New lead: {item} replied" },
    ],
    ...over,
  } as never);
  const passedRule = () => a.call("automations.create", {
    boardId: board.id, name: "Not-interested replies", trigger: { type: "email_from_unknown", lookup: { sourceId: source.id } },
    conditions: [{ field: "lookup.interest", op: "is", value: "not_interested" }],
    actions: [{ ...item, values: { [status.id]: done } }, subitem],
  } as never);
  // The first check: the cursor starts at the newest message.
  await run();
  return { a, board, group, status, done, website, phone, followUp, assigned, campaign, contactEmail, contactTitle, source, hooks, run, leadRule, passedRule, item, subitem };
}

const lead = (over: Record<string, unknown> = {}) => ({
  email: "dana@acme.test", first_name: "Dana", last_name: "Smith", company_name: "Acme Kennels", job_title: "Owner", website: "acme.test", phone: "call me",
  campaign: "c1", lt_interest_status: 1, timestamp_last_reply: new Date(clock + 3_600_000).toISOString(), ...over,
});
const dana = (over: Record<string, unknown> = {}) =>
  fakeMail.deliver(BOX, { from: { address: "dana@acme.test", name: "Dana S." }, subject: "Re: K9 records", date: new Date(clock).toISOString(), ...over });
const boardItems = async (a: TestAccount, boardId: string) => (await a.call("items.list", { boardId, includeSubitems: true })).items;
const runsOf = async (a: TestAccount, automationId: string) => (await a.call("automations.runs", { automationId, includeSkipped: true })).runs;
const ruleJobs = async (a: TestAccount) => (await withAccount(db, a.accountId, (tx) => tx.select().from(jobs).orderBy(asc(jobs.createdAt)))).filter((j) => j.kind === "automation");

test("a reply from an Instantly lead becomes an item with a contact, the lookup's data and one Inbox entry", async () => {
  const s = await setup();
  const rule = await s.leadRule();
  fakeLookup.campaigns.set("c1", "K9 Q4");
  fakeLookup.leads.set("dana@acme.test", [lead()]);
  const mail = dana();
  await s.run();
  const all = await boardItems(s.a, s.board.id);
  const company = all.find((i) => i.parentId === null)!;
  const contact = all.find((i) => i.parentId === company.id)!;
  expect(company.name).toBe("Acme Kennels");
  expect(company.values).toMatchObject({
    [s.website.id]: { url: "https://acme.test" }, [s.assigned.id]: [s.a.userId], [s.campaign.id]: "K9 Q4",
  });
  expect((company.values[s.followUp.id] as { date: string }).date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // "call me" is not a phone number: the value is left unset instead of failing the step.
  expect(company.values[s.phone.id]).toBeUndefined();
  expect(contact).toMatchObject({ name: "Dana Smith", values: { [s.contactEmail.id]: "dana@acme.test", [s.contactTitle.id]: "Owner" } });

  expect(await runsOf(s.a, rule.id)).toMatchObject([{
    status: "succeeded", itemId: company.id, itemName: "Acme Kennels", summary: "Email from dana@acme.test: Re: K9 records",
    lookup: "Instantly: Dana Smith, Acme Kennels, interested", steps: [{ type: "create_item", ok: true }, { type: "create_subitem", ok: true }, { type: "notify", ok: true }],
  }]);
  // The new Email value pulled the thread onto the item, quietly: the rule's notify is the only Inbox entry.
  await s.run();
  const stored = await withAccount(db, s.a.accountId, (tx) => tx.select().from(emailMessages));
  expect(stored).toMatchObject([{ messageId: mail.messageId, itemId: company.id, contactItemId: contact.id }]);
  const inbox = await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications));
  expect(inbox).toHaveLength(1);
  expect(inbox[0]!.summary).toContain("New lead: Acme Kennels replied");
  // The lookup ran once, and the key is nowhere in the job or the run.
  expect(fakeLookup.calls.filter((c) => c.url.endsWith("/leads/list"))).toHaveLength(1);
  expect(JSON.stringify([await ruleJobs(s.a), await runsOf(s.a, rule.id)])).not.toContain(GOOD_KEY);
});

test("a sender the lookup doesn't know makes no item and no run", async () => {
  const s = await setup();
  const rule = await s.leadRule();
  fakeMail.deliver(BOX, { from: { address: "news@letters.test", name: "Weekly" }, date: new Date(clock).toISOString() });
  expect(await s.run()).toMatchObject({ failed: 0 });
  expect(await boardItems(s.a, s.board.id)).toEqual([]);
  expect(await runsOf(s.a, rule.id)).toEqual([]);
  expect((await ruleJobs(s.a)).map((j) => j.status)).toEqual(["done"]);
});

test("a not-interested reply skips the lead rule and is created as done by the other, without an Inbox entry", async () => {
  const s = await setup();
  const leads = await s.leadRule();
  const passed = await s.passedRule();
  fakeLookup.leads.set("dana@acme.test", [lead({ lt_interest_status: -1 })]);
  dana();
  await s.run();
  expect(await runsOf(s.a, leads.id)).toMatchObject([{ status: "skipped", reason: "conditions_not_met", lookup: "Instantly: Dana Smith, Acme Kennels, not interested" }]);
  expect(await runsOf(s.a, passed.id)).toMatchObject([{ status: "succeeded" }]);
  const company = (await boardItems(s.a, s.board.id)).find((i) => i.parentId === null)!;
  expect(company.values[s.status.id]).toBe(s.done);
  expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications))).toEqual([]);
});

test("without a lookup every new sender becomes an item, named from the email", async () => {
  const s = await setup();
  await s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "email_from_unknown" },
    actions: [{ type: "create_item", groupId: s.group.id, name: "{lookup.company | sender.name}" }, { type: "create_subitem", name: "{sender.name}", values: { [s.contactEmail.id]: "{sender.email}" } }],
  } as never);
  dana();
  fakeMail.deliver(BOX, { from: { address: "pat@newco.test", name: "" }, date: new Date(clock).toISOString() });
  await s.run();
  const names = (await boardItems(s.a, s.board.id)).map((i) => i.name).sort();
  // No name on the second message: the address stands in for the item and the subitem.
  expect(names).toEqual(["Dana S.", "Dana S.", "pat@newco.test", "pat@newco.test"]);
  expect(fakeLookup.calls).toEqual([]);
});

test("two messages from one new sender make one item; the second run says it is already on the board", async () => {
  const s = await setup();
  const rule = await s.leadRule();
  fakeLookup.leads.set("dana@acme.test", [lead()]);
  dana({ subject: "Re: K9 records" });
  dana({ subject: "One more thing" });
  await s.run();
  expect((await boardItems(s.a, s.board.id)).filter((i) => i.parentId === null)).toHaveLength(1);
  expect((await runsOf(s.a, rule.id)).map((r) => [r.status, r.reason]).sort()).toEqual([["skipped", "already_on_board"], ["succeeded", null]]);
});

test("createSenderItem holds back while another job for the sender has made its item, and repeats safely for its own job", async () => {
  const s = await setup();
  const rule = await s.leadRule();
  const automation = (jobId: string, input: Record<string, unknown> = {}) => runAction({ db, bus, lookups: testLookups, mailboxes: testMailboxes }, {
    name: "automations.createSenderItem", accountId: s.a.accountId, actor: { ...s.a.actor, via: "automation", automationId: rule.id, depth: 1 },
    input: { jobId, boardId: s.board.id, groupId: s.group.id, name: "Acme Kennels", address: "Dana@Acme.test", ...input },
  }) as Promise<{ created: boolean; itemId: string | null }>;
  const event = { type: "email.unknown_sender", payload: { boardId: s.board.id, from: { address: "dana@acme.test", name: "" } } };
  const [first, second] = await withAccount(db, s.a.accountId, (tx) => tx.insert(jobs).values([1, 2].map((n) => ({
    accountId: s.a.accountId, kind: "automation" as const, status: "running" as const, idempotencyKey: `test:${n}:${Date.now()}`,
    payload: { automationId: rule.id, itemId: null, event, depth: 1, steps: [] } satisfies JobPayload,
  }))).returning());
  const made = await automation(first!.id);
  expect(made.created).toBe(true);
  // The address isn't on the board yet (the subitem comes next), but the first job's row says it made the item.
  expect(await automation(second!.id)).toMatchObject({ created: false, itemId: null });
  // The same job asking again (a worker that died after the item was made) gets its item back.
  expect(await automation(first!.id)).toMatchObject({ created: true, itemId: made.itemId });
  expect((await boardItems(s.a, s.board.id)).filter((i) => i.parentId === null)).toHaveLength(1);
  // Another team's rule can't reach this team's job or board.
  const other = await createTestAccount();
  const stranger = (input: Record<string, unknown>) => runAction({ db, bus, lookups: testLookups, mailboxes: testMailboxes }, {
    name: "automations.createSenderItem", accountId: other.accountId, actor: { ...other.actor, via: "automation", automationId: rule.id, depth: 1 },
    input: { jobId: second!.id, boardId: s.board.id, groupId: s.group.id, name: "Stolen", address: "pat@newco.test", ...input },
  });
  await expect(stranger({})).rejects.toMatchObject({ code: "not_found" });
  const [theirs] = await withAccount(db, other.accountId, (tx) => tx.insert(jobs).values({
    accountId: other.accountId, kind: "automation", status: "running", idempotencyKey: `test:other:${Date.now()}`,
    payload: { automationId: rule.id, itemId: null, event, depth: 1, steps: [] } satisfies JobPayload,
  }).returning());
  await expect(stranger({ jobId: theirs!.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await boardItems(s.a, s.board.id)).filter((i) => i.parentId === null)).toHaveLength(1);
  // People and tokens can't run it.
  await expect(s.a.call("automations.createSenderItem" as never, { jobId: first!.id, boardId: s.board.id, groupId: s.group.id, name: "x", address: "x@y.test" } as never))
    .rejects.toMatchObject({ code: "forbidden" });
});

test("createSenderItem makes nothing for a sender on another of the mailbox's boards", async () => {
  const s = await setup();
  const rule = await s.leadRule();
  const ws = (await s.a.call("workspaces.list", {})).workspaces[0]!;
  const partners = await s.a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  const pEmail = await s.a.call("columns.create", { boardId: partners.id, type: "email", title: "Email" });
  await s.a.call("items.create", { boardId: partners.id, name: "Kennel Co", values: { [pEmail.id]: "kim@kennel.test" } });
  const box = (await s.a.call("mailboxes.list", {})).mailboxes[0]!;
  await s.a.call("mailboxes.update", { mailboxId: box.id, boardIds: [s.board.id, partners.id] });
  const event = { type: "email.unknown_sender", payload: { boardId: s.board.id, mailboxId: box.id, from: { address: "kim@kennel.test", name: "Kim" } } };
  const [job] = await withAccount(db, s.a.accountId, (tx) => tx.insert(jobs).values({
    accountId: s.a.accountId, kind: "automation", status: "running", idempotencyKey: `test:kim:${Date.now()}`,
    payload: { automationId: rule.id, itemId: null, event, depth: 1, steps: [] } satisfies JobPayload,
  }).returning());
  expect(await runAction({ db, bus, lookups: testLookups, mailboxes: testMailboxes }, {
    name: "automations.createSenderItem", accountId: s.a.accountId, actor: { ...s.a.actor, via: "automation", automationId: rule.id, depth: 1 },
    input: { jobId: job!.id, boardId: s.board.id, groupId: s.group.id, name: "Kennel Co", address: "kim@kennel.test" },
  })).toEqual({ created: false, itemId: null, name: null });
  expect((await boardItems(s.a, s.board.id)).filter((i) => i.parentId === null)).toHaveLength(0);
});

test("a refused key fails the run, marks the lookup and tells its admin once", async () => {
  const s = await setup();
  const rule = await s.leadRule();
  const existing = await s.a.call("items.create", { boardId: s.board.id, name: "Existing Co" });
  fakeLookup.status = 401;
  dana();
  await s.run();
  expect(await runsOf(s.a, rule.id)).toMatchObject([{ status: "failed", error: "Instantly didn't accept the key", summary: "Email from dana@acme.test: Re: K9 records", lookup: null }]);
  const [source] = await withAccount(db, s.a.accountId, (tx) => tx.select().from(lookupSources));
  expect(source).toMatchObject({ status: "needs_attention", lastError: "Instantly didn't accept the key" });
  const inbox = await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications));
  expect(inbox).toMatchObject([{ userId: s.a.userId, itemId: existing.id, summary: "Instantly needs attention: Instantly didn't accept the key. Open Settings → Email." }]);

  // The next message doesn't call Instantly again, and writes no second Inbox row.
  fakeLookup.calls = [];
  fakeMail.deliver(BOX, { from: { address: "pat@newco.test", name: "Pat" }, date: new Date(clock).toISOString() });
  await s.run();
  expect(fakeLookup.calls).toEqual([]);
  expect((await runsOf(s.a, rule.id))[0]).toMatchObject({ status: "failed", error: "Instantly needs attention: Instantly didn't accept the key" });
  expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications))).toHaveLength(1);
});

test("a busy Instantly is tried again a minute later, and the answer is not asked for twice", async () => {
  const s = await setup();
  const rule = await s.leadRule();
  fakeLookup.leads.set("dana@acme.test", [lead()]);
  fakeLookup.status = 503;
  dana();
  expect(await s.run()).toMatchObject({ retried: 1 });
  expect(await runsOf(s.a, rule.id)).toEqual([]);
  fakeLookup.status = null;
  expect(await s.run()).toMatchObject({ succeeded: expect.any(Number) });
  expect(await runsOf(s.a, rule.id)).toMatchObject([{ status: "succeeded" }]);
});

test("it waits two minutes, twice at most, for Instantly to see the reply, then goes on without an interest", async () => {
  const s = await setup();
  const passed = await s.passedRule();
  const open = await s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "email_from_unknown", lookup: { sourceId: s.source.id } },
    conditions: [{ field: "lookup.interest", op: "is_empty" }], actions: [{ ...s.item }, s.subitem],
  } as never);
  // Instantly still shows last month's "not interested" and hasn't seen today's reply.
  fakeLookup.leads.set("dana@acme.test", [lead({ lt_interest_status: -1, timestamp_last_reply: "2026-11-01T00:00:00.000Z" })]);
  dana();
  await s.run();
  const waiting = (await ruleJobs(s.a)).map((j) => ({ status: j.status, attempts: j.attempts, waits: (j.payload as JobPayload).lookupWaits }));
  expect(waiting).toEqual([{ status: "queued", attempts: 0, waits: 1 }, { status: "queued", attempts: 0, waits: 1 }]);
  await s.run(61);       // too early: the two minutes aren't over
  expect((await ruleJobs(s.a)).every((j) => (j.payload as JobPayload).lookupWaits === 1)).toBe(true);
  await s.run(61);       // second look, still not seen
  expect((await ruleJobs(s.a)).every((j) => (j.payload as JobPayload).lookupWaits === 2)).toBe(true);
  await s.run(122);      // third look: go on, with no interest
  expect(await runsOf(s.a, passed.id)).toMatchObject([{ status: "skipped", reason: "conditions_not_met" }]);
  expect(await runsOf(s.a, open.id)).toMatchObject([{ status: "succeeded", lookup: "Instantly: Dana Smith, Acme Kennels" }]);
});

test("a forced job runs the steps when the conditions are not met and when the lookup finds nobody", async () => {
  const s = await setup();
  const rule = await s.leadRule();
  const box = (await s.a.call("mailboxes.list", {})).mailboxes[0]!;
  fakeLookup.leads.set("dana@acme.test", [lead({ lt_interest_status: -1 })]);
  const event = (from: { address: string; name: string }, n: number) => ({
    boardId: s.board.id, mailboxId: box.id, mailbox: BOX, messageId: `<forced-${n}@x.test>`, threadId: `t-forced-${n}`, uid: 0, from,
    subject: "Re: K9 records", date: new Date(clock).toISOString(),
  });
  await withAccount(db, s.a.accountId, async (tx) => {
    await queueUnknownSender(tx, s.a.accountId, [rule.id], event({ address: "dana@acme.test", name: "Dana S." }, 1), { force: true });
    await queueUnknownSender(tx, s.a.accountId, [rule.id], event({ address: "pat@newco.test", name: "Pat" }, 2), { force: true });
  });
  expect((await ruleJobs(s.a)).map((j) => (j.payload as JobPayload).force)).toEqual([true, true]);
  await s.run();
  const runs = await runsOf(s.a, rule.id);
  expect(runs.map((r) => [r.status, r.itemName, r.summary, r.lookup]).sort()).toEqual([
    ["succeeded", "Acme Kennels", "Email from dana@acme.test: Re: K9 records", "Instantly: Dana Smith, Acme Kennels, not interested"],
    ["succeeded", "Pat", "Email from pat@newco.test: Re: K9 records", null],
  ]);
  // Nobody found: the lookup's variables are empty, so the names fall back to the sender's.
  const pat = (await boardItems(s.a, s.board.id)).filter((i) => i.name === "Pat");
  expect(pat.map((i) => [i.parentId === null, i.values[s.contactTitle.id]]).sort()).toEqual([[false, undefined], [true, undefined]]);
  // A job that isn't forced still skips on its conditions.
  fakeLookup.leads.set("lee@other.test", [lead({ email: "lee@other.test", lt_interest_status: -1 })]);
  fakeMail.deliver(BOX, { from: { address: "lee@other.test", name: "Lee" }, subject: "Re: K9 records", date: new Date(clock).toISOString() });
  await s.run();
  expect((await runsOf(s.a, rule.id))[0]).toMatchObject({ status: "skipped" });
});

test("a reply the AI read as engaged makes the lead even when the lookup doesn't know the sender; a rule with no AI condition still skips them", async () => {
  const s = await setup();
  const engaged = await s.leadRule({ name: "Engaged", conditions: [{ field: "reply.label", op: "is", value: "engaged" }] });
  const byLookup = await s.leadRule({ name: "By lookup" });
  const box = (await s.a.call("mailboxes.list", {})).mailboxes[0]!;
  const event = (address: string, n: number) => ({
    boardId: s.board.id, mailboxId: box.id, mailbox: BOX, messageId: `<kept-${n}@x.test>`, threadId: `t-kept-${n}`, uid: 0, from: { address, name: "Mia Chen" },
    subject: "Re: K9 records", date: new Date(clock).toISOString(), reply: { label: "hot" as const, reason: "asks for pricing", followUp: null },
  });
  await withAccount(db, s.a.accountId, async (tx) => {
    await queueUnknownSender(tx, s.a.accountId, [engaged.id], event("mia@bright.test", 1));
    await queueUnknownSender(tx, s.a.accountId, [byLookup.id], event("mia@other.test", 2));
  });
  await s.run();
  expect((await runsOf(s.a, engaged.id)).map((r) => [r.status, r.itemName, r.lookup])).toEqual([["succeeded", "Mia Chen", null]]);
  expect(await runsOf(s.a, byLookup.id)).toEqual([]);
  expect((await boardItems(s.a, s.board.id)).filter((i) => i.parentId === null).map((i) => i.name)).toEqual(["Mia Chen"]);
});

test("a webhook step carries the sender, the email and the lookup", async () => {
  const s = await setup();
  await s.leadRule({ actions: [{ ...s.item }, s.subitem, { type: "webhook", url: "https://hooks.example.com/leads" }], conditions: [] });
  fakeLookup.leads.set("dana@acme.test", [lead()]);
  const mail = dana();
  await s.run();
  const body = JSON.parse(s.hooks[0]!.body) as Record<string, unknown>;
  expect(body).toMatchObject({
    event: { type: "email.unknown_sender" }, item: { name: "Acme Kennels" }, sender: { address: "dana@acme.test", name: "Dana S." },
    email: { subject: "Re: K9 records", mailbox: BOX, messageId: mail.messageId }, lookup: { found: true, company: "Acme Kennels", interest: "interested" },
  });
});
