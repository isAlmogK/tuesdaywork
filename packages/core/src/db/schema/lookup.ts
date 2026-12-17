import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organization, user } from "./auth.ts";

const at = (name: string) => timestamp(name, { withTimezone: true });
const accountId = () => text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" });

export const LOOKUP_KINDS = ["instantly", "url"] as const;
export type LookupKind = (typeof LOOKUP_KINDS)[number];
export const LOOKUP_STATUSES = ["active", "needs_attention"] as const;

/** Where an email rule asks who a sender is: Instantly, or a URL the team runs. */
export const lookupSources = pgTable("lookup_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  kind: text("kind", { enum: LOOKUP_KINDS }).notNull(),
  name: text("name").notNull(),
  /** kind "url": the https address asked. Null for Instantly. */
  url: text("url"),
  /** Encrypted with TUESDAY_SECRET_KEY: Instantly's API key, or the secret a custom URL's requests are signed with. Never returned. */
  secret: text("secret").notNull(),
  status: text("status", { enum: LOOKUP_STATUSES }).notNull().default("active"),
  lastError: text("last_error"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [index("lookup_sources_account_idx").on(t.accountId)]);

export type LookupSourceRow = typeof lookupSources.$inferSelect;
