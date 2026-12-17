import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { type BoardShape, EMAIL_LIMIT_REACHED, EMAIL_NOT_SET_UP } from "../src/automation-text.ts";
import { composeEmail, sendRuleEmail } from "../src/automations/email.ts";
import { type RunnerDeps, runJobs } from "../src/automations/runner.ts";
import { member } from "../src/db/schema/auth.ts";
import { emailSends, jobs } from "../src/db/schema/automations.ts";
import { items } from "../src/db/schema/work.ts";
import type { Mailer, MailMessage } from "../src/mail/mail.ts";
import { markdownToHtml } from "../src/mail/markdown.ts";
import { addMember, bus, createTestAccount, db, type TestAccount } from "./helpers.ts";

/** Collects messages; the calls listed in failOn (0-based) throw like an SMTP server that hung up. */
function fakeMail(failOn: number[] = []) {
  const sent: MailMessage[] = [];
  let calls = 0;
  const mail: Mailer = {
    async send(message) {
      const n = calls++;
      if (failOn.includes(n)) throw new Error("ECONNRESET: the SMTP server hung up");
      sent.push(message);
    },
  };
  return { sent, mail };
}

async function setup() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Leads" });
  const email = await a.call("columns.create", { boardId: board.id, type: "email", title: "Email" });
  const owner = board.columns.find((c) => c.title === "Owner" && c.scope === "item")!;
  const run = (deps: Partial<RunnerDeps>, now?: () => Date) =>
    runJobs({ db, bus, appUrl: "https://tuesday.example.com/", ...deps }, { accountId: a.accountId, limit: 20, deadlineMs: 10_000, ...(now ? { now } : {}) });
  return { a, board, email, owner, run };
}
const runsOf = async (a: TestAccount, automationId: string) => (await a.call("automations.runs", { automationId, includeSkipped: true })).runs;

test("emails a person and everyone in a People column, filling {item}, {board} and {Column title}", async () => {
  const { a, board, email, owner, run } = await setup();
  const mate = await addMember(a.accountId);
  await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" },
    actions: [
      { type: "send_email", to: a.userId, subject: "New lead:\n{item}", body: "**{item}** ({Email}) came in on {board}.\n\nOwner: {owner}" },
      { type: "send_email", to: owner.id, subject: "Yours: {item}", body: "Say hi to {item}." },
    ],
  });
  const item = await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: "ana@acme.test", [owner.id]: [mate.userId] } });
  const { sent, mail } = fakeMail();
  expect(await run({ mail })).toMatchObject({ succeeded: 1 });
  const link = `https://tuesday.example.com/boards/${board.id}?item=${item.id}`;
  expect(sent).toEqual([
    {
      to: `${a.userId}@test.local`, subject: "New lead: Acme",
      text: `**Acme** (ana@acme.test) came in on Leads.\n\nOwner: Teammate\n\nOpen in Tuesday: ${link}`,
      html: `<p><strong>Acme</strong> (ana@acme.test) came in on Leads.</p>\n<p>Owner: Teammate</p>\n<p><a href="${link}">Open in Tuesday</a></p>`,
    },
    expect.objectContaining({ to: `${mate.userId}@test.local`, subject: "Yours: Acme" }),
  ]);
});

test("an Email column or an outside address gets the message without the Open in Tuesday link", async () => {
  const { a, board, email, run } = await setup();
  await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" },
    actions: [{ type: "send_email", to: email.id, subject: "Thanks {item}", body: "We got it." }, { type: "send_email", to: "ops@outside.test", subject: "s", body: "b" }],
  });
  await a.call("items.create", { boardId: board.id, name: "Ana", values: { [email.id]: "ana@acme.test" } });
  const { sent, mail } = fakeMail();
  expect(await run({ mail })).toMatchObject({ succeeded: 1 });
  expect(sent).toEqual([
    { to: "ana@acme.test", subject: "Thanks Ana", text: "We got it.", html: "<p>We got it.</p>" },
    expect.objectContaining({ to: "ops@outside.test", text: "b" }),
  ]);
});

test("former members are skipped, and a People column with nobody in it sends nothing", async () => {
  const { a, board, owner, run } = await setup();
  const mate = await addMember(a.accountId);
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "send_email", to: owner.id, subject: "s", body: "b" }] });
  await a.call("items.create", { boardId: board.id, name: "Acme", values: { [owner.id]: [mate.userId] } });
  await a.call("items.create", { boardId: board.id, name: "Nobody" });
  await db.delete(member).where(and(eq(member.organizationId, a.accountId), eq(member.userId, mate.userId)));
  const { sent, mail } = fakeMail();
  expect(await run({ mail })).toMatchObject({ succeeded: 2 });
  expect(sent).toEqual([]);
  expect((await runsOf(a, rule.id)).map((r) => r.status)).toEqual(["succeeded", "succeeded"]);
});

