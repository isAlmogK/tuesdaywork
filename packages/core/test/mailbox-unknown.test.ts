import { asc } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { runJobs } from "../src/automations/runner.ts";
import { type JobPayload, jobs } from "../src/db/schema/automations.ts";
import { emailMessages, mailboxes } from "../src/db/schema/mail.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { fakeLookup, testLookups } from "./fake-lookup.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

const BOX = "sales@x.test";
let clock = Date.now();
beforeEach(() => {
  fakeMail.reset();
  fakeLookup.reset();
});

/** One worker pass, a minute after the last, so the mailbox is due for a check. limit 1 runs the check and nothing it queued. */
const run = (a: TestAccount, limit = 20) => {
  const at = new Date((clock += 61_000));
  return runJobs({ db, bus, mailboxes: testMailboxes, lookups: testLookups }, { accountId: a.accountId, limit, deadlineMs: 20_000, now: () => at });
};
const ruleJobs = async (a: TestAccount) => (await withAccount(db, a.accountId, (tx) => tx.select().from(jobs).orderBy(asc(jobs.createdAt))))
  .filter((j) => j.kind === "automation").map((j) => ({ key: j.idempotencyKey, status: j.status, payload: j.payload as JobPayload }));

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const group = (await a.call("boards.get", { boardId: board.id })).groups[0]!;
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Company Email" });
  const acme = await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: "dana@acme.test" } });
  const box = await a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "abcd efgh ijkl mnop", boardId: board.id } as never);
  const addRule = (over: Record<string, unknown> = {}) => a.call("automations.create", {
    boardId: board.id, trigger: { type: "email_from_unknown" },
    actions: [{ type: "create_item", groupId: group.id, name: "{sender.name | sender.email}", values: { [email.id]: "{sender.email}" } }],
    ...over,
  } as never);
  // The history pull that connecting queued, and the first check.
  await run(a);
  return { a, board, group, email, acme, box, addRule };
}

test("mail from someone not on the board queues each email rule once, and stores nothing", async () => {
  const s = await setup();
  const first = await s.addRule();
  const second = await s.addRule();
  const mail = fakeMail.deliver(BOX, { from: { address: "Pat@NewCo.test", name: "Pat Lee" }, subject: "Re: K9 records", date: "2026-12-15T10:00:00.000Z" });
  await run(s.a, 1);
  const queued = await ruleJobs(s.a);
  expect(queued.map((j) => j.key).sort()).toEqual([`${first.id}:mail:${mail.messageId}`, `${second.id}:mail:${mail.messageId}`].sort());
  expect(queued[0]!.status).toBe("queued");
  expect(queued[0]!.payload).toMatchObject({
    itemId: null, depth: 1, steps: [],
    event: { type: "email.unknown_sender", payload: {
      boardId: s.board.id, mailboxId: s.box.id, mailbox: BOX, messageId: mail.messageId, threadId: mail.threadId, uid: mail.uid,
      from: { address: "pat@newco.test", name: "Pat Lee" }, subject: "Re: K9 records", date: "2026-12-15T10:00:00.000Z",
    } },
  });
  const [stored] = await withAccount(db, s.a.accountId, (tx) => tx.select().from(mailboxes));
  expect(stored!.cursor).toMatchObject({ lastUid: mail.uid });
  expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(emailMessages))).toEqual([]);
});

test("seeing the same message again queues nothing new", async () => {
  const s = await setup();
  await s.addRule();
  const mail = fakeMail.deliver(BOX, { from: { address: "pat@newco.test", name: "Pat Lee" } });
  await run(s.a, 1);
  await withAccount(db, s.a.accountId, (tx) => tx.update(mailboxes).set({ cursor: { uidValidity: "1", lastUid: mail.uid - 1 } }));
  await run(s.a, 1);
  expect(await ruleJobs(s.a)).toHaveLength(1);
});

test("it never fires for the team's own mailboxes, bounces, people on the board, or a rule that is off", async () => {
  const s = await setup();
  const rule = await s.addRule();
  await s.a.call("mailboxes.connect", { address: "founder@x.test", name: "Alex", password: "abcd efgh ijkl mnop", boardId: s.board.id } as never);
  fakeMail.deliver(BOX, { from: { address: BOX, name: "Alex" }, to: [{ address: "stranger@z.test", name: "" }] });        // sent mail
  fakeMail.deliver(BOX, { from: { address: "founder@x.test", name: "Alex" } });                                           // another connected mailbox
  fakeMail.deliver(BOX, { from: { address: "MAILER-DAEMON@google.test", name: "Mail Delivery Subsystem" } });
  fakeMail.deliver(BOX, { from: { address: "postmaster@acme.test", name: "" } });
  fakeMail.deliver(BOX, { from: { address: "dana@acme.test", name: "Dana Smith" } });                                      // on the board: stored
  // A full pass: connecting the second mailbox queued its history pull, which limit 1 would claim instead of the check.
  await run(s.a);
  expect((await ruleJobs(s.a)).filter((j) => j.payload.automationId === rule.id)).toEqual([]);
  expect(await withAccount(db, s.a.accountId, (tx) => tx.select().from(emailMessages))).toHaveLength(1);

  await s.a.call("automations.setEnabled", { automationId: rule.id, enabled: false });
  fakeMail.deliver(BOX, { from: { address: "pat@newco.test", name: "Pat Lee" } });
  await run(s.a);
  expect(await ruleJobs(s.a)).toEqual([]);
});

test("a board with no email rule works as before, and history pulls never fire", async () => {
  const s = await setup();
  fakeMail.deliver(BOX, { from: { address: "pat@newco.test", name: "Pat Lee" } });
  await run(s.a);
  expect(await ruleJobs(s.a)).toEqual([]);
  // A rule added later doesn't reach back: the check has passed that message.
  await s.addRule();
  await run(s.a);
  expect(await ruleJobs(s.a)).toEqual([]);
});
