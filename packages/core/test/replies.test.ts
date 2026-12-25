import { asc, eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { runJobs } from "../src/automations/runner.ts";
import { jobs, type JobPayload } from "../src/db/schema/automations.ts";
import { emailMessages, mailboxes } from "../src/db/schema/mail.ts";
import { quotedTextRemoved, replySnippet } from "../src/email-text.ts";
import type { MailFull } from "../src/mailbox/types.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeLookup, GOOD_KEY, testLookups } from "./fake-lookup.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { addMember, bus, createTestAccount, db, testStorage } from "./helpers.ts";

const BOX = "sales@x.test";
const ME = { address: BOX, name: "Alex" };
const PAT = { address: "pat@newco.test", name: "Pat Lee" };
const SAM = { address: "sam@other.test", name: "Sam" };
const DANA = { address: "dana@acme.test", name: "Dana" };
beforeEach(() => {
  fakeMail.reset();
  fakeLookup.reset();
});

// Every message a minute after the last, so sentAt orders them.
let clock = Date.parse("2026-12-01T09:00:00.000Z");
const at = () => new Date((clock += 60_000)).toISOString();
const sent = (threadId: string, to: { address: string; name: string }, over: Partial<Omit<MailFull, "from">> = {}, box = BOX) =>
  fakeMail.deliver(box, { from: { ...ME, address: box }, to: [to], threadId, subject: "K9 records", date: at(), ...over });
const received = (threadId: string, from: { address: string; name: string }, over: Partial<Omit<MailFull, "from">> = {}, box = BOX) =>
  fakeMail.deliver(box, { from, to: [{ address: box, name: "" }], threadId, subject: "Re: K9 records", text: "Tell me more", date: at(), ...over });

/** emailColumn: where the board's Email column is ("none": the board has none). */
async function setup(emailColumn: "item" | "subitem" | "none" = "item") {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const group = (await a.call("boards.get", { boardId: board.id })).groups[0]!;
  const email = emailColumn === "none" ? null : await a.call("columns.create", { boardId: board.id, scope: emailColumn, type: "email", title: "Email" });
  const acme = emailColumn === "item" ? await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email!.id]: DANA.address } }) : null;
  const box = await a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "p", signature: "Alex", boardId: board.id });
  let minutes = 0;
  const run = () => {
    minutes += 2;
    const now = new Date(Date.now() + minutes * 60_000);
    return runJobs({ db, bus, storage: testStorage, mailboxes: testMailboxes, lookups: testLookups }, { accountId: a.accountId, limit: 50, deadlineMs: 20_000, now: () => now });
  };
  const emails = () => withAccount(db, a.accountId, (tx) => tx.select().from(emailMessages).orderBy(asc(emailMessages.sentAt)));
  const rowOf = async (messageId: string) => (await emails()).find((e) => e.messageId === messageId)!;
  // The history pull connecting queued.
  await run();
  return { a, ws, board, group, email, acme, box, run, emails, rowOf };
}

/** Pat answered the mailbox (kept, no item); the mailbox answered Sam last (kept); Dana, on Acme, wrote last. */
async function threeConversations(s: Awaited<ReturnType<typeof setup>>) {
  sent("t-1", PAT);
  const pat = received("t-1", PAT, { text: "Tell me more\n\nOn Mon, Dec 1, 2026 at 9:00 AM Alex <sales@x.test> wrote:\n> Hi Pat" });
  sent("t-2", SAM);
  const sam = received("t-2", SAM, { text: "Send the deck" });
  sent("t-2", SAM, { subject: "Re: K9 records", text: "Here it is" });
  const dana = received("t-3", DANA, { subject: "Pricing", text: "What does it cost?" });
  await s.run();
  return { pat: await s.rowOf(pat.messageId), sam: await s.rowOf(sam.messageId), dana: await s.rowOf(dana.messageId) };
}

