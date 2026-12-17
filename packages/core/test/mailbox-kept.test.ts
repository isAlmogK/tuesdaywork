import { asc, eq, like } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { runJobs } from "../src/automations/runner.ts";
import { jobs } from "../src/db/schema/automations.ts";
import { files } from "../src/db/schema/docs.ts";
import { emailMessages, mailboxes } from "../src/db/schema/mail.ts";
import { notifications } from "../src/db/schema/my-work.ts";
import { activity } from "../src/db/schema/work.ts";
import { hasWarmupTag } from "../src/mailbox/jobs.ts";
import type { MailFull } from "../src/mailbox/types.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { bus, createTestAccount, db, testStorage } from "./helpers.ts";

const BOX = "sales@x.test";
const ME = { address: BOX, name: "Alex" };
const PAT = { address: "pat@newco.test", name: "Pat Lee" };
const SAM = { address: "sam@other.test", name: "Sam" };
beforeEach(() => fakeMail.reset());

// Every message a minute after the last, so sentAt orders them.
let clock = Date.parse("2026-12-01T09:00:00.000Z");
const at = () => new Date((clock += 60_000)).toISOString();
/** The mailbox writes to someone in a thread. */
const sent = (threadId: string, to: { address: string; name: string }, over: Partial<Omit<MailFull, "from">> = {}) =>
  fakeMail.deliver(BOX, { from: ME, to: [to], threadId, subject: "K9 records", date: at(), ...over });
/** Someone writes to the mailbox in a thread. */
const received = (threadId: string, from: { address: string; name: string }, over: Partial<Omit<MailFull, "from">> = {}) =>
  fakeMail.deliver(BOX, { from, threadId, subject: "Re: K9 records", text: "Tell me more", date: at(), ...over });

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const group = (await a.call("boards.get", { boardId: board.id })).groups[0]!;
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Company Email" });
  await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: "dana@acme.test" } });
  const box = await a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "p", boardId: board.id });
  let minutes = 0;
  const run = () => {
    minutes += 2;
    const now = new Date(Date.now() + minutes * 60_000);
    return runJobs({ db, bus, storage: testStorage, mailboxes: testMailboxes }, { accountId: a.accountId, limit: 50, deadlineMs: 20_000, now: () => now });
  };
  const emails = () => withAccount(db, a.accountId, (tx) => tx.select().from(emailMessages).orderBy(asc(emailMessages.sentAt)));
  const mailbox = async () => (await withAccount(db, a.accountId, (tx) => tx.select().from(mailboxes).where(eq(mailboxes.id, box.id))))[0]!;
  // The history pull connecting queued.
  await run();
  return { a, ws, board, group, email, box, run, emails, mailbox };
}

test("a reply from someone on no board, to mail the mailbox sent, is kept with the mailbox's message, on the board for new people", async () => {
  const s = await setup();
  const mine = sent("t-1", PAT);
  const reply = received("t-1", PAT);
  await s.run();
  expect(await s.emails()).toMatchObject([
    { messageId: mine.messageId, direction: "out", status: "sent", itemId: null, contactItemId: null, boardId: s.board.id, threadKey: "t-1" },
    { messageId: reply.messageId, direction: "in", status: "received", itemId: null, boardId: s.board.id, fromAddress: "pat@newco.test", bodyText: "Tell me more" },
  ]);
  expect(fakeMail.threadCalls).toEqual(["t-1"]);
});

test("with more than five of the mailbox's messages before the reply, the newest five are kept", async () => {
  const s = await setup();
  for (let i = 0; i < 7; i++) sent("t-1", PAT, { subject: `Follow-up ${i}` });
  received("t-1", PAT);
  await s.run();
  expect((await s.emails()).map((e) => e.subject)).toEqual(["Follow-up 2", "Follow-up 3", "Follow-up 4", "Follow-up 5", "Follow-up 6", "Re: K9 records"]);
});

test("mail from a stranger in a thread the mailbox never wrote in is not kept, and still starts the email rules", async () => {
  const s = await setup();
  const rule = await s.a.call("automations.create", {
    boardId: s.board.id, trigger: { type: "email_from_unknown" },
    actions: [{ type: "create_item", groupId: s.group.id, name: "{sender.email}", values: { [s.email.id]: "{sender.email}" } }],
  } as never);
  received("t-2", SAM, { subject: "Hello" });
  received("t-2", PAT, { subject: "Re: Hello" });
  // The rule's jobs stay queued: run the check alone.
  await runJobs({ db, bus, storage: testStorage, mailboxes: testMailboxes }, {
    accountId: s.a.accountId, limit: 1, deadlineMs: 20_000, now: () => new Date(Date.now() + 3_600_000),
  });
  expect(await s.emails()).toEqual([]);
  const queued = (await withAccount(db, s.a.accountId, (tx) => tx.select().from(jobs))).filter((j) => j.kind === "automation");
  expect(queued.map((j) => j.idempotencyKey).sort()).toEqual(
    fakeMail.box(BOX).messages.map((m) => `${rule.id}:mail:${m.messageId}`).sort(),
  );
});

