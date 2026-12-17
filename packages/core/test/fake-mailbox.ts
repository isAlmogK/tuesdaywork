import { randomUUID } from "node:crypto";
import {
  type MailAddress, type MailboxApi, MailboxRefused, type MailboxRuntime, type MailEnvelope, type MailFull, type OutgoingMail,
} from "../src/mailbox/types.ts";
import { TEST_SECRET } from "./secret.ts";

interface Box { uidValidity: string; nextUid: number; messages: MailFull[] }

/** An in-memory Google: one All Mail folder per address, the mail sent through SMTP, and switches to make calls fail. */
export const fakeMail = {
  boxes: new Map<string, Box>(),
  sent: [] as { address: string; mail: OutgoingMail }[],
  refuse: null as string | null,        // every sign-in throws MailboxRefused with this reason
  fail: false,                          // every call throws a plain (retryable) Error
  unreadable: new Set<number>(),        // uids fetch answers null for
  broken: new Set<number>(),            // uids fetch throws a plain (retryable) Error for
  threadCalls: [] as string[],          // the thread ids thread() was asked for
  reset() {
    this.boxes = new Map(); this.sent = []; this.refuse = null; this.fail = false; this.unreadable = new Set(); this.broken = new Set(); this.threadCalls = [];
  },
  box(address: string): Box {
    let box = this.boxes.get(address);
    if (!box) this.boxes.set(address, (box = { uidValidity: "1", nextUid: 1, messages: [] }));
    return box;
  },
  /** Puts a message in the address's All Mail and returns it. Only from is required. */
  deliver(address: string, m: Partial<MailFull> & { from: MailAddress }): MailFull {
    const box = this.box(address);
    const full: MailFull = {
      uid: box.nextUid++, threadId: m.threadId ?? `t-${randomUUID()}`, messageId: m.messageId ?? `<${randomUUID()}@fake.test>`,
      from: m.from, to: m.to ?? [{ address, name: "" }], cc: m.cc ?? [], subject: m.subject ?? "Hello", date: m.date ?? new Date().toISOString(),
      inReplyTo: m.inReplyTo ?? null, references: m.references ?? [], text: m.text ?? "Hi", autoReply: m.autoReply ?? false,
      attachments: m.attachments ?? [],
    };
    box.messages.push(full);
    return full;
  },
};

const guard = () => {
  if (fakeMail.refuse) throw new MailboxRefused(fakeMail.refuse);
  if (fakeMail.fail) throw new Error("Google is down");
};

const envelope = (m: MailFull): MailEnvelope => ({
  uid: m.uid, threadId: m.threadId, messageId: m.messageId, from: m.from, to: m.to, cc: m.cc, subject: m.subject, date: m.date,
});
const involves = (m: MailFull, address: string) => [m.from, ...m.to, ...m.cc].some((a) => a?.address.toLowerCase() === address.toLowerCase());

const api: MailboxApi = {
  async open(creds) {
    guard();
    const box = fakeMail.box(creds.address);
    return {
      async state() { guard(); return { uidValidity: box.uidValidity, uidNext: box.nextUid }; },
      async list(afterUid, limit) { guard(); return box.messages.filter((m) => m.uid > afterUid).sort((a, b) => a.uid - b.uid).slice(0, limit).map(envelope); },
      async search(address, limit) { guard(); return box.messages.filter((m) => involves(m, address)).sort((a, b) => b.uid - a.uid).slice(0, limit).map(envelope); },
      async recent(since, limit) { guard(); return box.messages.filter((m) => Date.parse(m.date) >= since.getTime()).sort((a, b) => b.uid - a.uid).slice(0, limit).map(envelope); },
      async thread(threadId, limit) {
        guard();
        fakeMail.threadCalls.push(threadId);
        return box.messages.filter((m) => m.threadId === threadId).sort((a, b) => a.uid - b.uid).slice(-limit).map(envelope);
      },
      async fetch(uid) {
        guard();
        if (fakeMail.broken.has(uid)) throw new Error("Google dropped the connection");
        return fakeMail.unreadable.has(uid) ? null : box.messages.find((m) => m.uid === uid) ?? null;
      },
      async close() {},
    };
  },
  async verifySend() { guard(); },
  async send(creds, mail) {
    guard();
    fakeMail.sent.push({ address: creds.address, mail });
    // Google keeps its own copy in the mailbox, threaded with the message it answers.
    const parent = mail.inReplyTo ? fakeMail.box(creds.address).messages.find((m) => m.messageId === mail.inReplyTo) : undefined;
    fakeMail.deliver(creds.address, {
      from: mail.from, to: mail.to.map((address) => ({ address, name: "" })), cc: mail.cc.map((address) => ({ address, name: "" })),
      subject: mail.subject, text: mail.text, messageId: mail.messageId, inReplyTo: mail.inReplyTo, references: mail.references,
      ...(parent ? { threadId: parent.threadId } : {}),
    });
  },
};

export const testMailboxes: MailboxRuntime = { secret: TEST_SECRET, api };
