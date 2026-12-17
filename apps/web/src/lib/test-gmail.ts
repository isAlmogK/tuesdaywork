import { randomUUID } from "node:crypto";
import { MailboxRefused, type MailAddress, type MailboxApi, type MailEnvelope, type MailFull, type OutgoingMail } from "@tuesday/core";

// An in-memory Google for end-to-end tests: lib/core.ts uses it instead of lib/gmail.ts only when TUESDAY_E2E=1.
// On globalThis because each Next route is bundled separately but shares one process.
interface Box { nextUid: number; messages: MailFull[] }
interface Store { boxes: Map<string, Box>; sent: { address: string; mail: OutgoingMail }[] }
const g = globalThis as typeof globalThis & { __tuesdayGmail?: Store };
const store = (): Store => (g.__tuesdayGmail ??= { boxes: new Map(), sent: [] });

/** The only app password the double accepts. Any other is refused the way Google refuses a wrong one. */
export const TEST_APP_PASSWORD = "testtesttesttest";
/** Encrypts stored app passwords in end-to-end runs, where TUESDAY_SECRET_KEY stays unset. Not a secret. */
export const TEST_MAIL_SECRET = Buffer.alloc(32, 9).toString("base64");

function box(address: string): Box {
  const boxes = store().boxes;
  let found = boxes.get(address);
  if (!found) boxes.set(address, (found = { nextUid: 1, messages: [] }));
  return found;
}

export function deliverTestMail(address: string, m: { from: MailAddress; subject: string; text: string; to?: MailAddress[]; cc?: MailAddress[]; threadId?: string; messageId?: string; inReplyTo?: string | null; references?: string[]; autoReply?: boolean }): MailFull {
  const b = box(address);
  // Each message at least a millisecond after the last, so a thread delivered in one request keeps its order.
  const last = b.messages.at(-1);
  const date = new Date(Math.max(Date.now(), last ? Date.parse(last.date) + 1 : 0)).toISOString();
  const mail: MailFull = {
    uid: b.nextUid++, threadId: m.threadId ?? `t-${randomUUID()}`, messageId: m.messageId ?? `<${randomUUID()}@fake.test>`, from: m.from,
    to: m.to ?? [{ address, name: "" }], cc: m.cc ?? [], subject: m.subject, date, inReplyTo: m.inReplyTo ?? null,
    references: m.references ?? [], text: m.text, autoReply: m.autoReply ?? false, attachments: [],
  };
  b.messages.push(mail);
  return mail;
}

export const sentTestMail = () => store().sent;

const signIn = (password: string) => {
  if (password !== TEST_APP_PASSWORD) throw new MailboxRefused("Google didn't accept that address and app password. Check both, and that IMAP is on for the account.");
};
const envelope = (m: MailFull): MailEnvelope => ({ uid: m.uid, threadId: m.threadId, messageId: m.messageId, from: m.from, to: m.to, cc: m.cc, subject: m.subject, date: m.date });
const involves = (m: MailFull, address: string) => [m.from, ...m.to, ...m.cc].some((a) => a?.address.toLowerCase() === address.toLowerCase());

export const testGmail: MailboxApi = {
  async open(creds) {
    signIn(creds.password);
    const b = box(creds.address);
    return {
      async state() { return { uidValidity: "1", uidNext: b.nextUid }; },
      async list(afterUid, limit) { return b.messages.filter((m) => m.uid > afterUid).slice(0, limit).map(envelope); },
      async search(address, limit) { return b.messages.filter((m) => involves(m, address)).reverse().slice(0, limit).map(envelope); },
      async recent(since, limit) { return b.messages.filter((m) => Date.parse(m.date) >= since.getTime()).reverse().slice(0, limit).map(envelope); },
      async thread(threadId, limit) { return b.messages.filter((m) => m.threadId === threadId).slice(-limit).map(envelope); },
      async fetch(uid) { return b.messages.find((m) => m.uid === uid) ?? null; },
      async close() {},
    };
  },
  async verifySend(creds) {
    signIn(creds.password);
  },
  async send(creds, mail) {
    signIn(creds.password);
    store().sent.push({ address: creds.address, mail });
    // Google keeps its own copy in the mailbox, in the thread of the message it answers.
    const parent = mail.inReplyTo ? box(creds.address).messages.find((m) => m.messageId === mail.inReplyTo) : undefined;
    deliverTestMail(creds.address, {
      from: mail.from, to: mail.to.map((address) => ({ address, name: "" })), cc: mail.cc.map((address) => ({ address, name: "" })),
      subject: mail.subject, text: mail.text, messageId: mail.messageId, inReplyTo: mail.inReplyTo, references: mail.references, threadId: parent?.threadId,
    });
  },
};
