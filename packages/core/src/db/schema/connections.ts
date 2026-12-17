import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { oauthClient, organization, user } from "./auth.ts";

/**
 * When each OAuth app last called Tuesday, per account and user. The bearer check writes it on the owner connection
 * (like api_tokens.last_used_at); actions only read and delete it.
 */
export const oauthAppUsage = pgTable("oauth_app_usage", {
  accountId: text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }),
  firstUsedAt: timestamp("first_used_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.accountId, t.userId, t.clientId] })]);