test("bounces, the team's other mailboxes and mail carrying the warm-up tag are never kept; an empty tag skips nothing", async () => {
  const s = await setup();
  await s.a.call("mailboxes.connect", { address: "founder@x.test", name: "Alex", password: "p", boardId: s.board.id });
  await s.a.call("mailboxes.update", { mailboxId: s.box.id, warmupTag: "warm-ABC" });
  await s.run();
  sent("t-1", PAT);
  received("t-1", { address: "MAILER-DAEMON@google.test", name: "Mail Delivery Subsystem" }, { subject: "Delivery failed" });
  received("t-1", { address: "founder@x.test", name: "Alex" });
  received("t-1", PAT, { subject: "Re: K9 records WARM-abc" });
  received("t-1", PAT, { subject: "Re: K9 records", text: "Thanks!\n\nwarm-abc" });
  await s.run();
  expect(await s.emails()).toEqual([]);

  await s.a.call("mailboxes.update", { mailboxId: s.box.id, warmupTag: "" });
  received("t-1", PAT, { subject: "Re: K9 records", text: "Thanks!\n\nwarm-abc" });
  await s.run();
  expect((await s.emails()).map((e) => [e.direction, e.bodyText])).toEqual([["out", "Hi"], ["in", "Thanks!\n\nwarm-abc"]]);
  expect(hasWarmupTag("", "anything")).toBe(false);
  expect(hasWarmupTag(" Warm-ABC ", "x", "a warm-abc b")).toBe(true);
});

test("later mail of a kept conversation, either way, is kept without asking Google for the thread again", async () => {
  const s = await setup();
  sent("t-1", PAT);
  received("t-1", PAT);
  await s.run();
  expect(fakeMail.threadCalls).toEqual(["t-1"]);
  const answer = sent("t-1", PAT, { subject: "Re: K9 records", text: "Here you go" });
  const again = received("t-1", PAT, { subject: "Re: K9 records", text: "Got it" });
  await s.run();
  expect(fakeMail.threadCalls).toEqual(["t-1"]);
  expect((await s.emails()).slice(2)).toMatchObject([
    { messageId: answer.messageId, direction: "out", itemId: null, boardId: s.board.id },
    { messageId: again.messageId, direction: "in", itemId: null, boardId: s.board.id },
  ]);
});

test("a kept message writes no activity, no Inbox row and no file; its attachments are listed", async () => {
  const s = await setup();
  sent("t-1", PAT);
  received("t-1", PAT, { attachments: [{ name: "deck.pdf", mime: "application/pdf", size: 3, content: new Uint8Array([1, 2, 3]) }] });
  await s.run();
  const [, reply] = await s.emails();
  expect(reply).toMatchObject({ itemId: null, skippedAttachments: [{ name: "deck.pdf", size: 3 }] });
  expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(activity).where(like(activity.action, "email.%")))).toEqual([]);
  expect((await withAccount(db, s.a.accountId, (tx) => tx.select().from(notifications))).filter((n) => n.kind === "email")).toEqual([]);
  expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(files))).toEqual([]);
});

test("when an item gets the address, the history pull moves that kept conversation onto it; other kept conversations stay", async () => {
  const s = await setup();
  const partners = await s.a.call("boards.create", { workspaceId: s.ws.id, name: "Partners" });
  const contactEmail = await s.a.call("columns.create", { boardId: partners.id, scope: "subitem", type: "email", title: "Email" });
  await s.a.call("mailboxes.update", { mailboxId: s.box.id, boardIds: [s.board.id, partners.id] });
  sent("t-1", PAT);
  received("t-1", PAT);
  sent("t-2", SAM);
  received("t-2", SAM);
  await s.run();
  expect((await s.emails()).every((e) => e.itemId === null)).toBe(true);

  const newco = await s.a.call("items.create", { boardId: partners.id, name: "NewCo" });
  const pat = await s.a.call("items.create", { boardId: partners.id, parentId: newco.id, name: "Pat", values: { [contactEmail.id]: PAT.address } });
  await s.run();
  const rows = await s.emails();
  expect(rows.filter((e) => e.threadKey === "t-1")).toMatchObject([
    { direction: "out", itemId: newco.id, contactItemId: pat.id, boardId: partners.id },
    { direction: "in", itemId: newco.id, contactItemId: pat.id, boardId: partners.id },
  ]);
  expect(rows.filter((e) => e.threadKey === "t-2")).toMatchObject([
    { itemId: null, contactItemId: null, boardId: s.board.id }, { itemId: null, contactItemId: null, boardId: s.board.id },
  ]);
  // Moving them is quiet, and the history pull doesn't store them twice.
  expect(rows).toHaveLength(4);
  expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(activity).where(like(activity.action, "email.%")))).toEqual([]);
});

test("disconnecting the mailbox deletes the conversations it kept with no item; emails on items stay", async () => {
  const s = await setup();
  sent("t-1", PAT);
  received("t-1", PAT);
  const onItem = received("t-2", { address: "dana@acme.test", name: "Dana" });
  await s.run();
  expect(await s.emails()).toHaveLength(3);
  await s.a.call("mailboxes.disconnect", { mailboxId: s.box.id });
  expect((await s.emails()).map((e) => [e.messageId, e.itemId === null, e.mailboxId])).toEqual([[onItem.messageId, false, null]]);
});

test("the cursor moves with each kept message: a check that stops after one keeps it and its place", async () => {
  const s = await setup();
  sent("t-1", PAT);
  const reply = received("t-1", PAT);
  const next = received("t-3", { address: "dana@acme.test", name: "Dana" });
  fakeMail.broken.add(next.uid);
  await s.run();
  expect((await s.emails()).map((e) => e.messageId)).toContain(reply.messageId);
  expect(await s.mailbox()).toMatchObject({ cursor: { lastUid: reply.uid }, lastError: "Couldn't reach Google: Google dropped the connection" });
});
