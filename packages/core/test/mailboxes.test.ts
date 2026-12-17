import { asc, eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { decryptSecret } from "../src/ai/crypto.ts";
import { type MailboxJobPayload, jobs } from "../src/db/schema/automations.ts";
import { emailMessages, mailboxes } from "../src/db/schema/mail.ts";
import { runAction } from "../src/runtime/run.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeLookup, GOOD_KEY } from "./fake-lookup.ts";
import { fakeMail } from "./fake-mailbox.ts";
import { addMember, bus, createTestAccount, db, TEST_SECRET, type TestAccount } from "./helpers.ts";

const BOX = "sales@x.test";
beforeEach(() => {
  fakeMail.reset();
  fakeLookup.reset();
});

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Company Email" });
  const acme = await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: "dana@acme.test" } });
  const connect = (over: Record<string, unknown> = {}) =>
    a.call("mailboxes.connect", { address: " Sales@X.test ", name: "Alex", password: "abcd efgh ijkl mnop", signature: "Alex\nHarbor", boardId: board.id, ...over } as never);
  return { a, ws, board, email, acme, connect };
}

// Oldest first: without an order Postgres may return the rows in any order.
const mailboxJobs = async (a: TestAccount) => (await withAccount(db, a.accountId, (tx) => tx.select().from(jobs).orderBy(asc(jobs.createdAt))))
  .filter((j) => j.kind.startsWith("mailbox_")).map((j) => j.payload as MailboxJobPayload);
const stored = (a: TestAccount) => withAccount(db, a.accountId, (tx) => tx.select().from(mailboxes));

test("connect signs in first, stores the password encrypted, starts at the newest message and queues a history pull", async () => {
  const { a, board, connect } = await setup();
  fakeMail.deliver(BOX, { from: { address: "old@z.test", name: "" } });
  let queued = 0;
  const out = await a.callWith("mailboxes.connect", { address: BOX, name: "Alex", password: "abcd efgh ijkl mnop", boardId: board.id }, { onJobsQueued: (n) => { queued += n; } });
  expect(out).toMatchObject({ address: BOX, name: "Alex", signature: "", boardId: board.id, boardName: "Pipeline", status: "active", lastError: null, connectedBy: a.userId });
  expect(JSON.stringify(out)).not.toContain("abcd");
  const [row] = await stored(a);
  expect(row!.secret).not.toContain("abcd");
  expect(decryptSecret(row!.secret, TEST_SECRET)).toBe("abcdefghijklmnop");
  expect(row!.cursor).toEqual({ uidValidity: "1", lastUid: 1 });
  expect(await mailboxJobs(a)).toEqual([{ mailbox: "backfill", mailboxId: out.id, addresses: ["dana@acme.test"] }]);
  expect(queued).toBe(1);
  const listed = await a.call("mailboxes.list", {});
  expect(listed).toMatchObject({ available: true, mailboxes: [{ id: out.id, address: BOX }] });
  expect(JSON.stringify(listed)).not.toContain("secret");
  await expect(connect()).rejects.toMatchObject({ code: "conflict", message: "That mailbox is already connected." });
});

test("a refused sign-in stores nothing and carries Google's reason; an unreachable Google is unavailable", async () => {
  const { a, connect } = await setup();
  fakeMail.refuse = "Application-specific password required";
  await expect(connect()).rejects.toMatchObject({ code: "invalid", message: "Application-specific password required", details: { field: "password" } });
  fakeMail.refuse = null;
  fakeMail.fail = true;
  await expect(connect()).rejects.toMatchObject({ code: "unavailable", message: "Couldn't reach Google. Try again in a minute." });
  expect(await stored(a)).toEqual([]);
});