test("quotedTextRemoved leaves out the quoted email and the signature; the snippet is 160 characters at most", () => {
  expect(quotedTextRemoved("Sounds good.\n\nOn Mon, Dec 1, 2026 at 9:00 AM Alex <sales@x.test> wrote:\n> Hi Pat")).toBe("Sounds good.");
  expect(quotedTextRemoved("Call me Thursday.\n\n-- \nPat Lee\nNewCo")).toBe("Call me Thursday.");
  expect(quotedTextRemoved("Call me.\n--\nPat\n\nOn Mon, Dec 1, 2026, Alex <sales@x.test> wrote:\n> Hi")).toBe("Call me.");
  expect(quotedTextRemoved("You said:\n> ship it\nI agree.")).toBe("You said:\n> ship it\nI agree.");
  expect(replySnippet("Line one\n\n  line two  ")).toBe("Line one line two");
  expect(replySnippet("x".repeat(300))).toHaveLength(160);
});

test("replies.list has one row per conversation, newest first, from its latest message", async () => {
  const s = await setup();
  const { pat, sam, dana } = await threeConversations(s);
  const all = await s.a.call("replies.list", { view: "all" });
  expect(all).toMatchObject({ nextCursor: null, needsYou: 2 });
  expect(all.replies).toEqual([
    {
      mailboxId: s.box.id, mailboxAddress: BOX, threadKey: "t-3", messageId: dana.id, boardId: s.board.id, boardName: "Pipeline",
      itemId: s.acme!.id, itemName: "Acme", from: DANA, subject: "Pricing", snippet: "What does it cost?", lastAt: dana.sentAt.toISOString(),
      receivedLast: true, autoReply: false, done: false, count: 1,
      // No AI on this server: the label job marks it for a look.
      label: "needs_look", reason: "No AI key is set.", followUpOn: null,
    },
    expect.objectContaining({ threadKey: "t-2", messageId: sam.id, itemId: null, itemName: null, from: SAM, receivedLast: false, count: 3, snippet: "Send the deck" }),
    expect.objectContaining({
      threadKey: "t-1", messageId: pat.id, itemId: null, from: PAT, subject: "K9 records", snippet: "Tell me more", receivedLast: true, count: 2,
      lastAt: pat.sentAt.toISOString(),
    }),
  ]);
  // Needs you is the default: the conversation the mailbox answered last is left out.
  const mine = await s.a.call("replies.list", {});
  expect(mine.replies.map((r) => r.threadKey)).toEqual(["t-3", "t-1"]);
  expect(mine.needsYou).toBe(2);
});

test("Needs you leaves out an auto-reply and a done conversation, All too, Done holds it; needsYou ignores the view and the filters", async () => {
  const s = await setup();
  sent("t-1", PAT);
  received("t-1", PAT);
  sent("t-4", SAM);
  received("t-4", SAM, { subject: "Out of office", autoReply: true });
  await s.run();
  expect((await s.a.call("replies.list", {})).replies.map((r) => r.threadKey)).toEqual(["t-1"]);
  expect((await s.a.call("replies.list", { view: "all" })).replies.map((r) => [r.threadKey, r.autoReply])).toEqual([["t-4", true], ["t-1", false]]);

  expect(await s.a.call("replies.markDone", { mailboxId: s.box.id, threadKey: "t-1", done: true })).toEqual({ done: true });
  expect(await s.a.call("replies.list", {})).toEqual({ replies: [], nextCursor: null, needsYou: 0 });
  // Done has its own view: All shows only what is still open.
  expect((await s.a.call("replies.list", { view: "all" })).replies.map((r) => r.threadKey)).toEqual(["t-4"]);
  expect((await s.a.call("replies.list", { view: "done" })).replies.map((r) => [r.threadKey, r.done])).toEqual([["t-1", true]]);

  // A new message from Pat brings the conversation back.
  received("t-1", PAT, { text: "Any news?" });
  await s.run();
  const back = await s.a.call("replies.list", {});
  expect(back.replies).toMatchObject([{ threadKey: "t-1", done: false, snippet: "Any news?" }]);
  expect((await s.a.call("replies.list", { view: "all" })).replies.map((r) => r.threadKey)).toEqual(["t-1", "t-4"]);
  expect((await s.a.call("replies.list", { view: "done" })).replies).toEqual([]);
  const other = await s.a.call("boards.create", { workspaceId: s.ws.id, name: "Elsewhere" });
  expect(await s.a.call("replies.list", { view: "all", boardId: other.id })).toEqual({ replies: [], nextCursor: null, needsYou: 1 });
});

