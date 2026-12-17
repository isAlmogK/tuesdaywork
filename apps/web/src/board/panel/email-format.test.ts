import { expect, test } from "vitest";
import type { Email, EmailThread } from "@/lib/types";
import {
  earlierEmails, emailCount, emptyEmails, foldedRow, initialTab, isSending, newestAt, replyBlocked, replyTarget, showEmailsTab, splitQuoted,
  startsOpen, statusLabel, tabName, threadId, threadsNewestFirst,
} from "./email-format";

const email = (over: Partial<Email>): Email => ({
  id: "e1", threadKey: "t1", direction: "in", status: "received", from: { address: "dana@acme.test", name: "Dana Smith" },
  to: [{ address: "sales@x.test", name: "" }], cc: [], subject: "K9 records", body: "Sounds good", autoReply: false, sentAt: "2026-12-10T09:00:00.000Z",
  error: null, sentBy: null, mailboxId: "m1", mailboxAddress: "sales@x.test", contactItemId: null, files: [], skippedAttachments: [], label: null, labelReason: "", ...over,
});
const thread = (messages: Email[], over: Partial<EmailThread> = {}): EmailThread => ({
  threadKey: "t1", subject: "K9 records", mailboxId: "m1", mailboxAddress: "sales@x.test", canReply: true, lastAt: messages.at(-1)!.sentAt, messages, ...over,
});
const box = { id: "m1", address: "sales@x.test", name: "Alex", signature: "" };

test("the empty Emails tab says what is missing", () => {
  expect(emptyEmails({ threads: [], addresses: [] })).toBe("Add an email address to this item to see its emails.");
  expect(emptyEmails({ threads: [], addresses: [{ address: "dana@acme.test", name: "Acme", person: false }] })).toBe("No emails with this lead yet.");
  expect(emptyEmails({ threads: [thread([email({})])], addresses: [] })).toBeNull();
});

test("email shows when the board has a mailbox or the item has emails, and counts messages", () => {
  expect(showEmailsTab(null)).toBe(false);
  expect(showEmailsTab({ mailboxes: [], threads: [] })).toBe(false);
  expect(showEmailsTab({ mailboxes: [box], threads: [] })).toBe(true);
  expect(showEmailsTab({ mailboxes: [], threads: [thread([email({})])] })).toBe(true);
  expect(emailCount({ threads: [thread([email({}), email({ id: "e2" })]), thread([email({ id: "e3" })])] })).toBe(3);
});

test("status labels", () => {
  expect(statusLabel({ status: "queued", autoReply: false })).toBe("Sending…");
  expect(statusLabel({ status: "failed", autoReply: false })).toBe("Not sent");
  expect(statusLabel({ status: "received", autoReply: true })).toBe("Automatic reply");
  expect(statusLabel({ status: "sent", autoReply: false })).toBeNull();
  expect(isSending({ threads: [thread([email({ status: "queued", direction: "out" })])] })).toBe(true);
  expect(isSending({ threads: [thread([email({})])] })).toBe(false);
});

test("splitQuoted folds the quoted email under what was written", () => {
  expect(splitQuoted("Thanks\n\nOn 2026-12-10, Dana Smith <dana@acme.test> wrote:\n> Sounds good\n> Dana"))
    .toEqual({ text: "Thanks", quoted: "On 2026-12-10, Dana Smith <dana@acme.test> wrote:\n> Sounds good\n> Dana" });
  // Gmail wraps the "wrote:" line.
  expect(splitQuoted("Great.\n\nOn Thu, Dec 10, 2026 at 9:00 AM Alex <sales@x.test>\nwrote:\n\n> Can we talk?\n>\n> Alex\n"))
    .toEqual({ text: "Great.", quoted: "On Thu, Dec 10, 2026 at 9:00 AM Alex <sales@x.test>\nwrote:\n\n> Can we talk?\n>\n> Alex" });
  expect(splitQuoted("See below\n> a line\n> another")).toEqual({ text: "See below", quoted: "> a line\n> another" });
  // A quote in the middle of a message is part of it.
  expect(splitQuoted("You said:\n> ship it\nI agree.")).toEqual({ text: "You said:\n> ship it\nI agree.", quoted: "" });
  expect(splitQuoted("On the whole it wrote: fine")).toEqual({ text: "On the whole it wrote: fine", quoted: "" });
});

