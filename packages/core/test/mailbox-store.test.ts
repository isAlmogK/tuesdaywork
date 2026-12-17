import { and, eq, like } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { ownTx } from "../src/automations/own.ts";
import { files } from "../src/db/schema/docs.ts";
import { emailMessages, mailboxes, type MailboxRow } from "../src/db/schema/mail.ts";
import { notifications } from "../src/db/schema/my-work.ts";
import { activity } from "../src/db/schema/work.ts";
import { itemAddressBook, loadAddressBook, matchEnvelope, type Owner } from "../src/mailbox/match.ts";
import { markNeedsAttention, replyRecipients, storeMessage } from "../src/mailbox/store.ts";
import type { MailFull } from "../src/mailbox/types.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeMail } from "./fake-mailbox.ts";
import { addMember, createTestAccount, db, testStorage, type TestAccount } from "./helpers.ts";

const BOX = "sales@x.test";
const DANA = { address: "dana@acme.test", name: "Dana Smith" };
beforeEach(() => fakeMail.reset());

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Company Email" });
  const contactEmail = await a.call("columns.create", { boardId: board.id, scope: "subitem", type: "email", title: "Email" });
  const owner = board.columns.find((c) => c.scope === "item" && c.type === "people")!;
  const acme = await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: "Dana@Acme.test" } });
  const sam = await a.call("items.create", { boardId: board.id, parentId: acme.id, name: "Sam", values: { [contactEmail.id]: "sam@acme.test" } });
  const [mailbox] = await withAccount(db, a.accountId, (tx) => tx.insert(mailboxes)
    .values({ accountId: a.accountId, boardId: board.id, address: BOX, name: "Sales", secret: "x", connectedBy: a.userId }).returning());
  const book = () => withAccount(db, a.accountId, (tx) => loadAddressBook(ownTx(tx, a.accountId), [board.id], board.id));
  const store = (mail: MailFull, to: Owner, opts: { direction?: "in" | "out"; quiet?: boolean } = {}) =>
    withAccount(db, a.accountId, (tx) => storeMessage(ownTx(tx, a.accountId), testStorage, {
      mailbox: mailbox!, mail, direction: opts.direction ?? "in", owner: to, boardId: mailbox!.boardId!, other: mail.from?.address ?? "", quiet: opts.quiet ?? false,
    }));
  return { a, board, email, contactEmail, owner, acme, sam, mailbox: mailbox as MailboxRow, book, store };
}

const inbox = (a: TestAccount, itemId: string) => withAccount(db, a.accountId, (tx) => tx.select().from(notifications).where(eq(notifications.itemId, itemId)));
const emailActivity = (a: TestAccount, itemId: string) => withAccount(db, a.accountId, (tx) =>
  tx.select().from(activity).where(and(eq(activity.targetId, itemId), like(activity.action, "email.%"))));

test("the address book holds item and subitem Email values; the item created first keeps a shared address", async () => {
  const { a, board, email, acme, sam, book } = await setup();
  const later = await a.call("items.create", { boardId: board.id, name: "Acme again", values: { [email.id]: "dana@acme.test" } });
  expect(Object.fromEntries(await book())).toEqual({
    "dana@acme.test": { itemId: acme.id, contactItemId: null, name: "Acme", boardId: board.id },
    "sam@acme.test": { itemId: acme.id, contactItemId: sam.id, name: "Sam", boardId: board.id },
  });
  const own = await withAccount(db, a.accountId, (tx) => itemAddressBook(ownTx(tx, a.accountId), board.id, later.id));
  expect([...own.keys()]).toEqual(["dana@acme.test"]);
  await a.call("items.delete", { itemId: acme.id });
  expect(Object.fromEntries(await book())).toEqual({ "dana@acme.test": { itemId: later.id, contactItemId: null, name: "Acme again", boardId: board.id } });
});

test("matchEnvelope: received mail matches its sender, sent mail its first known recipient", async () => {
  const { acme, book } = await setup();
  const b = await book();
  expect(matchEnvelope({ from: { address: " DANA@acme.test", name: "" }, to: [], cc: [] }, BOX, b))
    .toEqual({ direction: "in", owner: expect.objectContaining({ itemId: acme.id }), other: "dana@acme.test" });
  expect(matchEnvelope({ from: { address: "Sales@X.test", name: "" }, to: [{ address: "x@y.test", name: "" }], cc: [{ address: "sam@acme.test", name: "" }] }, BOX, b))
    .toMatchObject({ direction: "out", owner: { itemId: acme.id }, other: "sam@acme.test" });
  expect(matchEnvelope({ from: { address: "stranger@z.test", name: "" }, to: [], cc: [] }, BOX, b)).toEqual({ direction: "in", owner: null, other: "stranger@z.test" });
});