test("labels decide the views: Needs you keeps engaged and unread replies; Not interested and Auto show their labels", async () => {
  const s = await setup();
  const { pat, sam, dana } = await threeConversations(s);
  const teammate = await addMember(s.a.accountId);
  const keys = async (view: "needs_you" | "all" | "not_interested" | "auto") => (await s.a.call("replies.list", { view })).replies.map((r) => r.threadKey);
  expect(await keys("needs_you")).toEqual(["t-3", "t-1"]);
  expect(await keys("not_interested")).toEqual([]);

  expect(await teammate.call("replies.setLabel", { messageId: pat.id, label: "not_interested" })).toEqual({ label: "not_interested" });
  expect(await s.rowOf(pat.messageId)).toMatchObject({ label: "not_interested", labelSource: "member", labelReason: "" });
  await s.a.call("replies.setLabel", { messageId: dana.id, label: "hot" });
  // Sam was answered last: the view reads the label of Sam's message, not the mailbox's answer.
  await s.a.call("replies.setLabel", { messageId: sam.id, label: "out_of_office" });
  expect(await keys("needs_you")).toEqual(["t-3"]);
  expect(await keys("not_interested")).toEqual(["t-1"]);
  expect(await keys("auto")).toEqual(["t-2"]);
  // Someone who asked to be removed is under Not interested too, and needs nobody.
  await s.a.call("replies.setLabel", { messageId: pat.id, label: "remove_me" });
  expect(await keys("not_interested")).toEqual(["t-1"]);
  expect(await keys("needs_you")).toEqual(["t-3"]);
  await s.a.call("replies.setLabel", { messageId: pat.id, label: "not_interested" });
  expect(await keys("all")).toEqual(["t-3", "t-2", "t-1"]);
  const list = await s.a.call("replies.list", { view: "all" });
  expect(list.needsYou).toBe(1);
  expect(list.replies.map((r) => [r.threadKey, r.label, r.reason])).toEqual([["t-3", "hot", ""], ["t-2", "out_of_office", ""], ["t-1", "not_interested", ""]]);

  // A reply that isn't read yet counts as Needs a look.
  await withAccount(db, s.a.accountId, (tx) => tx.update(emailMessages).set({ label: null, labelSource: null }).where(eq(emailMessages.id, pat.id)));
  expect(await keys("needs_you")).toEqual(["t-3", "t-1"]);
  expect((await s.a.call("replies.get", { mailboxId: s.box.id, threadKey: "t-1" })).reply).toMatchObject({ label: null, reason: "" });

  const mine = (await s.emails()).find((e) => e.direction === "out")!;
  await expect(s.a.call("replies.setLabel", { messageId: mine.id, label: "hot" })).rejects.toMatchObject({ code: "invalid" });
});

test("an automatic reply doesn't bring a done conversation back; a message from the person does", async () => {
  const s = await setup();
  const key = { mailboxId: s.box.id, threadKey: "t-1" };
  const views = async () => Promise.all((["all", "done"] as const).map(async (view) => (await s.a.call("replies.list", { view })).replies.map((r) => r.threadKey)));
  sent("t-1", PAT);
  received("t-1", PAT, { text: "Not for us" });
  await s.run();
  await s.a.call("replies.markDone", { ...key, done: true });
  // A follow-up meets Pat's out of office: the conversation stays done, with the automatic reply as its latest.
  sent("t-1", PAT, { subject: "Re: K9 records", text: "One last try" });
  received("t-1", PAT, { subject: "Automatic reply: K9 records", text: "Away until Jan 5", autoReply: true });
  await s.run();
  expect(await views()).toEqual([[], ["t-1"]]);
  expect((await s.a.call("replies.list", { view: "done" })).replies).toMatchObject([{ done: true, autoReply: true, snippet: "Away until Jan 5" }]);
  expect((await s.a.call("replies.get", key)).reply.done).toBe(true);
  expect(await s.a.call("replies.list", {})).toMatchObject({ replies: [], needsYou: 0 });

  // Not done clears it, though the message that was marked isn't the latest received.
  expect(await s.a.call("replies.markDone", { ...key, done: false })).toEqual({ done: false });
  expect(await views()).toEqual([["t-1"], []]);
  expect((await s.a.call("replies.get", key)).reply.done).toBe(false);

  // Done again, and Pat writes: that brings it back. Read as an out of office (no header said so), it is done again.
  await s.a.call("replies.markDone", { ...key, done: true });
  received("t-1", PAT, { text: "I'm away, back in January" });
  await s.run();
  expect(await views()).toEqual([["t-1"], []]);
  const messageId = (await s.a.call("replies.get", key)).reply.messageId!;
  await s.a.call("replies.setLabel", { messageId, label: "out_of_office" });
  expect(await views()).toEqual([[], ["t-1"]]);
  await s.a.call("replies.setLabel", { messageId, label: "interested" });
  expect(await views()).toEqual([["t-1"], []]);
});

