import { asc, eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { runJobs } from "../src/automations/runner.ts";
import { files } from "../src/db/schema/docs.ts";
import { emailMessages, mailboxes } from "../src/db/schema/mail.ts";
import { activity } from "../src/db/schema/work.ts";
import { composeBody, replySubject } from "../src/mailbox/send.ts";
import { runAction } from "../src/runtime/run.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { addMember, bus, createTestAccount, db, testStorage } from "./helpers.ts";

const BOX = "sales@x.test";
const DANA = { address: "dana@acme.test", name: "Dana Smith" };
beforeEach(() => fakeMail.reset());

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Company Email" });
  const contactEmail = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "email", title: "Email" });
  const acme = await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: DANA.address } });
  const sam = await a.call("items.create", { boardId: board.id, parentId: acme.id, name: "Sam", values: { [contactEmail.id]: "sam@acme.test" } });
  const box = await a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "p", signature: "Alex\nHarbor", boardId: board.id });
  let minutes = 0;
  const run = (step = 2) => {
    minutes += step;
    const at = new Date(Date.now() + minutes * 60_000);
    return runJobs({ db, bus, storage: testStorage, mailboxes: testMailboxes }, { accountId: a.accountId, limit: 50, deadlineMs: 20_000, now: () => at });
  };
  await run();
  // Dana's reply to a campaign email, already on the item.
  const first = fakeMail.deliver(BOX, {
    from: DANA, subject: "K9 records", text: "Sounds good", date: "2026-12-10T09:00:00.000Z",
    attachments: [{ name: "quote.pdf", mime: "application/pdf", size: 3, content: new Uint8Array([1, 2, 3]) }],
  });
  await run();
  const rows = () => withAccount(db, a.accountId, (tx) => tx.select().from(emailMessages).orderBy(asc(emailMessages.createdAt)));
  const firstId = (await rows())[0]!.id;
  return { a, ws, board, email, acme, sam, box, run, first, firstId, rows };
}

test("replySubject and composeBody", () => {
  expect(replySubject("K9 records")).toBe("Re: K9 records");
  expect(replySubject("RE: K9 records")).toBe("RE: K9 records");
  expect(composeBody("Thanks ", "", null)).toBe("Thanks");
  expect(composeBody("Thanks", "Alex\nHarbor", { fromName: "Dana Smith", fromAddress: "dana@acme.test", sentAt: new Date("2026-12-10T09:00:00Z"), bodyText: "Sounds good\nDana" }))
    .toBe("Thanks\n\nAlex\nHarbor\n\nOn 2026-12-10, Dana Smith <dana@acme.test> wrote:\n> Sounds good\n> Dana");
});

test("emails.list gives the item's threads, the board's mailboxes and the addresses it may write to", async () => {
  const { a, ws, acme, sam, box, first, firstId } = await setup();
  const out = await a.call("emails.list", { itemId: acme.id });
  expect(out.mailboxes).toEqual([{ id: box.id, address: BOX, name: "Alex", signature: "Alex\nHarbor" }]);
  // Sam is a subitem, so a person; the item's own address is not.
  expect(out.addresses).toEqual([{ address: "dana@acme.test", name: "Acme", person: false }, { address: "sam@acme.test", name: "Sam", person: true }]);
  expect(out.threads).toMatchObject([{
    threadKey: first.threadId, subject: "K9 records", mailboxId: box.id, mailboxAddress: BOX, canReply: true, lastAt: "2026-12-10T09:00:00.000Z",
    messages: [{
      id: firstId, direction: "in", status: "received", from: { address: "dana@acme.test", name: "Dana Smith" }, body: "Sounds good", autoReply: false,
      error: null, sentBy: null, files: [{ name: "quote.pdf", emailMessageId: firstId }], skippedAttachments: [],
      // No AI on this server: the label job marks it for a look.
      label: "needs_look", labelReason: "No AI key is set.",
    }],
  }]);
  // A subitem's id answers for its item.
  expect((await a.call("emails.list", { itemId: sam.id })).threads).toHaveLength(1);
  // An email's attachment stays with the email.
  await expect(a.call("files.delete", { fileId: out.threads[0]!.messages[0]!.files[0]!.id })).rejects.toMatchObject({ code: "invalid" });
  // A Markdown one can be read but not edited.
  const attached = out.threads[0]!.messages[0]!.files[0]!.id;
  await db.update(files).set({ name: "quote.md", mime: "text/markdown" }).where(eq(files.id, attached));
  expect(await a.call("files.getText", { fileId: attached })).toMatchObject({ editable: false });
  await expect(a.call("files.updateText", { fileId: attached, text: "x" })).rejects.toMatchObject({ code: "invalid" });
  const other = await a.call("boards.create", { workspaceId: ws.id, name: "No mailbox here" });
  const lone = await a.call("items.create", { boardId: other.id, name: "Lone" });
  expect(await a.call("emails.list", { itemId: lone.id })).toEqual({ mailboxes: [], addresses: [], threads: [] });
});

