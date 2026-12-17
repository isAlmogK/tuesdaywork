import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { signupAccess } from "../db/schema/access.ts";
import { invitation, user } from "../db/schema/auth.ts";
import { invalid } from "../runtime/errors.ts";

export type SignupMode = "open" | "invite";
export interface SignupGate { mode: SignupMode; ownerEmails: string[] }

/** Error code on a refused sign-up; the sign-in page and form match on it. */
export const SIGNUP_INVITE_ONLY = "SIGNUP_INVITE_ONLY";
export const INVITE_ONLY_MESSAGE = "Sign-up is by invitation here. Ask the person who runs this Tuesday to add your email.";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** TUESDAY_SIGNUP (open | invite, default open) and TUESDAY_OWNER_EMAILS (comma-separated). */
export function signupFromEnv(env: Record<string, string | undefined>): SignupGate {
  const raw = env.TUESDAY_SIGNUP?.trim() || "open";
  if (raw !== "open" && raw !== "invite") throw new Error(`TUESDAY_SIGNUP must be "open" or "invite", not "${raw}".`);
  const ownerEmails = (env.TUESDAY_OWNER_EMAILS ?? "").split(",").map(normalizeEmail).filter(Boolean);
  return { mode: raw, ownerEmails };
}

/** Invite-only sign-up: an owner email, a pending unexpired invitation to any team, or the access list. */
export async function signupAllowed(db: Db, email: string, ownerEmails: readonly string[]): Promise<boolean> {
  const e = normalizeEmail(email);
  if (ownerEmails.map(normalizeEmail).includes(e)) return true;
  const [invited] = await db.select({ id: invitation.id }).from(invitation)
    .where(and(sql`lower(${invitation.email}) = ${e}`, eq(invitation.status, "pending"), gt(invitation.expiresAt, new Date())))
    .limit(1);
  if (invited) return true;
  const [listed] = await db.select({ email: signupAccess.email }).from(signupAccess).where(eq(signupAccess.email, e)).limit(1);
  return Boolean(listed);
}

export async function userExists(db: Db, email: string): Promise<boolean> {
  const [row] = await db.select({ id: user.id }).from(user).where(sql`lower(${user.email}) = ${normalizeEmail(email)}`).limit(1);
  return Boolean(row);
}

export async function grantAccess(db: Db, email: string, note?: string): Promise<"granted" | "updated"> {
  const e = normalizeEmail(email);
  if (!EMAIL.test(e)) throw invalid(`"${email}" isn't an email address.`);
  const [existing] = await db.select({ email: signupAccess.email }).from(signupAccess).where(eq(signupAccess.email, e));
  await db.insert(signupAccess).values({ email: e, note: note ?? null })
    .onConflictDoUpdate({ target: signupAccess.email, set: { note: note ?? null } });
  return existing ? "updated" : "granted";
}

export async function revokeAccess(db: Db, email: string): Promise<boolean> {
  const rows = await db.delete(signupAccess).where(eq(signupAccess.email, normalizeEmail(email))).returning({ email: signupAccess.email });
  return rows.length > 0;
}

export async function listAccess(db: Db): Promise<{ email: string; note: string | null; grantedAt: Date }[]> {
  return db.select().from(signupAccess).orderBy(desc(signupAccess.grantedAt), desc(signupAccess.email));
}
