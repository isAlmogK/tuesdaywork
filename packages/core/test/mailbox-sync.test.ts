import { and, asc, eq, like } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { runJobs } from "../src/automations/runner.ts";
import { type MailboxJobPayload, jobs } from "../src/db/schema/automations.ts";
import { emailMessages, mailboxBoards, mailboxes } from "../src/db/schema/mail.ts";
import { notifications } from "../src/db/schema/my-work.ts";
import { activity } from "../src/db/schema/work.ts";
import { queueMailboxSyncs } from "../src/mailbox/due.ts";
import { BOARD_GONE } from "../src/mailbox/jobs.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { bus, createTestAccount, db, testStorage } from "./helpers.ts";

const BOX = "sales@x.test";
const DANA = { address: "dana@acme.test", name: "Dana Smith" };
beforeEach(() => fakeMail.reset());

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Company Email" });
  const acme = await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: DANA.address } });
  const box = await a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "p", boardId: board.id });
  // Every run is a later time, so the sweep finds the mailbox due again (it is checked at most once every 60 seconds).
  let minutes = 0;
  const run = (step = 2) => {
    minutes += step;
    const at = new Date(Date.now() + minutes * 60_000);
    return runJobs({ db, bus, storage: testStorage, mailboxes: testMailboxes }, { accountId: a.accountId, limit: 50, deadlineMs: 20_000, now: () => at });
  };
  const emails = () => withAccount(db, a.accountId, (tx) => tx.select().from(emailMessages).orderBy(asc(emailMessages.createdAt)));
  const mailbox = async () => (await withAccount(db, a.accountId, (tx) => tx.select().from(mailboxes).where(eq(mailboxes.id, box.id))))[0]!;
  const emailNotes = async () => (await withAccount(db, a.accountId, (tx) => tx.select().from(notifications))).filter((n) => n.kind === "email");
  const emailActivity = () => withAccount(db, a.accountId, (tx) => tx.select().from(activity).where(like(activity.action, "email.%")));
  // Connect queued a history pull for the board's addresses: run it now, so each test starts with an empty queue.
  await run();
  return { a, ws, board, email, acme, box, run, emails, mailbox, emailNotes, emailActivity };
}

test("a reply from a board address lands on its item once; mail from strangers is left in Gmail", async () => {
  const { a, acme, run, emails, mailbox, emailNotes } = await setup();
  fakeMail.deliver(BOX, { from: { address: "stranger@z.test", name: "" }, subject: "Buy now" });
  const reply = fakeMail.deliver(BOX, { from: DANA, subject: "Re: K9 records", text: "Sounds good" });
  // The check, then the reply's label job.
  expect(await run()).toMatchObject({ succeeded: 2, failed: 0, retried: 0 });
  expect(await emails()).toMatchObject([{ itemId: acme.id, messageId: reply.messageId, threadKey: reply.threadId, direction: "in", status: "received", subject: "Re: K9 records" }]);
  expect(await mailbox()).toMatchObject({ status: "active", lastError: null, cursor: { uidValidity: "1", lastUid: 2 } });
  expect((await mailbox()).lastSyncedAt).not.toBeNull();
  // No AI on this server: the label job marks it for a look and writes the Inbox entry.
  expect(await emailNotes()).toMatchObject([{ userId: a.userId, itemId: acme.id, summary: "Needs a look · Dana Smith: No AI key is set." }]);
  await run();
  expect(await emails()).toHaveLength(1);
});

test("a message in a thread already on an item follows the thread, whoever sent it", async () => {
  const { acme, run, emails } = await setup();
  fakeMail.deliver(BOX, { from: DANA, threadId: "t-1", subject: "K9 records" });
  await run();
  fakeMail.deliver(BOX, { from: { address: "boss@acme.test", name: "The Boss" }, threadId: "t-1", subject: "Re: K9 records" });
  await run();
  expect(await emails()).toMatchObject([
    { itemId: acme.id, fromAddress: "dana@acme.test" },
    { itemId: acme.id, fromAddress: "boss@acme.test", threadKey: "t-1", contactItemId: null },
  ]);
});