test("a reply goes out from the thread's mailbox, in the thread, with the signature and the quoted original", async () => {
  const { a, acme, run, first, firstId, rows } = await setup();
  const teammate = (await addMember(a.accountId)).via("mcp");
  let queued = 0;
  const sent = await teammate.callWith("emails.send", { itemId: acme.id, to: ["Dana@Acme.test"], body: "Thanks, Thursday works." , replyToMessageId: firstId }, { onJobsQueued: (n) => { queued += n; } });
  expect(sent).toMatchObject({ status: "queued", direction: "out", label: null, labelReason: "", subject: "Re: K9 records", threadKey: first.threadId, body: "Thanks, Thursday works.", sentBy: teammate.userId, from: { address: BOX, name: "Alex" }, to: [{ address: "dana@acme.test", name: "Acme" }] });
  expect(queued).toBe(1);
  expect(fakeMail.sent).toEqual([]);
  await run();
  expect(fakeMail.sent).toHaveLength(1);
  expect(fakeMail.sent[0]).toMatchObject({ address: BOX, mail: {
    from: { address: BOX, name: "Alex" }, to: ["dana@acme.test"], cc: [], subject: "Re: K9 records", inReplyTo: first.messageId, references: [first.messageId],
    text: "Thanks, Thursday works.\n\nAlex\nHarbor\n\nOn 2026-12-10, Dana Smith <dana@acme.test> wrote:\n> Sounds good",
  } });
  expect(fakeMail.sent[0]!.mail.messageId).toMatch(/^<[0-9a-f-]{36}@x\.test>$/);
  // The next check meets Google's copy of it and stores nothing new.
  await run();
  expect(await rows()).toMatchObject([{ id: firstId }, { id: sent.id, status: "sent", error: null, messageId: fakeMail.sent[0]!.mail.messageId }]);
  const log = await withAccount(db, a.accountId, (tx) => tx.select().from(activity).where(eq(activity.action, "email.sent")));
  expect(log).toMatchObject([{ actorId: teammate.userId, via: "email", targetId: acme.id, after: { subject: "Re: K9 records", address: "dana@acme.test", emailId: sent.id } }]);
});

test("a new email starts a thread that takes Google's thread id, so the lead's reply lands in it", async () => {
  const { a, acme, sam, box, run, rows } = await setup();
  const sent = await a.call("emails.send", { itemId: acme.id, to: ["sam@acme.test"], cc: ["dana@acme.test"], body: "Hi Sam", mailboxId: box.id, subject: "Intro" });
  expect(sent).toMatchObject({ subject: "Intro", contactItemId: sam.id, cc: [{ address: "dana@acme.test", name: "Acme" }] });
  expect(sent.threadKey).toMatch(/^local:/);
  await run();
  await run();
  const copy = fakeMail.box(BOX).messages.at(-1)!;
  expect((await rows()).at(-1)).toMatchObject({ id: sent.id, status: "sent", threadKey: copy.threadId });
  // Dated after the send: this test's clock runs ahead of the real one.
  fakeMail.deliver(BOX, { from: { address: "sam.personal@gmail.test", name: "Sam" }, threadId: copy.threadId, subject: "Re: Intro", date: new Date(Date.now() + 3_600_000).toISOString() });
  await run();
  const threads = (await a.call("emails.list", { itemId: acme.id })).threads;
  expect(threads[0]).toMatchObject({ threadKey: copy.threadId, subject: "Intro" });
  expect(threads[0]!.messages.map((m) => m.subject)).toEqual(["Intro", "Re: Intro"]);
});