test("storeMessage stores once and logs email.received; the Inbox entry is the label job's", async () => {
  const { a, acme, store } = await setup();
  const mail = fakeMail.deliver(BOX, { from: DANA, subject: "Re: K9 records", text: "Sounds good" });
  const stored = await store(mail, { itemId: acme.id, contactItemId: null });
  expect(stored).toEqual({ id: expect.any(String) });
  expect(await store(mail, { itemId: acme.id, contactItemId: null })).toBeNull();

  const rows = await withAccount(db, a.accountId, (tx) => tx.select().from(emailMessages).where(eq(emailMessages.itemId, acme.id)));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    mailboxAddress: BOX, threadKey: mail.threadId, messageId: mail.messageId, direction: "in", status: "received",
    fromAddress: "dana@acme.test", fromName: "Dana Smith", subject: "Re: K9 records", bodyText: "Sounds good", sentBy: null,
  });
  expect((await inbox(a, acme.id)).filter((n) => n.kind === "email")).toEqual([]);
  expect(await emailActivity(a, acme.id)).toMatchObject([{ action: "email.received", actorId: null, via: "email", after: { subject: "Re: K9 records", address: "dana@acme.test", emailId: stored!.id } }]);
});

test("replyRecipients: the people on the item, or with nobody there the admin who connected the mailbox", async () => {
  const { a, owner, acme, store } = await setup();
  const recipients = () => withAccount(db, a.accountId, (tx) => replyRecipients(ownTx(tx, a.accountId), acme.id, a.userId));
  expect(await recipients()).toEqual([a.userId]);
  const teammate = await addMember(a.accountId);
  await a.call("items.update", { itemId: acme.id, values: { [owner.id]: [teammate.userId] } });
  expect(await recipients()).toEqual([teammate.userId]);

  await store(fakeMail.deliver(BOX, { from: DANA }), { itemId: acme.id, contactItemId: null });
  await store(fakeMail.deliver(BOX, { from: DANA, subject: "Out of office", autoReply: true }), { itemId: acme.id, contactItemId: null });
  await store(fakeMail.deliver(BOX, { from: DANA, subject: "Last year" }), { itemId: acme.id, contactItemId: null }, { quiet: true });
  // A quiet store (a history pull) writes no activity; the automatic reply is still logged.
  expect((await emailActivity(a, acme.id)).map((r) => (r.after as { subject: string }).subject).sort()).toEqual(["Hello", "Out of office"]);
});

test("attachments become files on the item; one over 25 MB is listed, not stored", async () => {
  const { a, acme, sam, store } = await setup();
  const mail = fakeMail.deliver(BOX, {
    from: { address: "sam@acme.test", name: "Sam" },
    attachments: [
      { name: "quote.pdf", mime: "application/pdf", size: 3, content: new Uint8Array([1, 2, 3]) },
      { name: "video.mov", mime: "video/quicktime", size: 30_000_000, content: null },
    ],
  });
  const stored = await store(mail, { itemId: acme.id, contactItemId: sam.id });
  const [row] = await withAccount(db, a.accountId, (tx) => tx.select().from(emailMessages).where(eq(emailMessages.id, stored!.id)));
  expect(row).toMatchObject({ contactItemId: sam.id, skippedAttachments: [{ name: "video.mov", size: 30_000_000 }] });
  const attached = await withAccount(db, a.accountId, (tx) => tx.select().from(files).where(eq(files.emailMessageId, stored!.id)));
  expect(attached).toMatchObject([{ itemId: acme.id, name: "quote.pdf", mime: "application/pdf", size: 3, uploadedBy: null }]);
  expect(await testStorage.exists(attached[0]!.storageKey)).toBe(true);
  const listed = await a.call("files.list", { itemId: acme.id });
  expect(listed.files).toMatchObject([{ name: "quote.pdf", emailMessageId: stored!.id, commentId: null }]);
});

test("markNeedsAttention flags the mailbox once and writes one Inbox row on its latest email's item", async () => {
  const { a, acme, mailbox, store } = await setup();
  await store(fakeMail.deliver(BOX, { from: DANA }), { itemId: acme.id, contactItemId: null }, { quiet: true });
  const mark = () => withAccount(db, a.accountId, (tx) => markNeedsAttention(ownTx(tx, a.accountId), mailbox, "Invalid credentials"));
  expect(await mark()).toEqual([a.userId]);
  expect(await mark()).toEqual([]);
  const [row] = await withAccount(db, a.accountId, (tx) => tx.select().from(mailboxes).where(eq(mailboxes.id, mailbox.id)));
  expect(row).toMatchObject({ status: "needs_attention", lastError: "Invalid credentials" });
  expect((await inbox(a, acme.id)).map((n) => n.summary)).toEqual([`${BOX} needs attention: Invalid credentials. Open Settings → Email.`]);
});