test("replies.markDone sets done on the conversation's latest received message and clears it", async () => {
  const s = await setup();
  const teammate = await addMember(s.a.accountId);
  const { sam } = await threeConversations(s);
  // The mailbox answered Sam last: done goes on Sam's message.
  await teammate.call("replies.markDone", { mailboxId: s.box.id, threadKey: "t-2", done: true });
  const marked = await s.rowOf(sam.messageId);
  expect(marked.handledBy).toBe(teammate.userId);
  expect(marked.handledAt).toBeInstanceOf(Date);
  expect((await s.emails()).filter((e) => e.handledAt !== null)).toHaveLength(1);
  // Answered last by the mailbox, done still goes by Sam's message: under Done, not All.
  expect((await s.a.call("replies.list", { view: "done" })).replies.map((r) => r.threadKey)).toEqual(["t-2"]);
  expect((await s.a.call("replies.list", { view: "all" })).replies.map((r) => r.threadKey)).toEqual(["t-3", "t-1"]);
  expect(await teammate.call("replies.markDone", { mailboxId: s.box.id, threadKey: "t-2", done: false })).toEqual({ done: false });
  expect(await s.rowOf(sam.messageId)).toMatchObject({ handledAt: null, handledBy: null });
  await expect(s.a.call("replies.markDone", { mailboxId: s.box.id, threadKey: "t-nope", done: true })).rejects.toMatchObject({ code: "not_found" });
});

test("replies.list filters by mailbox, board and period", async () => {
  const s = await setup();
  const partners = await s.a.call("boards.create", { workspaceId: s.ws.id, name: "Partners" });
  const ops = await s.a.call("mailboxes.connect", { address: "ops@x.test", name: "Ops", password: "p", boardId: partners.id });
  await s.run();
  sent("t-1", PAT);
  const early = received("t-1", PAT);
  sent("t-5", SAM, {}, "ops@x.test");
  const late = received("t-5", SAM, {}, "ops@x.test");
  await s.run();
  const keys = async (input: Record<string, unknown>) => (await s.a.call("replies.list", { view: "all", ...input })).replies.map((r) => r.threadKey);
  expect(await keys({})).toEqual(["t-5", "t-1"]);
  expect(await keys({ mailboxId: ops.id })).toEqual(["t-5"]);
  expect(await keys({ mailboxId: s.box.id })).toEqual(["t-1"]);
  expect(await keys({ boardId: partners.id })).toEqual(["t-5"]);
  expect(await keys({ boardId: s.board.id })).toEqual(["t-1"]);
  expect(await keys({ to: early.date })).toEqual(["t-1"]);
  expect(await keys({ from: late.date })).toEqual(["t-5"]);
  expect(await keys({ from: early.date, to: late.date })).toEqual(["t-5", "t-1"]);
});

