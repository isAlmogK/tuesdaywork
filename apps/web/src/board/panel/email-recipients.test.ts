import { expect, test } from "vitest";
import type { Email, EmailThread } from "@/lib/types";
import { moveRecipient, peopleOn, replyAllCc, replyChoices, replyTo, startingTo } from "./email-recipients";

const BOX = "sales@x.test";
const info = { address: "info@scrg.test", name: "Summit County Rescue", person: false };
const ben = { address: "ben@scrg.test", name: "Ben Butler", person: true };
const amy = { address: "amy@scrg.test", name: "Amy Lee", person: true };
const who = (address: string, name = "") => ({ address, name });

const email = (over: Partial<Email>): Email => ({
  id: "e1", threadKey: "t1", direction: "in", status: "received", from: who(ben.address, "Ben"), to: [who(BOX)], cc: [], subject: "K9 records", body: "Hi",
  autoReply: false, sentAt: "2026-12-10T09:00:00.000Z", error: null, sentBy: null, mailboxId: "m1", mailboxAddress: BOX, contactItemId: null, files: [],
  skippedAttachments: [], label: null, labelReason: "", ...over,
});
const sent = (over: Partial<Email>) => email({ id: "out", direction: "out", status: "sent", from: who(BOX, "Alex"), to: [who(info.address)], ...over });
const thread = (messages: Email[]): EmailThread => ({
  threadKey: "t1", subject: "K9 records", mailboxId: "m1", mailboxAddress: BOX, canReply: true, lastAt: messages.at(-1)!.sentAt, messages,
});

test("a new email starts on a person, not on the company's address", () => {
  expect(startingTo({ addresses: [info, ben, amy], threads: [] })).toBe(ben.address);
  expect(startingTo({ addresses: [info], threads: [] })).toBe(info.address);
});

test("a new email starts on the person who wrote last, automatic replies and strangers aside", () => {
  const fromBen = thread([email({ sentAt: "2026-12-01T09:00:00.000Z" })]);
  const fromAmy = thread([email({ from: who("Amy@scrg.test"), sentAt: "2026-12-05T09:00:00.000Z" })]);
  const auto = thread([email({ from: who(ben.address), autoReply: true, sentAt: "2026-12-09T09:00:00.000Z" })]);
  const stranger = thread([email({ from: who("pat@else.test"), sentAt: "2026-12-11T09:00:00.000Z" })]);
  const company = thread([email({ from: who(info.address), sentAt: "2026-12-12T09:00:00.000Z" })]);
  expect(startingTo({ addresses: [info, ben, amy], threads: [fromBen, fromAmy, auto, stranger, company] })).toBe(amy.address);
});

test("an address is in To or in Cc, never both, and choosing it again takes it out", () => {
  const start = { to: [ben.address], cc: [] };
  const both = moveRecipient(start, "cc", amy.address);
  expect(both).toEqual({ to: [ben.address], cc: [amy.address] });
  expect(moveRecipient(both, "to", amy.address)).toEqual({ to: [ben.address, amy.address], cc: [] });
  expect(moveRecipient(both, "cc", amy.address)).toEqual(start);
  expect(moveRecipient(start, "to", ben.address)).toEqual({ to: [], cc: [] });
});

test("a reply goes to whoever wrote last, or to the people the mailbox wrote to", () => {
  expect(replyTo(thread([email({}), sent({})]))).toEqual([ben.address]);
  expect(replyTo(thread([sent({})]))).toEqual([info.address]);
  expect(replyTo(thread([email({ from: who("Ben@SCRG.test") })]))).toEqual([ben.address]);
});

test("a reply never starts on an automatic reply's sender when there is anyone else", () => {
  const auto = email({ id: "auto", from: who("info+noreply@scrg.test"), autoReply: true });
  expect(replyTo(thread([sent({}), auto]))).toEqual([info.address]);
  expect(replyTo(thread([auto]))).toEqual(["info+noreply@scrg.test"]);
});

test("when nobody has answered, a reply starts on a person instead of the company's address", () => {
  const data = { addresses: [info, amy, ben], threads: [thread([email({})])] };
  // Ben wrote last on the item, so he comes first.
  expect(peopleOn(data)).toEqual([ben.address, amy.address]);
  expect(peopleOn({ addresses: [info], threads: [] })).toEqual([]);
  const auto = email({ id: "auto", from: who("info+noreply@scrg.test"), autoReply: true });
  expect(replyTo(thread([sent({})]), peopleOn(data))).toEqual([ben.address]);
  expect(replyTo(thread([sent({}), auto]), peopleOn(data))).toEqual([ben.address]);
  // The mailbox wrote to a person: that person stays. Someone at the company address answered: the reply goes there.
  expect(replyTo(thread([sent({ to: [who(amy.address)] })]), peopleOn(data))).toEqual([amy.address]);
  expect(replyTo(thread([email({ from: who(info.address) })]), peopleOn(data))).toEqual([info.address]);
  // The mailbox wrote to both: both stay.
  expect(replyTo(thread([sent({ to: [who(info.address), who(amy.address)] })]), peopleOn(data))).toEqual([info.address, amy.address]);
  // The company address is one click away, in Reply all.
  expect(replyAllCc(thread([sent({})]), [], peopleOn(data))).toEqual([info.address]);
});

test("a reply can go to the item's addresses and the people in the thread, not to our own mailboxes or a no-reply sender", () => {
  const t = thread([
    sent({}),
    email({ id: "auto", from: who("info+noreply@scrg.test"), autoReply: true }),
    email({ to: [who(BOX), who("Two@x.test")], cc: [who("pat@scrg.test", "Pat"), who("BEN@scrg.test")] }),
  ]);
  expect(replyChoices(t, [info, ben], [BOX, "two@x.test"])).toEqual([
    { address: info.address, name: info.name }, { address: ben.address, name: ben.name }, { address: "pat@scrg.test", name: "Pat" },
  ]);
  // An address the mailbox sent from before counts as ours.
  expect(replyChoices(thread([sent({ from: who("old@x.test") }), email({ to: [who("old@x.test")] })]), [], [])).toEqual([
    { address: info.address, name: "" }, { address: ben.address, name: "Ben" },
  ]);
  // A conversation with no item: only the people in it, by the names they gave.
  expect(replyChoices(thread([email({})]), [], [])).toEqual([{ address: ben.address, name: "Ben" }]);
  // Whoever the reply starts with can always be chosen.
  expect(replyChoices(thread([email({ from: who("info+noreply@scrg.test"), autoReply: true })]), [], [])).toEqual([{ address: "info+noreply@scrg.test", name: "" }]);
});

test("Reply all puts everyone else on the last message in Cc, without our own mailboxes", () => {
  const t = thread([email({ to: [who(BOX), who("two@x.test"), who(amy.address)], cc: [who("pat@scrg.test")] })]);
  expect(replyAllCc(t, [BOX, "two@x.test"])).toEqual([amy.address, "pat@scrg.test"]);
  expect(replyAllCc(thread([email({})]), [])).toEqual([]);
  // Only the mailbox has written: the people it had in Cc.
  expect(replyAllCc(thread([sent({ cc: [who(amy.address)] })]), [])).toEqual([amy.address]);
});