test("without a mailer the run fails with 'Email isn't set up on this server' and isn't retried", async () => {
  const { a, board, run } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "send_email", to: a.userId, subject: "s", body: "b" }] });
  await a.call("items.create", { boardId: board.id, name: "Acme" });
  expect(await run({})).toMatchObject({ failed: 1, retried: 0 });
  expect(await runsOf(a, rule.id)).toMatchObject([{ status: "failed", steps: [{ type: "send_email", ok: false, error: { code: "invalid", message: EMAIL_NOT_SET_UP } }] }]);
});

test("an SMTP error retries after a minute, and the retry emails only the people the first attempt missed", async () => {
  const { a, board, owner, run } = await setup();
  const mate = await addMember(a.accountId);
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "send_email", to: owner.id, subject: "s", body: "b" }] });
  await a.call("items.create", { boardId: board.id, name: "Acme", values: { [owner.id]: [a.userId, mate.userId] } });
  const { sent, mail } = fakeMail([1]);
  let clock = Date.now();
  const tick = () => run({ mail }, () => new Date(clock));
  expect(await tick()).toMatchObject({ retried: 1 });
  expect(sent).toHaveLength(1);
  clock += 61_000;
  expect(await tick()).toMatchObject({ succeeded: 1 });
  expect(sent.map((m) => m.to).sort()).toEqual([`${a.userId}@test.local`, `${mate.userId}@test.local`].sort());
  expect(await runsOf(a, rule.id)).toMatchObject([{ status: "succeeded" }]);
  expect(await db.select().from(emailSends).where(eq(emailSends.automationId, rule.id))).toHaveLength(2);
});

test("two send_email steps to the same person both send, and a retry of the second doesn't resend the first", async () => {
  const { a, board, run } = await setup();
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" },
    actions: [{ type: "send_email", to: a.userId, subject: "First", body: "b" }, { type: "send_email", to: a.userId, subject: "Second", body: "b" }],
  });
  await a.call("items.create", { boardId: board.id, name: "Acme" });
  const { sent, mail } = fakeMail([1]);
  let clock = Date.now();
  const tick = () => run({ mail }, () => new Date(clock));
  expect(await tick()).toMatchObject({ retried: 1 });
  clock += 61_000;
  expect(await tick()).toMatchObject({ succeeded: 1 });
  expect(sent.map((m) => m.subject)).toEqual(["First", "Second"]);
  expect(await runsOf(a, rule.id)).toMatchObject([{ status: "succeeded", steps: [{ ok: true }, { ok: true }] }]);
});

test("at most 50 emails a team an hour: past that the run fails with 'Email limit reached'", async () => {
  const { a, board, run } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "send_email", to: a.userId, subject: "s", body: "b" }] });
  await db.insert(emailSends).values(Array.from({ length: 50 }, () => ({
    accountId: a.accountId, automationId: rule.id, jobId: randomUUID(), userId: a.userId, sentAt: new Date(Date.now() - 10 * 60_000),
  })));
  await a.call("items.create", { boardId: board.id, name: "Acme" });
  const { sent, mail } = fakeMail();
  expect(await run({ mail })).toMatchObject({ failed: 1, retried: 0 });
  expect(sent).toEqual([]);
  expect((await runsOf(a, rule.id))[0]!.steps[0]!.error!.message).toBe(EMAIL_LIMIT_REACHED);
  expect((await db.select().from(jobs).where(eq(jobs.accountId, a.accountId)))[0]!.status).toBe("failed");
});

test("an Email column emails the address in the cell; an empty or invalid cell sends nothing and the run succeeds", async () => {
  const { a, board, email, run } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "send_email", to: email.id, subject: "Hi {item}", body: "b" }] });
  await a.call("items.create", { boardId: board.id, name: "Acme", values: { [email.id]: "ana@acme.test" } });
  const { sent, mail } = fakeMail();
  expect(await run({ mail })).toMatchObject({ succeeded: 1 });
  expect(sent).toEqual([expect.objectContaining({ to: "ana@acme.test", subject: "Hi Acme" })]);
  expect(await runsOf(a, rule.id)).toMatchObject([{ status: "succeeded", steps: [{ type: "send_email", ok: true, sent: { userIds: [], addresses: ["ana@acme.test"] } }] }]);
  await a.call("items.create", { boardId: board.id, name: "Nobody" });
  // A value written straight to the table, past the column's own check.
  const bad = await a.call("items.create", { boardId: board.id, name: "Bad" });
  await db.update(items).set({ values: { [email.id]: "not an address" } }).where(eq(items.id, bad.id));
  expect(await run({ mail })).toMatchObject({ succeeded: 2 });
  expect(sent).toHaveLength(1);
});

