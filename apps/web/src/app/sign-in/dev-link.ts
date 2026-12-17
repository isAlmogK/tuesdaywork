"use server";

import { schema } from "@tuesday/core";
import { and, desc, gt, like } from "drizzle-orm";
import { resolveAppUrl } from "@/lib/app-url";
import { db } from "@/lib/core";
import { devLinksAllowed, devSignInUrl, pickTokenFor } from "./dev-link-url";

// Development only: when no email server is configured, hand the pending sign-in link back to the
// page so nobody has to dig it out of the server log. It reads Better Auth's own pending token,
// because in `next dev` the auth route and this action don't share memory. Returns null in
// production, when SMTP is set, or when the app has a public address.
export async function devSignInLink(email: string, next: string | null): Promise<string | null> {
  if (!devLinksAllowed(process.env, resolveAppUrl())) return null;
  const { verification } = schema;
  const rows = await db
    .select({ identifier: verification.identifier, value: verification.value })
    .from(verification)
    .where(and(like(verification.identifier, "magic-link:%"), gt(verification.expiresAt, new Date())))
    .orderBy(desc(verification.createdAt))
    .limit(20);
  const token = pickTokenFor(rows, email);
  return token ? devSignInUrl(resolveAppUrl(), token, next) : null;
}