test("a reply answers the last message that left or arrived", () => {
  const received = email({ id: "in" });
  const sent = email({ id: "out", direction: "out", status: "sent", from: { address: "sales@x.test", name: "Alex" }, to: [{ address: "dana@acme.test", name: "Acme" }] });
  const failed = email({ id: "bad", direction: "out", status: "failed" });
  expect(replyTarget(thread([received, sent, failed]))?.id).toBe("out");
  expect(replyTarget(thread([failed]))).toBeNull();
  expect(replyBlocked(thread([received]))).toBeNull();
  expect(replyBlocked(thread([received], { canReply: false }))).toBe("Connect sales@x.test to reply.");
});

test("the panel opens on Updates, or on Emails from an Inbox email link; a subitem has no Emails tab", () => {
  expect(initialTab(null, false)).toBe("updates");
  expect(initialTab("emails", false)).toBe("emails");
  expect(initialTab("emails", true)).toBe("updates");
});

test("a tab is named with its count when there is one", () => {
  expect(tabName("Updates", 0)).toBe("Updates");
  expect(tabName("Updates", 2)).toBe("Updates 2");
  expect(tabName("Emails", 5)).toBe("Emails 5");
});

test("threads are newest first, each placed by its newest message", () => {
  const a = thread([email({ id: "a1", sentAt: "2026-11-30T09:00:00.000Z" }), email({ id: "a2", sentAt: "2026-12-04T09:00:00.000Z" })], { threadKey: "a" });
  const b = thread([email({ id: "b1", sentAt: "2026-12-02T09:00:00.000Z" })], { threadKey: "b" });
  const c = thread([email({ id: "c1", sentAt: "2026-12-06T09:00:00.000Z" })], { threadKey: "c" });
  expect(threadsNewestFirst([b, a, c]).map(threadId)).toEqual(["sales@x.test c", "sales@x.test a", "sales@x.test b"]);
});

test("a thread's time is its newest message's, whatever order the messages come in", () => {
  expect(newestAt(thread([email({ id: "a2", sentAt: "2026-12-04T09:00:00.000Z" }), email({ id: "a1", sentAt: "2026-11-30T09:00:00.000Z" })])))
    .toBe("2026-12-04T09:00:00.000Z");
});

test("the newest thread starts open, or the one the link names when the item has it", () => {
  const a = thread([email({ id: "a1" })], { threadKey: "a" });
  const b = thread([email({ id: "b1" })], { threadKey: "b" });
  expect([...startsOpen([a, b], null)]).toEqual([threadId(a)]);
  expect([...startsOpen([a, b], "b")]).toEqual([threadId(b)]);
  expect([...startsOpen([a, b], "gone")]).toEqual([threadId(a)]);
  expect([...startsOpen([], "b")]).toEqual([]);
});

test("the earlier emails button says how many", () => {
  expect(earlierEmails(1)).toBe("Show 1 earlier email");
  expect(earlierEmails(4)).toBe("Show 4 earlier emails");
});

test("a folded thread shows who wrote last and the start of what they wrote, without the quoted email", () => {
  const received = email({ body: "Thursday works.\n\nOn Thu, Dec 10, 2026 at 9:00 AM Alex <sales@x.test> wrote:\n> Can we talk?", label: "hot" });
  expect(foldedRow(thread([received]))).toEqual({ line: "Dana Smith: Thursday works.", label: "hot", status: null });
  // No name: the address. Lines and spaces fold into one line.
  expect(foldedRow(thread([email({ from: { address: "pat@acme.test", name: "" }, body: "Hi,\n\n  see   you" })])).line).toBe("pat@acme.test: Hi, see you");
  // The mailbox wrote last: "You", and no label (only received mail has one).
  const sent = email({ id: "out", direction: "out", status: "sent", from: { address: "sales@x.test", name: "Alex" }, body: "Booked.", label: "hot" });
  expect(foldedRow(thread([received, sent]))).toEqual({ line: "You: Booked.", label: null, status: null });
});

test("a folded thread says when its newest email is sending or was not sent, and nothing for an automatic reply", () => {
  expect(foldedRow(thread([email({ direction: "out", status: "queued" })])).status).toBe("Sending…");
  expect(foldedRow(thread([email({ direction: "out", status: "failed" })])).status).toBe("Not sent");
  expect(foldedRow(thread([email({ autoReply: true })])).status).toBeNull();
});