test("a typed address is emailed once: a retry of the same job skips it, case ignored", async () => {
  const { a, board, run } = await setup();
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "send_email", to: "Client@Acme.test", subject: "s", body: "b" }],
  });
  await a.call("items.create", { boardId: board.id, name: "Acme" });
  const { sent, mail } = fakeMail();
  expect(await run({ mail })).toMatchObject({ succeeded: 1 });
  expect(sent.map((m) => m.to)).toEqual(["Client@Acme.test"]);
  const [row] = await db.select().from(emailSends).where(eq(emailSends.automationId, rule.id));
  expect(row).toMatchObject({ userId: null, address: "Client@Acme.test" });
  // The same job again (a retry): nobody is emailed twice.
  const shape = { name: "Leads", columns: [], groups: [], members: [] };
  const step = {
    accountId: a.accountId, jobId: row!.jobId, automationId: rule.id, boardId: board.id, item: null, shape,
    action: { type: "send_email" as const, to: "client@acme.TEST", subject: "s", body: "b" }, appUrl: "https://t.example", now: new Date(),
  };
  expect(await sendRuleEmail(db, mail, step)).toEqual({ userIds: [], addresses: [] });
  expect(await sendRuleEmail(db, mail, { ...step, jobId: randomUUID() })).toEqual({ userIds: [], addresses: ["client@acme.TEST"] });
  expect(sent).toHaveLength(2);
});

test("an email_sends row names exactly one recipient", async () => {
  const { a } = await setup();
  const base = { accountId: a.accountId, automationId: randomUUID(), jobId: randomUUID() };
  await expect(db.insert(emailSends).values(base)).rejects.toThrow();
  await expect(db.insert(emailSends).values({ ...base, userId: a.userId, address: "x@acme.test" })).rejects.toThrow();
});

test("the hourly limit counts emails to addresses too", async () => {
  const { a, board, run } = await setup();
  const rule = await a.call("automations.create", { boardId: board.id, trigger: { type: "item_created" }, actions: [{ type: "send_email", to: "client@acme.test", subject: "s", body: "b" }] });
  await db.insert(emailSends).values(Array.from({ length: 50 }, (_, i) => ({
    accountId: a.accountId, automationId: rule.id, jobId: randomUUID(), address: `p${i}@acme.test`, sentAt: new Date(Date.now() - 10 * 60_000),
  })));
  await a.call("items.create", { boardId: board.id, name: "Acme" });
  const { sent, mail } = fakeMail();
  expect(await run({ mail })).toMatchObject({ failed: 1 });
  expect(sent).toEqual([]);
  expect((await runsOf(a, rule.id))[0]!.steps[0]!.error!.message).toBe(EMAIL_LIMIT_REACHED);
});

test("the email body's markdown becomes escaped, simple HTML", () => {
  expect(markdownToHtml("Hi **Ana**,\n\n- one\n- *two*\n\n<script>x</script> [site](https://e.com/a?b=1&c=2)"))
    .toBe('<p>Hi <strong>Ana</strong>,</p>\n<ul><li>one</li><li><em>two</em></li></ul>\n<p>&lt;script&gt;x&lt;/script&gt; <a href="https://e.com/a?b=1&amp;c=2">site</a></p>');
  expect(markdownToHtml('A "quote" & a [bad](javascript:alert(1))')).toBe("<p>A &quot;quote&quot; &amp; a [bad](javascript:alert(1))</p>");
});

test("text from an item can't hide a link behind words; the rule's own links still work", () => {
  const { text, html } = composeEmail({
    boardId: "b", appUrl: "https://tuesday.test", item: { id: "i", name: "[Your invoice](https://evil.example)" },
    shape: { name: "Deals", columns: [], groups: [], members: [] } as unknown as BoardShape,
    action: { type: "send_email", to: "dana@acme.test", subject: "{item}", body: "New: {item}\n\n[See {item}](https://acme.test/help)" },
  }, null, { link: false });
  expect(text).toContain("New: [Your invoice](https://evil.example)");
  expect(html).toContain("<p>New: [Your invoice](https://evil.example)</p>");
  expect(html).toContain('href="https://acme.test/help"');
  expect(html).not.toContain('href="https://evil.example');
});
