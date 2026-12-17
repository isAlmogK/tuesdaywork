import { beforeEach, expect, test } from "vitest";
import { MailboxRefused } from "../src/mailbox/types.ts";
import { rateLimited } from "../src/runtime/errors.ts";
import { fakeMail, testMailboxes } from "./fake-mailbox.ts";

const creds = { address: "sales@x.test", password: "p" };
beforeEach(() => fakeMail.reset());

test("list returns messages after a uid, oldest first; search finds mail from or to an address, newest first", async () => {
  fakeMail.deliver("sales@x.test", { from: { address: "dana@acme.test", name: "Dana" }, subject: "One" });
  fakeMail.deliver("sales@x.test", { from: { address: "lee@other.test", name: "Lee" }, subject: "Two" });
  fakeMail.deliver("sales@x.test", { from: { address: "sales@x.test", name: "Sales" }, to: [{ address: "dana@acme.test", name: "" }], subject: "Three" });
  const reader = await testMailboxes.api.open(creds);
  expect(await reader.state()).toEqual({ uidValidity: "1", uidNext: 4 });
  expect((await reader.list(1, 200)).map((e) => e.subject)).toEqual(["Two", "Three"]);
  expect((await reader.list(0, 1)).map((e) => e.subject)).toEqual(["One"]);
  expect((await reader.search("dana@acme.test", 100)).map((e) => e.subject)).toEqual(["Three", "One"]);
  expect((await reader.fetch(1))?.text).toBe("Hi");
});

test("send records the mail and leaves Google's copy in the mailbox, in the replied-to thread", async () => {
  const first = fakeMail.deliver("sales@x.test", { from: { address: "dana@acme.test", name: "Dana" } });
  await testMailboxes.api.send(creds, {
    from: { address: "sales@x.test", name: "Sales" }, to: ["dana@acme.test"], cc: [], subject: "Re: Hello", text: "Thanks",
    messageId: "<out-1@x.test>", inReplyTo: first.messageId, references: [first.messageId],
  });
  expect(fakeMail.sent.map((s) => s.mail.messageId)).toEqual(["<out-1@x.test>"]);
  const copy = fakeMail.box("sales@x.test").messages.at(-1)!;
  expect(copy).toMatchObject({ messageId: "<out-1@x.test>", threadId: first.threadId, from: { address: "sales@x.test" } });
});

test("refuse makes every sign-in throw MailboxRefused; fail makes every call throw a plain Error", async () => {
  fakeMail.refuse = "Invalid credentials";
  await expect(testMailboxes.api.open(creds)).rejects.toBeInstanceOf(MailboxRefused);
  await expect(testMailboxes.api.verifySend(creds)).rejects.toMatchObject({ reason: "Invalid credentials" });
  fakeMail.reset();
  fakeMail.fail = true;
  await expect(testMailboxes.api.open(creds)).rejects.toThrow("Google is down");
});

test("rateLimited makes a rate_limited error", () => {
  expect(rateLimited("Slow down")).toMatchObject({ code: "rate_limited", message: "Slow down" });
});

test("recent lists mail since a date, newest first, up to the limit", async () => {
  fakeMail.reset();
  fakeMail.deliver("sales@x.test", { from: { address: "old@z.test", name: "" }, date: "2026-10-01T00:00:00.000Z" });
  const b = fakeMail.deliver("sales@x.test", { from: { address: "b@z.test", name: "" }, date: "2026-12-01T00:00:00.000Z" });
  const c = fakeMail.deliver("sales@x.test", { from: { address: "c@z.test", name: "" }, date: "2026-12-10T00:00:00.000Z" });
  const reader = await testMailboxes.api.open({ address: "sales@x.test", password: "x" });
  expect((await reader.recent(new Date("2026-11-15T00:00:00.000Z"), 10)).map((e) => e.uid)).toEqual([c.uid, b.uid]);
  expect((await reader.recent(new Date("2026-11-15T00:00:00.000Z"), 1)).map((e) => e.uid)).toEqual([c.uid]);
});
