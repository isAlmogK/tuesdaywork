import { index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organization, user } from "./auth.ts";
import { boards, items } from "./work.ts";

const at = (name: string) => timestamp(name, { withTimezone: true });
const accountId = () => text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" });

/** One per person, across teams. Row-level security: user_id = app.user_id. Tokens are encrypted (ai/crypto.ts). */
export const googleCalendarConnections = pgTable("google_calendar_connections", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  googleEmail: text("google_email"),
  accessTokenEnc: text("access_token_enc").notNull(),
  refreshTokenEnc: text("refresh_token_enc"),
  expiresAt: at("expires_at").notNull(),
  scopes: text("scopes").array().notNull().default([]),
  /** The calendars that feed My Work; null until the person picks, which means the primary one. */
  calendarIds: text("calendar_ids").array(),
  /** Events the person marked done in My Work (calendar.setEventDone): left out of calendar.events. Old days are
   *  dropped on each write. */
  doneEvents: jsonb("done_events").$type<{ id: string; day: string }[]>().notNull().default([]),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const CALENDAR_SYNC_STATUSES = ["active", "paused"] as const;

/** A board's Date or Timeline column, written to one Google calendar on its owner's account. */
export const calendarSyncs = pgTable("calendar_syncs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  columnId: uuid("column_id").notNull(),
  ownerUserId: text("owner_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  googleCalendarId: text("google_calendar_id").notNull(),
  calendarName: text("calendar_name").notNull(),
  status: text("status", { enum: CALENDAR_SYNC_STATUSES }).notNull().default("active"),
  lastSyncedAt: at("last_synced_at"),
  lastError: text("last_error"),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("calendar_syncs_column_idx").on(t.boardId, t.columnId), index("calendar_syncs_account_idx").on(t.accountId)]);

/** Which items have an event in a sync's calendar, so turning the sync off can remove them. */
export const calendarEventLinks = pgTable("calendar_event_links", {
  accountId: accountId(),
  syncId: uuid("sync_id").notNull().references(() => calendarSyncs.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  googleEventId: text("google_event_id").notNull(),
}, (t) => [primaryKey({ columns: [t.syncId, t.itemId] })]);
