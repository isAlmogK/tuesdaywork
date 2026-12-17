import { sql } from "drizzle-orm";
import { boolean, date, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organization, user } from "./auth.ts";
import { comments, items } from "./work.ts";

const accountId = () => text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" });
const userId = () => text("user_id").notNull().references(() => user.id, { onDelete: "cascade" });

export const NOTIFICATION_KINDS = ["mention", "assigned", "comment", "automation", "email", "summary"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export const EMAIL_STATES = ["pending", "queued", "sent", "skipped"] as const;
export type EmailState = (typeof EMAIL_STATES)[number];
/** A replies summary's board and the time it counts (ISO, from exclusive, to inclusive). */
export interface SummaryMeta { boardId: string; from: string; to: string }

/** One Inbox entry for one user. A replies summary (kind summary) has no item: its board is in meta. */
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  userId: userId(),
  kind: text("kind", { enum: NOTIFICATION_KINDS }).notNull(),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }),
  actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
  commentId: uuid("comment_id").references(() => comments.id, { onDelete: "cascade" }),
  summary: text("summary").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
  clearedAt: timestamp("cleared_at", { withTimezone: true }),
  snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  /** Null: never emailed (automation rows, rows from before email notifications). See src/notification-email. */
  emailState: text("email_state", { enum: EMAIL_STATES }),
  /** The notification_email job that took the row (set with "queued"). */
  emailJobId: uuid("email_job_id"),
  /** Null except on a replies summary. Never emailed (email_state null). */
  meta: jsonb("meta").$type<SummaryMeta>(),
}, (t) => [
  index("notifications_user_idx").on(t.accountId, t.userId, t.clearedAt, t.createdAt),
  index("notifications_email_pending_idx").on(t.accountId, t.userId, t.createdAt).where(sql`email_state = 'pending'`),
]);

/** Per-user state of one item in My Work. */
export const myWorkItems = pgTable("my_work_items", {
  accountId: accountId(),
  userId: userId(),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.itemId] }), index("my_work_items_account_idx").on(t.accountId, t.userId)]);

/** One row per user per local day: the accepted plan and the day's reasons and brief. */
export const myWorkDays = pgTable("my_work_days", {
  accountId: accountId(),
  userId: userId(),
  day: date("day", { mode: "string" }).notNull(),
  plan: jsonb("plan").$type<string[] | null>(),
  reasons: jsonb("reasons").$type<{ itemId: string; reason: string }[]>().notNull().default([]),
  brief: text("brief"),
  source: text("source", { enum: ["ai", "rules"] }).notNull().default("rules"),
  aiRanAt: timestamp("ai_ran_at", { withTimezone: true }),
  plannedAt: timestamp("planned_at", { withTimezone: true }),
  shutdownAt: timestamp("shutdown_at", { withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.accountId, t.userId, t.day] }), index("my_work_days_account_idx").on(t.accountId, t.userId)]);

export const userPrefs = pgTable("user_prefs", {
  accountId: accountId(),
  userId: userId(),
  /** IANA name. Null until the browser sends one; null means UTC. */
  timeZone: text("time_zone"),
  defaultBoardId: uuid("default_board_id"),
  /** Boards whose items this person leaves out of their My Work (teammates are not affected). */
  hiddenBoardIds: uuid("hidden_board_ids").array().notNull().default([]),
  /** Standup days, ISO weekdays (1 = Monday … 7 = Sunday), for My Work's standup report. */
  standupDays: smallint("standup_days").array().notNull().default([]),
  /** Notification emails, per kind, for this team. */
  emailMentions: boolean("email_mentions").notNull().default(true),
  emailAssigned: boolean("email_assigned").notNull().default(true),
  emailComments: boolean("email_comments").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.accountId, t.userId] })]);

/** One row per notification email sent: the daily limit counts them, and a retried job finds its earlier send. Kept 2 days. */
export const notificationEmails = pgTable("notification_emails", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  userId: userId(),
  jobId: uuid("job_id").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  count: integer("count").notNull(),
}, (t) => [uniqueIndex("notification_emails_job_idx").on(t.accountId, t.jobId), index("notification_emails_user_idx").on(t.accountId, t.userId, t.sentAt)]);

export const accountSettings = pgTable("account_settings", {
  accountId: text("account_id").primaryKey().references(() => organization.id, { onDelete: "cascade" }),
  /** AES-256-GCM, base64 of iv | tag | ciphertext. Never returned by any action. */
  anthropicKey: text("anthropic_key"),
  /** Who saved the key and when. Null for a key saved before these were kept; cleared when the key is removed. */
  anthropicKeyAddedBy: text("anthropic_key_added_by").references(() => user.id, { onDelete: "set null" }),
  anthropicKeyAddedAt: timestamp("anthropic_key_added_at", { withTimezone: true }),
  /** IANA name for automation schedules and date triggers. Null until an admin sets it; null means UTC. */
  timeZone: text("time_zone"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