test("view summary lists what a replies summary counted: done conversations too, by when the reply was stored", async () => {
  const s = await setup();
  // Mail from a month ago, stored now.
  const old = (minute: number) => new Date(Date.now() - 30 * 86_400_000 + minute * 60_000).toISOString();
  const start = new Date(Date.now() - 5_000).toISOString();
  sent("t-1", PAT, { date: old(1) });
  const pat = received("t-1", PAT, { date: old(2) });
  sent("t-2", SAM, { date: old(3) });
  received("t-2", SAM, { date: old(4) });
  sent("t-2", SAM, { subject: "Re: K9 records", date: old(5) });
  received("t-3", DANA, { subject: "Pricing", date: old(6) });
  // Nobody answered this one.
  sent("t-9", DANA, { date: old(7) });
  await s.run();
  await s.a.call("replies.markDone", { mailboxId: s.box.id, threadKey: "t-3", done: true });
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const summary = async (input: Record<string, unknown>) => (await s.a.call("replies.list", { view: "summary", ...input })).replies.map((r) => [r.threadKey, r.done]);

  // All leaves out the done conversation, and the one nobody answered (it isn't a reply, and can't be marked done).
  expect((await s.a.call("replies.list", { view: "all" })).replies.map((r) => r.threadKey)).toEqual(["t-2", "t-1"]);
  expect((await s.a.call("replies.list", { view: "done" })).replies.map((r) => r.threadKey)).toEqual(["t-3"]);
  expect(await summary({ from: old(0), to: later })).toEqual([["t-3", true], ["t-2", false], ["t-1", false]]);
  expect(await summary({ from: old(0), to: later, boardId: s.board.id })).toHaveLength(3);
  // Stored in the period but sent before it: a reply with a label counts, one never read (a history pull's old mail) doesn't.
  expect(await summary({ from: start, to: later })).toHaveLength(3);
  await withAccount(db, s.a.accountId, (tx) => tx.update(emailMessages).set({ label: null, labelSource: null }).where(eq(emailMessages.direction, "in")));
  expect(await summary({ from: start, to: later })).toEqual([]);
  await s.a.call("replies.setLabel", { messageId: (await s.rowOf(pat.messageId)).id, label: "interested" });
  expect(await summary({ from: start, to: later })).toEqual([["t-1", false]]);
  // Stored before the period.
  expect(await summary({ from: later, to: new Date(Date.now() + 7_200_000).toISOString() })).toEqual([]);
  await expect(s.a.call("replies.list", { view: "summary", from: start })).rejects.toMatchObject({ code: "invalid" });
});

test("replies.list pages by 50, newest first, with conversations that share a time", async () => {
  const s = await setup();
  const base = Date.parse("2026-11-01T09:00:00.000Z");
  await withAccount(db, s.a.accountId, (tx) => tx.insert(emailMessages).values(Array.from({ length: 55 }, (_, i) => ({
    accountId: s.a.accountId, mailboxId: s.box.id, mailboxAddress: BOX, itemId: null, boardId: s.board.id, threadKey: `p-${i}`,
    messageId: `<p-${i}@x.test>`, direction: "in" as const, fromAddress: `lead${i}@x.test`, sentAt: new Date(base + Math.floor(i / 2) * 60_000),
    status: "received" as const, subject: `Lead ${i}`,
  }))));
  const first = await s.a.call("replies.list", {});
  expect(first.replies).toHaveLength(50);
  expect(first.nextCursor).not.toBeNull();
  const second = await s.a.call("replies.list", { cursor: first.nextCursor! });
  expect(second.replies).toHaveLength(5);
  expect(second.nextCursor).toBeNull();
  const all = [...first.replies, ...second.replies];
  expect(new Set(all.map((r) => r.threadKey)).size).toBe(55);
  expect(all.map((r) => r.lastAt)).toEqual([...all.map((r) => r.lastAt)].sort().reverse());
  expect(first.needsYou).toBe(55);
  await expect(s.a.call("replies.list", { cursor: "nonsense" })).rejects.toMatchObject({ code: "invalid" });
});

test("a deleted item's conversation is left out", async () => {
  const s = await setup();
  await threeConversations(s);
  await s.a.call("items.delete", { itemId: s.acme!.id });
  const out = await s.a.call("replies.list", { view: "all" });
  expect(out.replies.map((r) => r.threadKey)).toEqual(["t-2", "t-1"]);
  expect(out.needsYou).toBe(1);
  await expect(s.a.call("replies.get", { mailboxId: s.box.id, threadKey: "t-3" })).rejects.toMatchObject({ code: "not_found" });
});