test("only admins connect, only from the web app, and only with a secret key on the server", async () => {
  const { a, board, connect } = await setup();
  const m = (await addMember(a.accountId)).via("ui");
  const input = { address: BOX, name: "Alex", password: "p", boardId: board.id };
  await expect(m.call("mailboxes.connect", input)).rejects.toMatchObject({ code: "forbidden" });
  await expect(a.via("mcp").call("mailboxes.connect", input)).rejects.toMatchObject({ code: "forbidden" });
  await expect(runAction({ db, bus }, { name: "mailboxes.connect", input, accountId: a.accountId, actor: a.actor }))
    .rejects.toMatchObject({ code: "unavailable", message: "Email needs TUESDAY_SECRET_KEY on the server." });
  expect(await runAction({ db, bus }, { name: "mailboxes.list", input: {}, accountId: a.accountId, actor: a.actor })).toEqual({ available: false, mailboxes: [] });
  await connect();
  expect((await m.call("mailboxes.list", {})).mailboxes).toHaveLength(1);
});

test("update changes the name and signature, moves the board with a new history pull, and a new password makes it active again", async () => {
  const { a, ws, email, connect } = await setup();
  const box = await connect();
  const other = await a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  const otherEmail = await a.call("columns.create", { boardId: other.id, type: "email", title: "Email" });
  await a.call("items.create", { boardId: other.id, name: "Kennel Co", values: { [otherEmail.id]: "kim@kennel.test" } });
  expect(email.id).not.toBe(otherEmail.id);

  expect(await a.call("mailboxes.update", { mailboxId: box.id, name: "Alex K", signature: "" })).toMatchObject({ name: "Alex K", signature: "", boardId: box.boardId });
  expect(await a.call("mailboxes.update", { mailboxId: box.id, boardId: other.id })).toMatchObject({ boardId: other.id, boardName: "Partners" });
  expect(await mailboxJobs(a)).toContainEqual({ mailbox: "backfill", mailboxId: box.id, addresses: ["kim@kennel.test"] });

  await withAccount(db, a.accountId, (tx) => tx.update(mailboxes).set({ status: "needs_attention", lastError: "Invalid credentials" }).where(eq(mailboxes.id, box.id)));
  fakeMail.refuse = "Invalid credentials";
  await expect(a.call("mailboxes.update", { mailboxId: box.id, password: "wrong" })).rejects.toMatchObject({ code: "invalid" });
  fakeMail.refuse = null;
  expect(await a.call("mailboxes.update", { mailboxId: box.id, password: "new pass" })).toMatchObject({ status: "active", lastError: null });
  expect(decryptSecret((await stored(a))[0]!.secret, TEST_SECRET)).toBe("newpass");
});

test("a mailbox reads replies with AI unless it is connected or changed with readWithAi false", async () => {
  const { a, connect } = await setup();
  const box = await connect();
  expect(box).toMatchObject({ readWithAi: true });
  expect(await a.call("mailboxes.update", { mailboxId: box.id, readWithAi: false })).toMatchObject({ readWithAi: false });
  expect((await stored(a))[0]).toMatchObject({ readWithAi: false });
  // Another change leaves the switch alone.
  expect(await a.call("mailboxes.update", { mailboxId: box.id, name: "Alex K" })).toMatchObject({ readWithAi: false });
  expect((await a.call("mailboxes.list", {})).mailboxes).toMatchObject([{ id: box.id, readWithAi: false }]);
  const other = await connect({ address: "ops@x.test", readWithAi: false });
  expect(other).toMatchObject({ readWithAi: false });
});

test("disconnect deletes the mailbox and keeps its emails", async () => {
  const { a, acme, connect } = await setup();
  const box = await connect();
  await withAccount(db, a.accountId, (tx) => tx.insert(emailMessages).values({
    accountId: a.accountId, mailboxId: box.id, mailboxAddress: BOX, itemId: acme.id, boardId: acme.boardId, threadKey: "t1", messageId: "<1@x>",
    direction: "in", fromAddress: "dana@acme.test", sentAt: new Date(), status: "received",
  }));
  expect(await a.call("mailboxes.disconnect", { mailboxId: box.id })).toEqual({ disconnected: true });
  expect(await stored(a)).toEqual([]);
  const kept = await withAccount(db, a.accountId, (tx) => tx.select().from(emailMessages));
  expect(kept).toMatchObject([{ mailboxId: null, mailboxAddress: BOX }]);
});