test("an email goes only to addresses on the item, its subitems or in the thread", async () => {
  const { a, acme, box, firstId, rows } = await setup();
  await expect(a.call("emails.send", { itemId: acme.id, to: ["someone@else.test"], body: "Hi", replyToMessageId: firstId }))
    .rejects.toMatchObject({ code: "invalid", message: "someone@else.test isn't on this item. Add it to the item first.", details: { field: "to" } });
  await expect(a.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "Hi" })).rejects.toMatchObject({ code: "invalid", message: "A new email needs a mailbox and a subject." });
  await expect(a.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "Hi", mailboxId: box.id, subject: "Hello", cc: ["someone@else.test"] })).rejects.toMatchObject({ code: "invalid" });
  expect(await rows()).toHaveLength(1);
});

test("an item's board with two mailboxes offers both, the board's default first; a mailbox must work with the item's board to send", async () => {
  const { a, ws, board, acme, box } = await setup();
  const partners = await a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  const ops = await a.call("mailboxes.connect", { address: "ops@x.test", name: "Ops", password: "p", boardId: partners.id, boardIds: [partners.id, board.id] });
  const elsewhere = await a.call("mailboxes.connect", { address: "partners@x.test", name: "P", password: "p", boardId: partners.id });
  expect((await a.call("emails.list", { itemId: acme.id })).mailboxes.map((m) => m.id)).toEqual([box.id, ops.id]);
  await a.call("mailboxes.setBoardDefault", { boardId: board.id, mailboxId: ops.id });
  expect((await a.call("emails.list", { itemId: acme.id })).mailboxes.map((m) => m.id)).toEqual([ops.id, box.id]);

  const sent = await a.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "Hi", mailboxId: ops.id, subject: "Hello" });
  expect(sent).toMatchObject({ mailboxId: ops.id, mailboxAddress: "ops@x.test" });
  await expect(a.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "Hi", mailboxId: elsewhere.id, subject: "Hello" }))
    .rejects.toMatchObject({ code: "invalid", details: { field: "mailboxId" } });
});

test("a mailbox sends at most 100 emails a day from Tuesday", async () => {
  const { a, acme, box, firstId } = await setup();
  await withAccount(db, a.accountId, (tx) => tx.insert(emailMessages).values(Array.from({ length: 100 }, (_, i) => ({
    accountId: a.accountId, mailboxId: box.id, mailboxAddress: BOX, itemId: acme.id, boardId: acme.boardId, threadKey: `t-${i}`, messageId: `<cap-${i}@x.test>`,
    direction: "out" as const, fromAddress: BOX, sentAt: new Date(), status: "sent" as const, sentBy: a.userId,
  }))));
  await expect(a.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "One more", replyToMessageId: firstId }))
    .rejects.toMatchObject({ code: "rate_limited", message: "This mailbox has sent 100 emails from Tuesday today." });
});

