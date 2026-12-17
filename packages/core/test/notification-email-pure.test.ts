import { expect, test } from "vitest";
import { composeNotificationEmail, type EmailEntry } from "../src/notification-email/compose.ts";
import { signUnsubscribe, verifyUnsubscribe } from "../src/notification-email/token.ts";

const claims = { accountId: "team-a", userId: "user-1", kinds: ["mention", "comment"] as const };

test("a token round-trips; tampering, another secret and junk are refused", () => {
  const t = signUnsubscribe("s3cret", { ...claims, kinds: [...claims.kinds] });
  expect(verifyUnsubscribe("s3cret", t)).toEqual({ accountId: "team-a", userId: "user-1", kinds: ["mention", "comment"] });
  expect(verifyUnsubscribe("other", t)).toBeNull();
  const [body, mac] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ v: 1, a: "team-b", u: "user-1", k: ["mention"] })).toString("base64url");
  expect(verifyUnsubscribe("s3cret", `${forged}.${mac}`)).toBeNull();
  const v2 = Buffer.from(JSON.stringify({ v: 2, a: "team-a", u: "user-1", k: ["mention"] })).toString("base64url");
  expect(verifyUnsubscribe("s3cret", `${v2}.${mac}`)).toBeNull();
  expect(verifyUnsubscribe("s3cret", `${body}.x`)).toBeNull();
  expect(verifyUnsubscribe("s3cret", "")).toBeNull();
  expect(verifyUnsubscribe("", t)).toBeNull();
  expect(() => signUnsubscribe("", { ...claims, kinds: ["mention"] })).toThrow();
});

const entry = (over: Partial<EmailEntry> = {}): EmailEntry => ({
  kind: "mention", actorName: "Dana", itemId: "i1", itemName: "Launch plan", boardId: "b1", boardName: "Q1", summary: "@you check the copy", ...over,
});
const base = { teamName: "Acme", appUrl: "https://t.example.com/", token: "TOKEN" };

test("one entry: the subject names the actor, the item and what happened", () => {
  expect(composeNotificationEmail({ ...base, entries: [entry()] }).subject).toBe("Dana mentioned you on Launch plan");
  expect(composeNotificationEmail({ ...base, entries: [entry({ kind: "assigned" })] }).subject).toBe("Dana assigned you Launch plan");
  expect(composeNotificationEmail({ ...base, entries: [entry({ kind: "comment", actorName: null })] }).subject).toBe("Someone commented on Launch plan");
});

test("the body lists each entry with its board, snippet and link; assignments have no snippet", () => {
  const mail = composeNotificationEmail({ ...base, entries: [entry(), entry({ kind: "assigned", itemId: "i2", itemName: "Brief", summary: "Brief" })] });
  expect(mail.subject).toBe("2 new notifications in Acme");
  expect(mail.text).toContain("Dana mentioned you on Launch plan · Q1\n\"@you check the copy\"\nOpen in Tuesday: https://t.example.com/boards/b1?item=i1");
  expect(mail.text).toContain("Dana assigned you Brief · Q1\nOpen in Tuesday: https://t.example.com/boards/b1?item=i2");
  expect(mail.text).toContain("You're getting this because of your email settings in Acme.");
  expect(mail.text).toContain("Turn off emails like this: https://t.example.com/unsubscribe?t=TOKEN");
  expect(mail.text).toContain("Email preferences: https://t.example.com/settings/preferences");
  expect(mail.headers).toEqual({
    "List-Unsubscribe": "<https://t.example.com/api/unsubscribe?t=TOKEN>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  });
});

test("HTML is escaped and carries the same links", () => {
  const mail = composeNotificationEmail({ ...base, entries: [entry({ itemName: "<b>x</b>", summary: "a & b" })] });
  expect(mail.html).toContain("&lt;b&gt;x&lt;/b&gt;");
  expect(mail.html).toContain("&quot;a &amp; b&quot;");
  expect(mail.html).toContain('href="https://t.example.com/boards/b1?item=i1"');
  expect(mail.html).toContain('href="https://t.example.com/unsubscribe?t=TOKEN"');
  expect(mail.html).not.toContain("<b>x</b>");
});