test("a new or changed Email value on a mailbox's board queues a history pull; other changes don't", async () => {
  const { a, board, email, acme, connect } = await setup();
  const box = await connect();
  const before = (await mailboxJobs(a)).length;
  await a.call("items.update", { itemId: acme.id, name: "Acme Inc" });
  expect((await mailboxJobs(a)).length).toBe(before);
  await a.call("items.update", { itemId: acme.id, values: { [email.id]: "dana.smith@acme.test" } });
  await a.call("items.create", { boardId: board.id, name: "Kennel Co", values: { [email.id]: "Kim@Kennel.test" } });
  expect((await mailboxJobs(a)).slice(before)).toEqual([
    { mailbox: "backfill", mailboxId: box.id, addresses: ["dana.smith@acme.test"] },
    { mailbox: "backfill", mailboxId: box.id, addresses: ["kim@kennel.test"] },
  ]);
});

test("a mailbox works with several boards; a board's first mailbox is its default", async () => {
  const { a, ws, board, connect } = await setup();
  const partners = await a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  const pEmail = await a.call("columns.create", { boardId: partners.id, type: "email", title: "Email" });
  await a.call("items.create", { boardId: partners.id, name: "Kennel Co", values: { [pEmail.id]: "kim@kennel.test" } });
  const first = await connect({ boardIds: [board.id, partners.id] });
  expect(first).toMatchObject({ boardId: board.id, warmupTag: "", boards: [
    { id: board.id, name: "Pipeline", isDefault: true }, { id: partners.id, name: "Partners", isDefault: true },
  ] });
  expect(await mailboxJobs(a)).toEqual([{ mailbox: "backfill", mailboxId: first.id, addresses: ["dana@acme.test", "kim@kennel.test"] }]);
  const second = await connect({ address: "ops@x.test", boardId: partners.id });
  expect(second.boards).toEqual([{ id: partners.id, name: "Partners", isDefault: false }]);

  // Disconnecting a board's default hands the board to its oldest remaining mailbox.
  await a.call("mailboxes.disconnect", { mailboxId: first.id });
  expect((await a.call("mailboxes.list", {})).mailboxes).toMatchObject([{ id: second.id, boards: [{ id: partners.id, isDefault: true }] }]);
});

test("update changes the boards: the board for new people stays among them, and a new board's addresses are pulled", async () => {
  const { a, ws, board, connect } = await setup();
  const box = await connect();
  const partners = await a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  const pEmail = await a.call("columns.create", { boardId: partners.id, type: "email", title: "Email" });
  await a.call("items.create", { boardId: partners.id, name: "Kennel Co", values: { [pEmail.id]: "kim@kennel.test" } });
  await expect(a.call("mailboxes.update", { mailboxId: box.id, boardIds: [partners.id] }))
    .rejects.toMatchObject({ code: "invalid", message: "The board for new people must be one of the mailbox's boards." });
  await expect(a.call("mailboxes.connect", { address: "ops@x.test", name: "Ops", password: "p", boardId: board.id, boardIds: [partners.id] }))
    .rejects.toMatchObject({ code: "invalid", message: "The board for new people must be one of the mailbox's boards." });

  const before = (await mailboxJobs(a)).length;
  let queued = 0;
  const out = await a.callWith("mailboxes.update", { mailboxId: box.id, boardIds: [board.id, partners.id], warmupTag: " wu-123 " }, { onJobsQueued: (n) => { queued += n; } });
  expect(out).toMatchObject({ boardId: board.id, warmupTag: "wu-123", boards: [{ id: board.id }, { id: partners.id, isDefault: true }] });
  expect((await mailboxJobs(a)).slice(before)).toEqual([{ mailbox: "backfill", mailboxId: box.id, addresses: ["kim@kennel.test"] }]);
  expect(queued).toBe(1);
  // New people go to Partners now, and Pipeline is dropped.
  expect(await a.call("mailboxes.update", { mailboxId: box.id, boardId: partners.id, boardIds: [partners.id] }))
    .toMatchObject({ boardId: partners.id, boardName: "Partners", boards: [{ id: partners.id }] });
});

