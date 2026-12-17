import { boolean, date, index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { REPLY_LABELS } from "../../automation-text.ts";
import { organization, user } from "./auth.ts";
import { boards, items } from "./work.ts";

const at = (name: string) => timestamp(name, { withTimezone: true });
const accountId = () => text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" });

export const MAILBOX_STATUSES = ["active", "paused", "needs_attention"] as const;
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number];
export const EMAIL_DIRECTIONS = ["in", "out"] as const;
export type EmailDirection = (typeof EMAIL_DIRECTIONS)[number];
export const EMAIL_STATUSES = ["received", "queued", "sent", "failed"] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];
/** Who set a received message's label: the team's AI, a teammate, the auto-reply headers, or Tuesday itself (no AI read it). */
export const LABEL_SOURCES = ["ai", "member", "header", "none"] as const;
export type LabelSource = (typeof LABEL_SOURCES)[number];

/** Where the sync stopped in the mailbox's All Mail folder. */
export interface MailboxCursor { uidValidity: string; lastUid: number }
export interface StoredAddress { address: string; name: string }
/** An attachment over 25 MB: listed, never downloaded. */
export interface SkippedAttachment { name: string; size: number }

/** A connected Google mailbox. It belongs to the team and works with the boards in mailbox_boards. */
export const mailboxes = pgTable("mailboxes", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  /**
   * The board for new people: the email rules that turn unknown senders into items are this board's. It is always one of
   * the mailbox's boards. Boards are soft-deleted, so the sync job (not this key) pauses a mailbox whose board is gone.
   */
  boardId: uuid("board_id").references(() => boards.id, { onDelete: "set null" }),
  /** Trimmed and lower-cased. */
  address: text("address").notNull(),
  /** The From name recipients see. */
  name: text("name").notNull(),
  signature: text("signature").notNull().default(""),
  /** Mail that contains this tag (any case) is skipped; empty matches nothing. Instantly's warm-up emails carry one. */
  warmupTag: text("warmup_tag").notNull().default(""),
  /** Received mail's text goes to Anthropic with the team's key, to label it (src/mailbox/label.ts). */
  readWithAi: boolean("read_with_ai").notNull().default(true),
  /** The app password, encrypted with TUESDAY_SECRET_KEY (ai/crypto.ts). No action returns it. */
  secret: text("secret").notNull(),
  status: text("status", { enum: MAILBOX_STATUSES }).notNull().default("active"),
  lastError: text("last_error"),
  lastSyncedAt: at("last_synced_at"),
  cursor: jsonb("cursor").$type<MailboxCursor>(),
  connectedBy: text("connected_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("mailboxes_address_idx").on(t.accountId, t.address),
  index("mailboxes_board_idx").on(t.accountId, t.boardId),
]);

/** The boards a mailbox works with: its matching reads every one's Email values. */
export const mailboxBoards = pgTable("mailbox_boards", {
  accountId: accountId(),
  mailboxId: uuid("mailbox_id").notNull().references(() => mailboxes.id, { onDelete: "cascade" }),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  /** The board's default mailbox for new emails. One a board (a partial unique index in 0047_mailbox_boards_rls.sql). */
  isDefault: boolean("is_default").notNull().default(false),
}, (t) => [
  primaryKey({ columns: [t.mailboxId, t.boardId] }),
  index("mailbox_boards_board_idx").on(t.accountId, t.boardId),
]);

/** One email on an item: received, sent from Tuesday, or sent elsewhere and seen by the sync. */
export const emailMessages = pgTable("email_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  mailboxId: uuid("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
  /** Kept after the mailbox is disconnected. */
  mailboxAddress: text("mailbox_address").notNull(),
  /** Null for a reply that is kept without an item. */
  itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }),
  /** The item's board, or the mailbox's board for new people when there is no item. */
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  /** The subitem whose Email value matched, when one did. */
  contactItemId: uuid("contact_item_id").references(() => items.id, { onDelete: "set null" }),
  /** Google's thread id, or "local:<uuid>" for a new thread sent from Tuesday until the sync meets Google's copy. */
  threadKey: text("thread_key").notNull(),
  /** The Message-ID header, angle brackets included. */
  messageId: text("message_id").notNull(),
  inReplyTo: text("in_reply_to"),
  references: jsonb("references").$type<string[]>().notNull().default([]),
  direction: text("direction", { enum: EMAIL_DIRECTIONS }).notNull(),
  fromAddress: text("from_address").notNull(),
  fromName: text("from_name").notNull().default(""),
  to: jsonb("to").$type<StoredAddress[]>().notNull().default([]),
  cc: jsonb("cc").$type<StoredAddress[]>().notNull().default([]),
  subject: text("subject").notNull().default(""),
  bodyText: text("body_text").notNull().default(""),
  autoReply: boolean("auto_reply").notNull().default(false),
  skippedAttachments: jsonb("skipped_attachments").$type<SkippedAttachment[]>().notNull().default([]),
  sentAt: at("sent_at").notNull(),
  status: text("status", { enum: EMAIL_STATUSES }).notNull(),
  /** Why sending failed. */
  error: text("error"),
  /** The teammate who sent it from Tuesday; null for received mail and mail sent elsewhere. */
  sentBy: text("sent_by").references(() => user.id, { onDelete: "set null" }),
  /** When a teammate marked the conversation done, and who. */
  handledAt: at("handled_at"),
  handledBy: text("handled_by").references(() => user.id, { onDelete: "set null" }),
  /** How the label job read a received message. Null until it has (and on sent mail). */
  label: text("label", { enum: REPLY_LABELS }),
  /** One line on why, at most 140 characters; empty when there is none. */
  labelReason: text("label_reason").notNull().default(""),
  labelSource: text("label_source", { enum: LABEL_SOURCES }),
  labelledAt: at("labelled_at"),
  /** When the person asked to be written to again, as the AI read it (an ISO day). */
  followUpOn: date("follow_up_on", { mode: "string" }),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("email_messages_message_idx").on(t.accountId, t.mailboxAddress, t.messageId),
  index("email_messages_item_idx").on(t.accountId, t.itemId),
  index("email_messages_thread_idx").on(t.accountId, t.mailboxId, t.threadKey),
  /** The daily AI read limit counts a team's labels of the last 24 hours. */
  index("email_messages_labelled_idx").on(t.accountId, t.labelledAt),
]);

export type MailboxRow = typeof mailboxes.$inferSelect;
export type MailboxBoardRow = typeof mailboxBoards.$inferSelect;
export type EmailMessageRow = typeof emailMessages.$inferSelect;
