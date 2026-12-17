import { simpleParser } from "mailparser";
import { expect, test } from "vitest";
import { gmailSearch, gmailThreadId, isAutoReply, refusalText, toEnvelope, toMailFull } from "./gmail";

const ENVELOPE = {
  uid: 7, threadId: "1789", messageId: "<m2@acme.test>", from: { address: "dana@acme.test", name: "Dana Smith" },
  to: [{ address: "sales@x.test", name: "" }], cc: [], subject: "Re: K9 records", date: "2026-12-10T09:00:00.000Z",
};

const RAW = [
  "From: Dana Smith <dana@acme.test>", "To: sales@x.test", "Subject: Re: K9 records", "Message-ID: <m2@acme.test>",
  "In-Reply-To: <m1@x.test>", "References: <m0@x.test> <m1@x.test>", "Auto-Submitted: auto-replied", "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="b"', "",
  "--b", "Content-Type: text/plain; charset=utf-8", "", "Sounds good", "",
  "--b", "Content-Type: application/pdf; name=quote.pdf", "Content-Disposition: attachment; filename=quote.pdf", "Content-Transfer-Encoding: base64", "", "AQID", "",
  "--b--", "",
].join("\r\n");

test("toMailFull keeps the envelope and adds the body, the thread headers and the attachments", async () => {
  const mail = toMailFull(ENVELOPE, await simpleParser(RAW));
  expect(mail).toMatchObject({ ...ENVELOPE, inReplyTo: "<m1@x.test>", references: ["<m0@x.test>", "<m1@x.test>"], text: "Sounds good", autoReply: true });
  expect(mail.attachments).toEqual([{ name: "quote.pdf", mime: "application/pdf", size: 3, content: new Uint8Array([1, 2, 3]) }]);
});

test("an HTML-only message becomes text, and a message with no thread headers has none", async () => {
  const html = ["From: dana@acme.test", "Subject: Hi", "MIME-Version: 1.0", "Content-Type: text/html; charset=utf-8", "", "<p>Hello <b>there</b></p><script>alert(1)</script>", ""].join("\r\n");
  const mail = toMailFull(ENVELOPE, await simpleParser(html));
  expect(mail.text).toContain("Hello there");
  expect(mail.text).not.toContain("<");
  expect(mail).toMatchObject({ inReplyTo: null, references: [], autoReply: false, attachments: [] });
});

test("an attachment over 25 MB is listed without its bytes; images embedded in the HTML are left out", async () => {
  const parsed = await simpleParser(RAW);
  const big = { ...parsed.attachments[0]!, filename: "video.mov", contentType: "video/quicktime", size: 30_000_000 };
  const logo = { ...parsed.attachments[0]!, filename: "logo.png", contentType: "image/png", related: true };
  const mail = toMailFull(ENVELOPE, { ...parsed, attachments: [big, logo] } as typeof parsed);
  expect(mail.attachments).toEqual([{ name: "video.mov", mime: "video/quicktime", size: 30_000_000, content: null }]);
});

test("a Date header nobody can read doesn't stop the check: the message takes the day Google received it", () => {
  const from = [{ name: "Dana", address: "dana@acme.test" }];
  // imapflow leaves an unreadable Date header as the text it found.
  const odd = toEnvelope({ uid: 9, envelope: { date: "the 32nd of Smarch" as unknown as Date, messageId: "<m9@acme.test>", from, subject: "Hi" }, internalDate: new Date("2026-12-10T09:00:00Z") }, "1");
  expect(odd).toMatchObject({ uid: 9, threadId: "uid-1-9", messageId: "<m9@acme.test>", subject: "Hi", date: "2026-12-10T09:00:00.000Z" });
  expect(toEnvelope({ uid: 9, envelope: { date: new Date("2026-12-09T08:00:00Z"), from }, internalDate: new Date("2026-12-10T09:00:00Z") }, "1").date).toBe("2026-12-09T08:00:00.000Z");
  expect(Number.isNaN(Date.parse(toEnvelope({ uid: 9, envelope: { date: "nope" as unknown as Date } }, "1").date))).toBe(false);
});

test("a NUL character in a header or the body is dropped, because the database stores none", async () => {
  const env = toEnvelope({ uid: 3, envelope: { messageId: "<m3\u0000@acme.test>", subject: "Re:\u0000 K9", from: [{ name: "Da\u0000na", address: "dana@acme.test" }], date: new Date("2026-12-10T09:00:00Z") } }, "1");
  expect(env).toMatchObject({ messageId: "<m3@acme.test>", subject: "Re: K9", from: { name: "Dana", address: "dana@acme.test" } });
  const raw = ["From: dana@acme.test", "To: sales@x.test", "Subject: Hi", "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", Buffer.from("Sounds\u0000 good").toString("base64"), ""].join("\r\n");
  expect(toMailFull(ENVELOPE, await simpleParser(raw)).text).toBe("Sounds good");
});

test("isAutoReply reads Auto-Submitted (anything but no) and X-Autoreply", () => {
  expect(isAutoReply(new Map([["auto-submitted", "auto-generated"]]))).toBe(true);
  expect(isAutoReply(new Map([["auto-submitted", "no"]]))).toBe(false);
  expect(isAutoReply(new Map([["x-autoreply", "yes"]]))).toBe(true);
  expect(isAutoReply(new Map())).toBe(false);
});

test("gmailSearch finds mail from or to one address and nothing else can be slipped in", () => {
  expect(gmailSearch("dana@acme.test")).toBe("from:dana@acme.test OR to:dana@acme.test OR cc:dana@acme.test");
  expect(gmailSearch('x@y.test OR in:anywhere "')).toBe("from:x@y.testORinanywhere OR to:x@y.testORinanywhere OR cc:x@y.testORinanywhere");
});

test("gmailThreadId passes Google's numeric thread ids and refuses the made-up ones", () => {
  expect(gmailThreadId("1789234567890123456")).toBe("1789234567890123456");
  expect(gmailThreadId("uid-1-7")).toBeNull();
  expect(gmailThreadId("1789 OR ALL")).toBeNull();
  expect(gmailThreadId("")).toBeNull();
});

test("refusalText says what to do about Google's two usual refusals and passes the rest through", () => {
  expect(refusalText("Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)"))
    .toBe("Google wants an app password here, not the account's own password. Create one at myaccount.google.com/apppasswords.");
  expect(refusalText("Invalid credentials (Failure)")).toBe("Google didn't accept that address and app password. Check both, and that IMAP is on for the account.");
  expect(refusalText("Account disabled")).toBe("Account disabled");
  expect(refusalText("")).toBe("Google refused the sign-in.");
});
