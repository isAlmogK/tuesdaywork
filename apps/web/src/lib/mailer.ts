import type { Mailer } from "@tuesday/core";
import nodemailer, { type Transporter } from "nodemailer";
import { resolveAppUrl } from "./app-url";
import { captureLink, e2eEnabled } from "./test-mailbox";

export type Delivery = "capture" | "smtp" | "console" | "missing_smtp";

export function chooseDelivery(env: { e2e: boolean; smtpUrl: string | undefined; production: boolean }): Delivery {
  if (env.e2e) return "capture";
  if (env.smtpUrl) return "smtp";
  return env.production ? "missing_smtp" : "console";
}

const DEFAULT_FROM = "Tuesday <no-reply@localhost>";
type Transport = Pick<Transporter, "sendMail">;

/** The one SMTP sender. Sign-in links, invitations and automation emails all go through it. */
export function createSmtpMailer(smtpUrl: string, from: string, createTransport: (url: string) => Transport = (url) => nodemailer.createTransport(url)): Mailer {
  let transport: Transport | undefined;
  return {
    async send(message) {
      transport ??= createTransport(smtpUrl);
      await transport.sendMail({
        from, to: message.to, subject: message.subject, text: message.text,
        ...(message.html ? { html: message.html } : {}), ...(message.headers ? { headers: message.headers } : {}),
      });
    },
  };
}

const cache = globalThis as typeof globalThis & { __tuesdayMailer?: Mailer };

/**
 * The server's mailer when SMTP_URL is set, else undefined: core then fails automation emails with "Email isn't set
 * up on this server". Reading process.env, one mailer (and one SMTP connection pool) per process.
 */
export function smtpMailer(env: Record<string, string | undefined> = process.env): Mailer | undefined {
  if (!env.SMTP_URL) return undefined;
  const make = () => createSmtpMailer(env.SMTP_URL!, env.EMAIL_FROM ?? DEFAULT_FROM);
  if (env !== process.env) return make();
  return (cache.__tuesdayMailer ??= make());
}

export async function deliver(to: string, subject: string, text: string, link: string): Promise<void> {
  const how = chooseDelivery({
    e2e: e2eEnabled(),
    smtpUrl: process.env.SMTP_URL,
    production: process.env.NODE_ENV === "production",
  });
  if (how === "capture") return captureLink(to, link);
  if (how === "console") {
    console.info(`[tuesday] ${subject} for ${to}: ${link}`);
    return;
  }
  const mailer = how === "smtp" ? smtpMailer() : undefined;
  if (!mailer) {
    throw new Error("SMTP_URL is not set, so Tuesday cannot send email. Set SMTP_URL (see .env.example).");
  }
  await mailer.send({ to, subject, text });
}

export function sendMagicLinkEmail(email: string, url: string): Promise<void> {
  return deliver(
    email,
    "Your Tuesday sign-in link",
    `Sign in to Tuesday:\n\n${url}\n\nThe link expires in 5 minutes. If you didn't ask for it, ignore this email.`,
    url,
  );
}

export function invitationUrl(baseUrl: string, invitationId: string): string {
  return new URL(`/accept-invite/${encodeURIComponent(invitationId)}`, baseUrl).toString();
}

export function sendInvitationEmail(input: { email: string; invitationId: string; teamName: string; inviterName: string }): Promise<void> {
  const url = invitationUrl(resolveAppUrl(), input.invitationId);
  return deliver(
    input.email,
    `${input.inviterName} invited you to ${input.teamName} on Tuesday`,
    `${input.inviterName} invited you to join ${input.teamName} on Tuesday.\n\nAccept the invitation:\n\n${url}\n`,
    url,
  );
}
