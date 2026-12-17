import { expect, test, vi } from "vitest";
import { chooseDelivery, createSmtpMailer, invitationUrl, smtpMailer } from "./mailer";

test("test capture wins over everything else", () => {
  expect(chooseDelivery({ e2e: true, smtpUrl: "smtp://x", production: true })).toBe("capture");
});

test("SMTP is used whenever SMTP_URL is set", () => {
  expect(chooseDelivery({ e2e: false, smtpUrl: "smtp://x", production: true })).toBe("smtp");
  expect(chooseDelivery({ e2e: false, smtpUrl: "smtp://x", production: false })).toBe("smtp");
});

test("development without SMTP prints the link in the server console", () => {
  expect(chooseDelivery({ e2e: false, smtpUrl: undefined, production: false })).toBe("console");
});

test("production without SMTP refuses instead of logging a sign-in link", () => {
  expect(chooseDelivery({ e2e: false, smtpUrl: "", production: true })).toBe("missing_smtp");
});

test("invitation links point at the accept page", () => {
  expect(invitationUrl("http://localhost:3000", "inv_123")).toBe("http://localhost:3000/accept-invite/inv_123");
  expect(invitationUrl("https://tuesday.example.com/", "a b")).toBe("https://tuesday.example.com/accept-invite/a%20b");
});

test("the SMTP mailer sends text and HTML from EMAIL_FROM through one transport", async () => {
  const sent: unknown[] = [];
  let created = 0;
  const mailer = createSmtpMailer("smtp://user:pw@smtp.example.com:587", "Tuesday <t@example.com>", () => {
    created += 1;
    return { sendMail: async (message: unknown) => { sent.push(message); return {} as never; } };
  });
  await mailer.send({ to: "a@example.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" });
  await mailer.send({ to: "b@example.com", subject: "Yo", text: "Plain" });
  expect(created).toBe(1);
  expect(sent).toEqual([
    { from: "Tuesday <t@example.com>", to: "a@example.com", subject: "Hi", text: "Hello", html: "<p>Hello</p>" },
    { from: "Tuesday <t@example.com>", to: "b@example.com", subject: "Yo", text: "Plain" },
  ]);
});

test("createSmtpMailer passes headers through", async () => {
  const sendMail = vi.fn(async () => ({}));
  const mailer = createSmtpMailer("smtp://x", "Tuesday <a@b.c>", () => ({ sendMail }) as never);
  await mailer.send({ to: "p@q.r", subject: "s", text: "t", headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }));
});

test("there is a mailer only when SMTP_URL is set", () => {
  expect(smtpMailer({})).toBeUndefined();
  expect(smtpMailer({ SMTP_URL: "" })).toBeUndefined();
  expect(smtpMailer({ SMTP_URL: "smtp://smtp.example.com" })).toBeDefined();
});
