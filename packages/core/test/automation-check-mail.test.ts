import { beforeEach, expect, test } from "vitest";
import { runJobs } from "../src/automations/runner.ts";
import { fakeLookup, testLookups } from "./fake-lookup.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";
import { addMember, bus, createTestAccount, db } from "./helpers.ts";

const BOX = "sales@x.test";
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
beforeEach(() => {
  fakeMail.reset();
  fakeLookup.reset();
});

async function setup() {
  const a = (await createTestAccount()).via("ui");
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Pipeline" });
  const group = (await a.call("boards.get", { boardId: board.id })).groups[0]!;
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Company Email" });
  await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: "dana@acme.test" } });
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "email_from_unknown" },
    actions: [{ type: "create_item", groupId: group.id, name: "{sender.name | sender.email}", values: { [email.id]: "{sender.email}" } }],
  } as never);
  const connect = () => a.call("mailboxes.connect", { address: BOX, name: "Alex", password: "abcd efgh ijkl mnop", boardId: board.id } as never);
  const run = () => runJobs({ db, bus, mailboxes: testMailboxes, lookups: testLookups }, { accountId: a.accountId, limit: 30, deadlineMs: 20_000 });
  return { a, board, email, rule, connect, run };
}

test("queues the rule for each sender of the last 30 days who is not on the board, once", async () => {
  const s = await setup();
  fakeMail.deliver(BOX, { from: { address: "old@gone.test", name: "Old" }, date: ago(45) });
  fakeMail.deliver(BOX, { from: { address: "pat@newco.test", name: "Pat Lee" }, subject: "First", date: ago(20) });
  fakeMail.deliver(BOX, { from: { address: "pat@newco.test", name: "Pat Lee" }, subject: "Second", date: ago(3) });
  fakeMail.deliver(BOX, { from: { address: "dana@acme.test", name: "Dana" }, date: ago(2) });                        // on the board
  fakeMail.deliver(BOX, { from: { address: BOX, name: "Alex" }, to: [{ address: "x@y.test", name: "" }], date: ago(2) }); // sent mail
  fakeMail.deliver(BOX, { from: { address: "mailer-daemon@google.test", name: "" }, date: ago(1) });
  fakeMail.deliver(BOX, { from: { address: "sam@other.test", name: "Sam" }, date: ago(1) });
  await s.connect();
  await s.run();   // the history pull and the first check: neither starts the rule

  let kicked = 0;
  expect(await s.a.callWith("automations.checkMail", { automationId: s.rule.id }, { onJobsQueued: (n) => { kicked += n; } }))
    .toEqual({ queued: 2, senders: 2, mailboxes: 1 });
  expect(kicked).toBe(2);
  await s.run();
  const names = (await s.a.call("items.list", { boardId: s.board.id })).items.map((i) => i.name).sort();
  expect(names).toEqual(["Acme", "Pat Lee", "Sam"]);
  // Its run started from the newest of Pat's messages.
  const runs = (await s.a.call("automations.runs", { automationId: s.rule.id })).runs;
  expect(runs.map((r) => r.summary).sort()).toEqual(["Email from pat@newco.test: Second", "Email from sam@other.test: Hello"]);
  // Asking again finds nobody new.
  expect(await s.a.call("automations.checkMail", { automationId: s.rule.id })).toEqual({ queued: 0, senders: 0, mailboxes: 1 });
});

test("it needs an email rule that is on, and a mailbox on the board", async () => {
  const s = await setup();
  await expect(s.a.call("automations.checkMail", { automationId: s.rule.id }))
    .rejects.toMatchObject({ code: "invalid", message: "Connect a mailbox to this board in Settings → Email" });
  await s.connect();
  await s.a.call("automations.setEnabled", { automationId: s.rule.id, enabled: false });
  await expect(s.a.call("automations.checkMail", { automationId: s.rule.id })).rejects.toMatchObject({ code: "invalid", message: "Turn the rule on first." });
  const other = await s.a.call("automations.create", { boardId: s.board.id, trigger: { type: "item_created" }, actions: [{ type: "post_comment", body: "hi" }] });
  await expect(s.a.call("automations.checkMail", { automationId: other.id }))
    .rejects.toMatchObject({ code: "invalid", message: "Only rules that start with an email can check past mail." });
});

test("only the rule's creator or an admin runs it, and another team's rule is not found", async () => {
  const s = await setup();
  await s.connect();
  const teammate = await addMember(s.a.accountId, "member");
  await expect(teammate.call("automations.checkMail", { automationId: s.rule.id })).rejects.toMatchObject({ code: "forbidden" });
  const stranger = await createTestAccount();
  await expect(stranger.call("automations.checkMail", { automationId: s.rule.id })).rejects.toMatchObject({ code: "not_found" });
});

test("a sender on another of the mailbox's boards is not unknown", async () => {
  const s = await setup();
  const ws = (await s.a.call("workspaces.list", {})).workspaces[0]!;
  const partners = await s.a.call("boards.create", { workspaceId: ws.id, name: "Partners" });
  const pEmail = await s.a.call("columns.create", { boardId: partners.id, type: "email", title: "Email" });
  await s.a.call("items.create", { boardId: partners.id, name: "Kennel Co", values: { [pEmail.id]: "kim@kennel.test" } });
  fakeMail.deliver(BOX, { from: { address: "kim@kennel.test", name: "Kim" }, date: ago(2) });
  fakeMail.deliver(BOX, { from: { address: "pat@newco.test", name: "Pat Lee" }, date: ago(1) });
  const box = await s.connect();
  await s.a.call("mailboxes.update", { mailboxId: box.id, boardIds: [s.board.id, partners.id] });
  await s.run();
  expect(await s.a.call("automations.checkMail", { automationId: s.rule.id })).toEqual({ queued: 1, senders: 1, mailboxes: 1 });
});