test("a refused sign-in fails the email and flags the mailbox; after a new password it can be retried", async () => {
  const { a, acme, box, run, firstId, rows } = await setup();
  const sent = await a.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "Thanks", replyToMessageId: firstId });
  fakeMail.refuse = "Invalid credentials";
  // The send job runs before this run's check: jobs are claimed oldest run_at first, and the check's is this run's later clock.
  await run();
  expect((await rows()).at(-1)).toMatchObject({ id: sent.id, status: "failed", error: "Google refused the sign-in: Invalid credentials" });
  expect((await a.call("mailboxes.list", {})).mailboxes[0]).toMatchObject({ status: "needs_attention" });
  expect((await a.call("emails.list", { itemId: acme.id })).threads[0]).toMatchObject({ canReply: false });
  await expect(a.call("emails.retry", { messageId: sent.id })).rejects.toMatchObject({ code: "invalid", message: `${BOX} needs attention. Open Settings → Email.` });
  fakeMail.refuse = null;
  await a.call("mailboxes.update", { mailboxId: box.id, password: "new" });
  expect(await a.call("emails.retry", { messageId: sent.id })).toMatchObject({ id: sent.id, status: "queued", error: null });
  await expect(a.call("emails.retry", { messageId: sent.id })).rejects.toMatchObject({ code: "invalid", message: "Only an email that wasn't sent can be retried." });
  await run();
  expect((await rows()).at(-1)).toMatchObject({ status: "sent" });
  expect(fakeMail.sent).toHaveLength(1);
});

test("network trouble is retried after 1, 5 and 30 minutes, then the email is marked not sent", async () => {
  const { a, acme, run, firstId, rows } = await setup();
  const sent = await a.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "Thanks", replyToMessageId: firstId });
  fakeMail.fail = true;
  expect(await run()).toMatchObject({ retried: 1 });
  expect((await rows()).at(-1)).toMatchObject({ status: "queued" });
  expect(await run(2)).toMatchObject({ retried: 1 });
  expect(await run(6)).toMatchObject({ retried: 1 });
  expect(await run(31)).toMatchObject({ failed: 1 });
  expect((await rows()).at(-1)).toMatchObject({ id: sent.id, status: "failed", error: "Couldn't reach Google: Google is down" });
  fakeMail.fail = false;
  await a.call("emails.retry", { messageId: sent.id });
  await run();
  expect((await rows()).at(-1)).toMatchObject({ status: "sent" });
});

test("after the mailbox is disconnected its emails stay and can't be answered", async () => {
  const { a, acme, box, firstId } = await setup();
  await a.call("mailboxes.disconnect", { mailboxId: box.id });
  const out = await a.call("emails.list", { itemId: acme.id });
  expect(out.mailboxes).toEqual([]);
  expect(out.threads).toMatchObject([{ canReply: false, mailboxId: null, mailboxAddress: BOX }]);
  await expect(a.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "Hi", replyToMessageId: firstId }))
    .rejects.toMatchObject({ code: "invalid", message: `Connect ${BOX} to reply.` });
});

test("sending needs the secret key on the server", async () => {
  const { a, acme, firstId } = await setup();
  await expect(runAction({ db, bus }, { name: "emails.send", input: { itemId: acme.id, to: ["dana@acme.test"], body: "Hi", replyToMessageId: firstId }, accountId: a.accountId, actor: a.actor }))
    .rejects.toMatchObject({ code: "unavailable", message: "Email needs TUESDAY_SECRET_KEY on the server." });
});

/** Pat, on no board, answers mail the mailbox sent: the reply is kept with no item. Returns the kept reply's row. */
async function keptReply(s: Awaited<ReturnType<typeof setup>>) {
  const PAT = { address: "pat@newco.test", name: "Pat Lee" };
  const later = (minutes: number) => new Date(Date.parse("2026-12-11T09:00:00.000Z") + minutes * 60_000).toISOString();
  fakeMail.deliver(BOX, { from: { address: BOX, name: "Alex" }, to: [PAT], threadId: "t-kept", subject: "K9 records", text: "Hi Pat", date: later(0) });
  const reply = fakeMail.deliver(BOX, { from: PAT, threadId: "t-kept", subject: "Re: K9 records", text: "Tell me more", date: later(1) });
  await s.run();
  return (await s.rows()).find((r) => r.messageId === reply.messageId)!;
}

