/**
 * /.well-known/security.txt (RFC 9116): where to report a security problem. The terms' "security policy" links here.
 * Expires is worked out from the day it is read, so it is always ahead and never a year or more away.
 */
const DAY_MS = 86_400_000;
/** How far ahead Expires is, from the start of the day it is read (UTC): well under the RFC's one year. */
const EXPIRES_AFTER_DAYS = 180;

export function securityTxt({ email, appUrl, now }: { email: string | null; appUrl: string; now: Date }): string {
  const origin = appUrl.replace(/\/+$/, "");
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return [
    `Contact: ${email ? `mailto:${email}` : `${origin}/contact`}`,
    `Expires: ${new Date(today + EXPIRES_AFTER_DAYS * DAY_MS).toISOString()}`,
    "Preferred-Languages: en",
    `Canonical: ${origin}/.well-known/security.txt`,
  ].join("\n") + "\n";
}