test("mail the mailbox sent from somewhere else is stored as sent, with no Inbox row", async () => {
  const { acme, run, emails, emailNotes, emailActivity } = await setup();
  fakeMail.deliver(BOX, { from: { address: BOX, name: "Alex" }, to: [DANA], subject: "Intro" });
  await run();
  expect(await emails()).toMatchObject([{ itemId: acme.id, direction: "out", status: "sent", sentBy: null, subject: "Intro" }]);
  expect(await emailNotes()).toEqual([]);
  expect(await emailActivity()).toMatchObject([{ action: "email.sent", actorId: null, via: "email", after: { address: "dana@acme.test", mailbox: BOX } }]);
});

test("a refused sign-in marks the mailbox as needing attention and stops the checks", async () => {
  const { run, emails, mailbox } = await setup();
  fakeMail.refuse = "Invalid credentials";
  expect(await run()).toMatchObject({ succeeded: 1, failed: 0, retried: 0 });
  expect(await mailbox()).toMatchObject({ status: "needs_attention", lastError: "Invalid credentials" });
  fakeMail.refuse = null;
  fakeMail.deliver(BOX, { from: DANA });
  expect(await run()).toMatchObject({ claimed: 0 });
  expect(await emails()).toEqual([]);
});

test("when Google can't be reached the check says so and the next one carries on from the same place", async () => {
  const { run, emails, mailbox } = await setup();
  fakeMail.deliver(BOX, { from: DANA });
  fakeMail.fail = true;
  expect(await run()).toMatchObject({ succeeded: 1, failed: 0, retried: 0 });
  expect(await mailbox()).toMatchObject({ status: "active", lastError: "Couldn't reach Google: Google is down", cursor: { lastUid: 0 } });
  fakeMail.fail = false;
  await run();
  expect(await emails()).toHaveLength(1);
  expect(await mailbox()).toMatchObject({ lastError: null, cursor: { lastUid: 1 } });
});

test("a message that can't be read is skipped and named; the ones after it are stored", async () => {
  const { run, emails, mailbox } = await setup();
  const bad = fakeMail.deliver(BOX, { from: DANA, subject: "Broken" });
  fakeMail.unreadable.add(bad.uid);
  fakeMail.deliver(BOX, { from: DANA, subject: "Fine" });
  await run();
  expect((await emails()).map((e) => e.subject)).toEqual(["Fine"]);
  expect(await mailbox()).toMatchObject({ lastError: 'Couldn\'t read "Broken" from dana@acme.test. It was skipped.', cursor: { lastUid: 2 } });
});

test("a check reads at most 200 messages; the next one carries on", async () => {
  const { run, emails, mailbox } = await setup();
  for (let i = 0; i < 200; i++) fakeMail.deliver(BOX, { from: { address: `noise${i}@z.test`, name: "" } });
  fakeMail.deliver(BOX, { from: DANA, subject: "Number 201" });
  await run();
  expect(await emails()).toEqual([]);
  expect((await mailbox()).cursor).toEqual({ uidValidity: "1", lastUid: 200 });
  await run();
  expect((await emails()).map((e) => e.subject)).toEqual(["Number 201"]);
});

test("when Google rebuilds the folder the check starts again at the newest message and pulls history", async () => {
  const { run, emails, mailbox, emailNotes } = await setup();
  fakeMail.deliver(BOX, { from: DANA, subject: "Before" });
  fakeMail.box(BOX).uidValidity = "2";
  await run();
  expect((await mailbox()).cursor).toEqual({ uidValidity: "2", lastUid: 1 });
  // The history pull stored it, quietly.
  expect((await emails()).map((e) => e.subject)).toEqual(["Before"]);
  expect(await emailNotes()).toEqual([]);
});

test("a mailbox whose board was deleted is paused until an admin picks another board", async () => {
  const { a, ws, board, box, run, mailbox } = await setup();
  await a.call("boards.delete", { boardId: board.id });
  await run();
  expect(await mailbox()).toMatchObject({ status: "paused", lastError: BOARD_GONE });
  expect((await a.call("mailboxes.list", {})).mailboxes).toMatchObject([{ boardId: null, boardName: null, status: "paused" }]);
  const other = await a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  expect(await a.call("mailboxes.update", { mailboxId: box.id, boardId: other.id })).toMatchObject({ status: "active", lastError: null, boardName: "Partners" });
});

