import { magicLinkUrls } from "@/lib/auth-helpers";

/** Only a development server without email, at a local address: anyone who can reach it can ask for anyone's link. */
export function devLinksAllowed(env: { NODE_ENV?: string; SMTP_URL?: string }, appUrl: string): boolean {
  if (env.NODE_ENV === "production" || env.SMTP_URL) return false;
  const host = new URL(appUrl).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
}

/** The newest pending magic-link token for this email, from Better Auth's verification rows. */
export function pickTokenFor(rows: { identifier: string; value: string }[], email: string): string | null {
  const wanted = email.trim().toLowerCase();
  for (const row of rows) {
    try {
      const value = JSON.parse(row.value) as { email?: string };
      if (value.email?.toLowerCase() === wanted) return row.identifier.slice("magic-link:".length);
    } catch {
      // Not a magic-link value; skip it.
    }
  }
  return null;
}

export function devSignInUrl(baseUrl: string, token: string, next: string | null): string {
  const url = new URL("/api/auth/magic-link/verify", baseUrl);
  url.searchParams.set("token", token);
  for (const [key, value] of Object.entries(magicLinkUrls(next))) url.searchParams.set(key, value);
  return url.toString();
}