test("replies.get gives the conversation, its thread oldest first and the mailbox while it is active", async () => {
  const s = await setup();
  const { pat } = await threeConversations(s);
  const out = await s.a.call("replies.get", { mailboxId: s.box.id, threadKey: "t-1" });
  expect(out.reply).toMatchObject({ threadKey: "t-1", messageId: pat.id, itemId: null, receivedLast: true, count: 2 });
  expect(out.thread).toMatchObject({ threadKey: "t-1", subject: "K9 records", mailboxId: s.box.id, mailboxAddress: BOX, canReply: true });
  expect(out.thread.messages.map((m) => [m.direction, m.subject])).toEqual([["out", "K9 records"], ["in", "Re: K9 records"]]);
  expect(out.mailbox).toEqual({ id: s.box.id, address: BOX, name: "Alex", signature: "Alex" });
  await withAccount(db, s.a.accountId, (tx) => tx.update(mailboxes).set({ status: "paused" }).where(eq(mailboxes.id, s.box.id)));
  expect(await s.a.call("replies.get", { mailboxId: s.box.id, threadKey: "t-1" })).toMatchObject({ mailbox: null, thread: { canReply: false } });
  await expect(s.a.call("replies.get", { mailboxId: s.box.id, threadKey: "t-nope" })).rejects.toMatchObject({ code: "not_found" });
});

test("addAsLead with no rule makes an item with the address, and the next history pull moves the conversation onto it", async () => {
  const s = await setup();
  await threeConversations(s);
  const out = await s.a.call("replies.addAsLead", { mailboxId: s.box.id, threadKey: "t-1" });
  expect(out).toMatchObject({ queued: false, boardName: "Pipeline" });
  const item = await s.a.call("items.get", { itemId: out.itemId! });
  expect(item).toMatchObject({ name: "Pat Lee", boardId: s.board.id, parentId: null, values: { [s.email!.id]: PAT.address } });
  await s.run();
  expect((await s.a.call("replies.list", { view: "all" })).replies.find((r) => r.threadKey === "t-1")).toMatchObject({ itemId: item.id, itemName: "Pat Lee" });
  expect((await s.emails()).filter((e) => e.threadKey === "t-1").every((e) => e.itemId === item.id)).toBe(true);
  await expect(s.a.call("replies.addAsLead", { mailboxId: s.box.id, threadKey: "t-1" }))
    .rejects.toMatchObject({ code: "invalid", message: "This conversation is already on Pat Lee." });
  await expect(s.a.call("replies.addAsLead", { mailboxId: s.box.id, threadKey: "t-3" }))
    .rejects.toMatchObject({ code: "invalid", message: "This conversation is already on Acme." });
});

test("addAsLead asked twice before the history pull makes one item", async () => {
  const s = await setup();
  await threeConversations(s);
  const first = await s.a.call("replies.addAsLead", { mailboxId: s.box.id, threadKey: "t-1" });
  const second = await s.a.call("replies.addAsLead", { mailboxId: s.box.id, threadKey: "t-1" });
  expect(second).toEqual({ itemId: first.itemId, queued: false, boardName: "Pipeline" });
  expect((await s.a.call("items.list", { boardId: s.board.id })).items.filter((i) => i.name === "Pat Lee")).toHaveLength(1);
});

test("addAsLead puts the address on a subitem when only a subitem has an Email column, and is refused with none", async () => {
  const s = await setup("subitem");
  sent("t-1", { address: "kim@kennel.test", name: "" });
  received("t-1", { address: "kim@kennel.test", name: "" });
  await s.run();
  const out = await s.a.call("replies.addAsLead", { mailboxId: s.box.id, threadKey: "t-1" });
  // No name: the address stands in.
  const rows = (await s.a.call("items.list", { boardId: s.board.id, includeSubitems: true })).items;
  expect(rows).toMatchObject([
    { id: out.itemId, name: "kim@kennel.test", parentId: null },
    { name: "kim@kennel.test", parentId: out.itemId, values: { [s.email!.id]: "kim@kennel.test" } },
  ]);
  await s.run();
  expect((await s.emails()).every((e) => e.itemId === out.itemId)).toBe(true);

  fakeMail.reset();
  const bare = await setup("none");
  sent("t-9", PAT);
  received("t-9", PAT);
  await bare.run();
  await expect(bare.a.call("replies.addAsLead", { mailboxId: bare.box.id, threadKey: "t-9" }))
    .rejects.toMatchObject({ code: "invalid", message: "Add an Email column to Pipeline first." });
});

