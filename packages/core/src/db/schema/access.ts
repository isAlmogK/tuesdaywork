import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Emails the owner lets create an account while sign-up is invite-only (TUESDAY_SIGNUP=invite). Global: no team, no
 * row-level security, and no grant to tuesday_app (0026). Only the auth layer and the access:* commands use it.
 */
export const signupAccess = pgTable("signup_access", {
  /** Trimmed and lower-cased. */
  email: text("email").primaryKey(),
  note: text("note"),
  grantedAt: timestamp("granted_at", { withTimezone: true }).defaultNow().notNull(),
});