test("a mailbox connects with no board, gets boards later, and can go back to none", async () => {
  const { a, board } = await setup();
  let queued = 0;
  const box = await a.callWith("mailboxes.connect", { address: BOX, name: "Alex", password: "abcd efgh ijkl mnop" }, { onJobsQueued: (n) => { queued += n; } });
  expect(box).toMatchObject({ address: BOX, boardId: null, boardName: null, boards: [], status: "active", lastError: null });
  expect(decryptSecret((await stored(a))[0]!.secret, TEST_SECRET)).toBe("abcdefghijklmnop");
  // No board, so no addresses to pull history for.
  expect(await mailboxJobs(a)).toEqual([]);
  expect(queued).toBe(0);
  // Boards still need a board for new people among them, on connect and on update.
  const noNewPeople = { code: "invalid", message: "The board for new people must be one of the mailbox's boards.", details: { field: "boardId" } };
  await expect(a.call("mailboxes.update", { mailboxId: box.id, boardIds: [board.id] })).rejects.toMatchObject(noNewPeople);
  await expect(a.call("mailboxes.connect", { address: "ops@x.test", name: "Ops", password: "p", boardIds: [board.id] })).rejects.toMatchObject(noNewPeople);

  expect(await a.call("mailboxes.update", { mailboxId: box.id, boardId: board.id, boardIds: [board.id] }))
    .toMatchObject({ boardId: board.id, boardName: "Pipeline", boards: [{ id: board.id, isDefault: true }], status: "active" });
  expect(await mailboxJobs(a)).toEqual([{ mailbox: "backfill", mailboxId: box.id, addresses: ["dana@acme.test"] }]);

  // No boards again: the board for new people goes with them, and it can't be kept without a board.
  await expect(a.call("mailboxes.update", { mailboxId: box.id, boardId: board.id, boardIds: [] })).rejects.toMatchObject(noNewPeople);
  expect(await a.call("mailboxes.update", { mailboxId: box.id, boardIds: [] })).toMatchObject({ boardId: null, boardName: null, boards: [], status: "active" });
  expect((await stored(a))[0]!.boardId).toBeNull();
  // A board given alone is the board for new people, and the mailbox works with it.
  expect(await a.call("mailboxes.update", { mailboxId: box.id, boardId: board.id })).toMatchObject({ boardId: board.id, boards: [{ id: board.id }] });
});

test("setBoardDefault moves a board's default, and refuses a mailbox that doesn't work with the board", async () => {
  const { a, ws, board, connect } = await setup();
  const first = await connect();
  const second = await connect({ address: "ops@x.test" });
  const other = await a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  expect(await a.call("mailboxes.setBoardDefault", { boardId: board.id, mailboxId: second.id })).toEqual({ mailboxId: second.id });
  const listed = (await a.call("mailboxes.list", {})).mailboxes;
  expect(listed.map((m) => m.boards)).toEqual([
    [{ id: board.id, name: "Pipeline", isDefault: false }], [{ id: board.id, name: "Pipeline", isDefault: true }],
  ]);
  expect(first.id).not.toBe(second.id);
  await expect(a.call("mailboxes.setBoardDefault", { boardId: other.id, mailboxId: first.id })).rejects.toMatchObject({ code: "invalid" });
  const m = (await addMember(a.accountId)).via("ui");
  await expect(m.call("mailboxes.setBoardDefault", { boardId: board.id, mailboxId: first.id })).rejects.toMatchObject({ code: "forbidden" });
});