test("a mailbox with no board stays active and stores nothing; mail that came meanwhile is read once it has a board", async () => {
  const { a, board, acme, box, run, emails, mailbox } = await setup();
  await a.call("mailboxes.update", { mailboxId: box.id, boardIds: [] });
  const reply = fakeMail.deliver(BOX, { from: DANA, subject: "Re: K9 records" });
  expect(await run()).toMatchObject({ failed: 0, retried: 0 });
  expect(await mailbox()).toMatchObject({ status: "active", lastError: null, boardId: null });
  expect(await emails()).toEqual([]);
  await a.call("mailboxes.update", { mailboxId: box.id, boardId: board.id, boardIds: [board.id] });
  await run();
  await run();
  expect(await emails()).toMatchObject([{ itemId: acme.id, messageId: reply.messageId }]);
  expect(await mailbox()).toMatchObject({ status: "active", lastError: null });
});

test("a mailbox on two boards stores a reply on the second board's item, with that board; a deleted second board is dropped", async () => {
  const { a, ws, board, box, run, emails } = await setup();
  const partners = await a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  const pEmail = await a.call("columns.create", { boardId: partners.id, type: "email", title: "Email" });
  const kennel = await a.call("items.create", { boardId: partners.id, name: "Kennel Co", values: { [pEmail.id]: "kim@kennel.test" } });
  await a.call("mailboxes.update", { mailboxId: box.id, boardIds: [board.id, partners.id] });
  await run();
  fakeMail.deliver(BOX, { from: { address: "kim@kennel.test", name: "Kim" }, subject: "Re: Partnership" });
  await run();
  expect(await emails()).toMatchObject([{ itemId: kennel.id, boardId: partners.id, subject: "Re: Partnership" }]);

  await a.call("boards.delete", { boardId: partners.id });
  await run();
  const links = await withAccount(db, a.accountId, (tx) => tx.select().from(mailboxBoards).where(eq(mailboxBoards.mailboxId, box.id)));
  expect(links.map((l) => l.boardId)).toEqual([board.id]);
  expect((await withAccount(db, a.accountId, (tx) => tx.select().from(mailboxes).where(eq(mailboxes.id, box.id))))[0]).toMatchObject({ status: "active" });
});

test("a new Email value pulls that address's history quietly: the newest 100 messages", async () => {
  const { a, board, email, run, emails, emailNotes, emailActivity } = await setup();
  for (let i = 0; i < 101; i++) fakeMail.deliver(BOX, { from: { address: "kim@kennel.test", name: "Kim" }, subject: `Old ${i}` });
  await run();
  expect(await emails()).toEqual([]);
  const kennel = await a.call("items.create", { boardId: board.id, name: "Kennel Co", values: { [email.id]: "kim@kennel.test" } });
  await run();
  const rows = await emails();
  expect(rows).toHaveLength(100);
  expect(rows.every((r) => r.itemId === kennel.id && r.direction === "in")).toBe(true);
  expect(rows.map((r) => r.subject)).not.toContain("Old 0");
  expect(await emailNotes()).toEqual([]);
  expect(await emailActivity()).toEqual([]);
});

test("a history pull that meets mail the check has not reached yet stores it with its Inbox row", async () => {
  const { a, board, email, run, emails, emailNotes } = await setup();
  // Kim writes, and her address is added before the next check. Whichever job stores her email, it is new mail.
  fakeMail.deliver(BOX, { from: { address: "kim@kennel.test", name: "Kim" }, subject: "Hello" });
  const kennel = await a.call("items.create", { boardId: board.id, name: "Kennel Co", values: { [email.id]: "kim@kennel.test" } });
  await run();
  expect((await emails()).map((e) => e.subject)).toEqual(["Hello"]);
  expect(await emailNotes()).toMatchObject([{ itemId: kennel.id, summary: "Needs a look · Kim: No AI key is set." }]);
});

test("the sweep queues one check per due mailbox, and none while one waits or email is off", async () => {
  const { a, box } = await setup();
  const at = new Date(Date.now() + 3_600_000);
  expect(await queueMailboxSyncs(db, { accountId: a.accountId, now: at, enabled: false })).toBe(0);
  expect(await queueMailboxSyncs(db, { accountId: a.accountId, now: at, enabled: true })).toBe(1);
  expect(await queueMailboxSyncs(db, { accountId: a.accountId, now: new Date(at.getTime() + 120_000), enabled: true })).toBe(0);
  const waiting = await withAccount(db, a.accountId, (tx) => tx.select().from(jobs).where(and(eq(jobs.kind, "mailbox_sync"), eq(jobs.status, "queued"))));
  expect(waiting.map((j) => j.payload as MailboxJobPayload)).toEqual([{ mailbox: "sync", mailboxId: box.id }]);
});