test("addAsLead with an email rule queues the oldest one with force, which runs past its conditions and an unknown lookup", async () => {
  const s = await setup();
  await threeConversations(s);
  const { source } = await s.a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY });
  const rule = (name: string) => s.a.call("automations.create", {
    boardId: s.board.id, name, trigger: { type: "email_from_unknown", lookup: { sourceId: source.id } },
    conditions: [{ field: "lookup.interest", op: "is", value: "interested" }],
    actions: [{ type: "create_item", groupId: s.group.id, name: "{lookup.company | sender.name}", values: { [s.email!.id]: "{sender.email}" } }],
  } as never);
  const oldest = await rule("First");
  const newer = await rule("Second");
  let queued = 0;
  expect(await s.a.callWith("replies.addAsLead", { mailboxId: s.box.id, threadKey: "t-1" }, { onJobsQueued: (n) => { queued += n; } }))
    .toEqual({ itemId: null, queued: true, boardName: "Pipeline" });
  expect(queued).toBe(1);
  // Asking again while it waits adds nothing.
  await s.a.call("replies.addAsLead", { mailboxId: s.box.id, threadKey: "t-1" });
  const waiting = (await withAccount(db, s.a.accountId, (tx) => tx.select().from(jobs))).filter((j) => j.kind === "automation");
  expect(waiting.map((j) => j.payload as JobPayload)).toMatchObject([{
    automationId: oldest.id, force: true,
    event: { payload: { from: { address: PAT.address }, reply: { label: "needs_look", reason: "No AI key is set.", followUp: null } } },
  }]);

  await s.run();
  expect((await s.a.call("automations.runs", { automationId: oldest.id, includeSkipped: true })).runs)
    .toMatchObject([{ status: "succeeded", itemName: "Pat Lee", summary: "Email from pat@newco.test: Re: K9 records", lookup: null }]);
  expect((await s.a.call("automations.runs", { automationId: newer.id, includeSkipped: true })).runs).toEqual([]);
  await s.run();
  expect((await s.a.call("replies.list", { view: "all" })).replies.find((r) => r.threadKey === "t-1")).toMatchObject({ itemName: "Pat Lee" });
});

test("cross-account: another team's mailbox, board and conversation are not found", async () => {
  const s = await setup();
  await threeConversations(s);
  const b = (await createTestAccount()).via("ui");
  const key = { mailboxId: s.box.id, threadKey: "t-1" };
  await expect(b.call("replies.list", { mailboxId: s.box.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("replies.list", { boardId: s.board.id })).rejects.toMatchObject({ code: "not_found" });
  expect(await b.call("replies.list", { view: "all" })).toEqual({ replies: [], nextCursor: null, needsYou: 0 });
  await expect(b.call("replies.get", key)).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("replies.markDone", { ...key, done: true })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("replies.addAsLead", key)).rejects.toMatchObject({ code: "not_found" });
  const pat = (await s.emails()).find((e) => e.threadKey === "t-1" && e.direction === "in")!;
  await expect(b.call("replies.setLabel", { messageId: pat.id, label: "hot" })).rejects.toMatchObject({ code: "not_found" });
  expect(pat.label).toBe("needs_look");
  expect((await s.emails()).find((e) => e.id === pat.id)!.label).toBe("needs_look");
  expect((await s.emails()).every((e) => e.handledAt === null)).toBe(true);
  expect((await s.a.call("items.list", { boardId: s.board.id })).items.map((i) => i.name)).toEqual(["Acme"]);
});