test("a new Email value on any board a mailbox works with queues a history pull", async () => {
  const { a, ws, board, connect } = await setup();
  const partners = await a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  const pEmail = await a.call("columns.create", { boardId: partners.id, type: "email", title: "Email" });
  const box = await connect({ boardIds: [board.id, partners.id] });
  const before = (await mailboxJobs(a)).length;
  await a.call("items.create", { boardId: partners.id, name: "Kennel Co", values: { [pEmail.id]: "kim@kennel.test" } });
  expect((await mailboxJobs(a)).slice(before)).toEqual([{ mailbox: "backfill", mailboxId: box.id, addresses: ["kim@kennel.test"] }]);
});

test("readWarmupTag reads the mailbox's warm-up tag from the team's Instantly lookup, never returning the key", async () => {
  const { a, connect } = await setup();
  const box = await connect();
  expect(await a.call("mailboxes.readWarmupTag", { mailboxId: box.id })).toEqual({ tag: null, reason: "Add an Instantly lookup first." });
  await a.call("lookupSources.connect", { kind: "instantly", name: "Instantly", apiKey: GOOD_KEY });
  fakeLookup.calls = [];
  expect(await a.call("mailboxes.readWarmupTag", { mailboxId: box.id })).toEqual({ tag: null, reason: "Instantly doesn't know this mailbox." });
  expect(fakeLookup.calls.map((c) => c.url)).toEqual(["https://api.instantly.ai/api/v2/accounts/sales%40x.test"]);
  fakeLookup.accounts.set(BOX, { email: BOX, warmup: { warmup_custom_ftag: "warm-abc" } });
  const out = await a.call("mailboxes.readWarmupTag", { mailboxId: box.id });
  expect(out).toEqual({ tag: "warm-abc", reason: null });
  expect(JSON.stringify(out)).not.toContain(GOOD_KEY);
  // Reading it changes nothing: Settings → Email saves it with mailboxes.update.
  expect((await a.call("mailboxes.list", {})).mailboxes[0]).toMatchObject({ warmupTag: "" });
  const m = (await addMember(a.accountId)).via("ui");
  await expect(m.call("mailboxes.readWarmupTag", { mailboxId: box.id })).rejects.toMatchObject({ code: "forbidden" });
  const b = (await createTestAccount()).via("ui");
  await expect(b.call("mailboxes.readWarmupTag", { mailboxId: box.id })).rejects.toMatchObject({ code: "not_found" });
});

test("cross-account: another team's mailbox and board are not found", async () => {
  const { connect } = await setup();
  const box = await connect();
  const b = (await createTestAccount()).via("ui");
  const bws = await b.call("workspaces.create", { name: "B" });
  const bboard = await b.call("boards.create", { workspaceId: bws.id, name: "B" });
  await expect(b.call("mailboxes.update", { mailboxId: box.id, name: "Mine now" })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("mailboxes.disconnect", { mailboxId: box.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("mailboxes.connect", { address: "b@x.test", name: "B", password: "p", boardId: box.boardId! })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("mailboxes.setBoardDefault", { boardId: bboard.id, mailboxId: box.id })).rejects.toMatchObject({ code: "not_found" });
  expect((await b.call("mailboxes.list", {})).mailboxes).toEqual([]);
  // The same address may be connected by another team.
  const bbox = await b.call("mailboxes.connect", { address: BOX, name: "B", password: "p", boardId: bboard.id });
  expect(bbox).toMatchObject({ address: BOX });
  await expect(b.call("mailboxes.setBoardDefault", { boardId: box.boardId!, mailboxId: bbox.id })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("mailboxes.update", { mailboxId: bbox.id, boardIds: [bboard.id, box.boardId!] })).rejects.toMatchObject({ code: "not_found" });
  await expect(b.call("mailboxes.connect", { address: "c@x.test", name: "B", password: "p", boardId: bboard.id, boardIds: [bboard.id, box.boardId!] }))
    .rejects.toMatchObject({ code: "not_found" });
});