test("a reply in a conversation with no item goes out on its thread and mailbox, and is stored with no item", async () => {
  const s = await setup();
  const kept = await keptReply(s);
  expect(kept).toMatchObject({ itemId: null, threadKey: "t-kept" });
  const sent = await s.a.call("emails.send", { to: ["Pat@NewCo.test"], body: "Here's more.", replyToMessageId: kept.id });
  expect(sent).toMatchObject({ status: "queued", threadKey: "t-kept", subject: "Re: K9 records", mailboxId: s.box.id, contactItemId: null, to: [{ address: "pat@newco.test", name: "Pat Lee" }] });
  expect((await s.rows()).find((r) => r.id === sent.id)).toMatchObject({ itemId: null, boardId: s.board.id, mailboxId: s.box.id, threadKey: "t-kept" });
  await s.run();
  expect(fakeMail.sent).toMatchObject([{ address: BOX, mail: { to: ["pat@newco.test"], inReplyTo: kept.messageId, text: "Here's more.\n\nAlex\nHarbor\n\nOn 2026-12-11, Pat Lee <pat@newco.test> wrote:\n> Tell me more" } }]);
  expect((await s.rows()).find((r) => r.id === sent.id)).toMatchObject({ status: "sent", itemId: null });
  expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(activity).where(eq(activity.action, "email.sent")))).toEqual([]);
  // Only the people in the conversation.
  await expect(s.a.call("emails.send", { to: ["dana@acme.test"], body: "Hi", replyToMessageId: kept.id }))
    .rejects.toMatchObject({ code: "invalid", message: "dana@acme.test isn't in this conversation.", details: { field: "to" } });
});

test("without an item, a new email is refused and the daily cap still applies", async () => {
  const s = await setup();
  const kept = await keptReply(s);
  await expect(s.a.call("emails.send", { to: ["pat@newco.test"], body: "Hi", mailboxId: s.box.id, subject: "Hello" }))
    .rejects.toMatchObject({ code: "invalid", message: "A new email needs an item." });
  await withAccount(db, s.a.accountId, (tx) => tx.insert(emailMessages).values(Array.from({ length: 100 }, (_, i) => ({
    accountId: s.a.accountId, mailboxId: s.box.id, mailboxAddress: BOX, itemId: null, boardId: s.board.id, threadKey: `t-${i}`, messageId: `<cap-${i}@x.test>`,
    direction: "out" as const, fromAddress: BOX, sentAt: new Date(), status: "sent" as const, sentBy: s.a.userId,
  }))));
  await expect(s.a.call("emails.send", { to: ["pat@newco.test"], body: "One more", replyToMessageId: kept.id }))
    .rejects.toMatchObject({ code: "rate_limited" });
  // A reply to a message on an item, without the item's id, goes on the item.
  const onItem = await s.a.call("emails.send", { to: ["dana@acme.test"], body: "Hi", replyToMessageId: s.firstId }).catch((e: unknown) => e);
  expect(onItem).toMatchObject({ code: "rate_limited" });
});

test("cross-account: another team's item, email and mailbox are not found", async () => {
  const { acme, box, firstId } = await setup();
  const b = (await createTestAccount()).via("ui");
  const bws = await b.call("workspaces.create", { name: "B" });
  const bboard = await b.call("boards.create", { workspaceId: bws.id, name: "B" });
  const bemail = await b.call("columns.create", { boardId: bboard.id, type: "email", title: "Email" });
  const bitem = await b.call("items.create", { boardId: bboard.id, name: "Theirs", values: { [bemail.id]: "dana@acme.test" } });
  await expect(b.call("emails.list", { itemId: acme.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("emails.send", { itemId: acme.id, to: ["dana@acme.test"], body: "Hi", replyToMessageId: firstId })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("emails.send", { itemId: bitem.id, to: ["dana@acme.test"], body: "Hi", replyToMessageId: firstId })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("emails.send", { itemId: bitem.id, to: ["dana@acme.test"], body: "Hi", mailboxId: box.id, subject: "Hello" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("emails.retry", { messageId: firstId })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("emails.send", { to: ["dana@acme.test"], body: "Hi", replyToMessageId: firstId })).rejects.toMatchObject({ code: "not_found" });
  expect(fakeMail.sent).toEqual([]);
  expect((await withAccount(db, b.accountId, (tx) => tx.select().from(mailboxes)))).toEqual([]);
});
