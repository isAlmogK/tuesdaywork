import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { Condition, RuleAction, Trigger } from "../../automation-text.ts";
import type { LookupResult } from "../../lookup/types.ts";
import { organization, user } from "./auth.ts";
import { boards, items } from "./work.ts";

const accountId = () => text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" });
const at = (name: string) => timestamp(name, { withTimezone: true });

/** One row per rule. The rule runs with created_by's rights. */
export const automations = pgTable("automations", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  /** Optional; the list shows the sentence when it is empty. */
  name: text("name").notNull().default(""),
  enabled: boolean("enabled").notNull().default(true),
  trigger: jsonb("trigger").$type<Trigger>().notNull(),
  conditions: jsonb("conditions").$type<Condition[]>().notNull().default([]),
  actions: jsonb("actions").$type<RuleAction[]>().notNull(),
  /** Random per rule; signs webhook calls. */
  webhookSecret: text("webhook_secret").notNull(),
  /** Schedules only. */
  nextRunAt: at("next_run_at"),
  /** Date triggers only: dates up to this instant have fired. */
  checkedUntil: at("checked_until"),
  /** Set when Tuesday switches the rule off itself. */
  disabledReason: text("disabled_reason"),
  createdBy: text("created_by").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("automations_board_idx").on(t.accountId, t.boardId)]);

export const JOB_STATUSES = ["queued", "running", "done", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const RUN_STATUSES = ["succeeded", "failed", "skipped"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export const SKIP_REASONS = ["conditions_not_met", "chain_limit", "rule_off", "item_gone", "item_moved", "already_on_board", "no_replies"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** One result per action that ran: ok, or the error that stopped the run. A send_email step also records whom it emailed. */
export interface RunStep { type: string; ok: boolean; error?: { code: string; message: string }; sent?: { userIds: string[]; addresses: string[] } }

/** A kind "automation" job. steps keeps finished steps, so a retry carries on from the step that failed. */
export interface JobPayload {
  automationId: string;
  itemId: string | null;
  event: { type: string; payload: Record<string, unknown> };
  depth: number;
  steps: RunStep[];
  /** The item an earlier create_item step made (schedule rules notify about it). */
  createdItemId?: string;
  /** Fingerprint of the rule's actions that `steps` ran, saved with a retry. A retry resumes only when it still matches. */
  doneActions?: string;
  /** The created item's name: `{item}` in an email rule's notify message. */
  createdItemName?: string;
  /** An email rule's lookup answer, kept so a retry doesn't ask the source again. Never holds a key. */
  lookup?: LookupResult;
  /** How often an email rule has waited for the source to see the reply. */
  lookupWaits?: number;
  /**
   * An email rule a teammate started with Add as lead (replies.addAsLead): it runs its steps whatever its conditions say,
   * goes on when the lookup finds nobody, and doesn't wait for the source to see the reply.
   */
  force?: boolean;
}

/** A calendar job. write: make the item's event match the item now (or remove it). remove: delete one event.
 *  backfill: write a batch of the sync's dated items after `cursor` (an item id), then queue the next batch. */
export interface CalendarJobPayload {
  calendar: "write" | "remove" | "backfill"; syncId: string; itemId?: string; cursor?: string;
  /** remove only: the sync may already be deleted (turning sync off), so the job carries what it needs. */
  calendarId?: string; ownerUserId?: string;
}

/** One person's notification email: the Inbox rows the sweep queued for them (src/notification-email). */
export interface NotificationEmailPayload { notificationEmail: { userId: string; notificationIds: string[] } }

/** A mailbox job (src/mailbox): check a mailbox for new mail, pull history for some addresses, send a queued email, or label a received one. */
export type MailboxJobPayload =
  | { mailbox: "sync"; mailboxId: string }
  | { mailbox: "backfill"; mailboxId: string; addresses: string[] }
  | { mailbox: "send"; messageId: string }
  /** Label a received message (src/mailbox/label.ts); messageId is the email_messages row id. */
  | { mailbox: "label"; messageId: string };

export const JOB_KINDS = ["automation", "calendar", "notification_email", "mailbox_sync", "mailbox_backfill", "mailbox_send", "mailbox_label"] as const;

/** A general queue: automation rules, Google Calendar writes and notification emails. */
export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  kind: text("kind", { enum: JOB_KINDS }).notNull(),
  payload: jsonb("payload").$type<JobPayload | CalendarJobPayload | NotificationEmailPayload | MailboxJobPayload>().notNull(),
  runAt: at("run_at").notNull().defaultNow(),
  status: text("status", { enum: JOB_STATUSES }).notNull().default("queued"),
  /** How many times the job was claimed. */
  attempts: integer("attempts").notNull().default(0),
  lockedUntil: at("locked_until"),
  idempotencyKey: text("idempotency_key").notNull(),
  lastError: text("last_error"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("jobs_idempotency_idx").on(t.accountId, t.idempotencyKey), index("jobs_due_idx").on(t.status, t.runAt)]);

/** Run history: one row per run that finished (succeeded, failed for good, or skipped). */
export const automationRuns = pgTable("automation_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  automationId: uuid("automation_id").notNull().references(() => automations.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  event: jsonb("event").$type<Record<string, unknown>>().notNull(),
  status: text("status", { enum: RUN_STATUSES }).notNull(),
  reason: text("reason", { enum: SKIP_REASONS }),
  steps: jsonb("steps").$type<RunStep[]>().notNull().default([]),
  error: text("error"),
  depth: integer("depth").notNull().default(1),
  startedAt: at("started_at").notNull().defaultNow(),
  finishedAt: at("finished_at").notNull().defaultNow(),
}, (t) => [index("automation_runs_rule_idx").on(t.accountId, t.automationId, t.startedAt)]);

/**
 * One row per email an automation sent, to a member (user_id) or a typed or Email-column address (address): the hourly
 * limit counts them, and a retried job skips whoever its earlier attempt already emailed. No foreign keys on the rule
 * or the job: the count outlives both.
 */
export const emailSends = pgTable("email_sends", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  automationId: uuid("automation_id").notNull(),
  jobId: uuid("job_id").notNull(),
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
  address: text("address"),
  sentAt: at("sent_at").notNull().defaultNow(),
}, (t) => [
  index("email_sends_account_idx").on(t.accountId, t.sentAt),
  index("email_sends_job_idx").on(t.jobId),
  check("email_sends_one_recipient", sql`num_nonnulls(${t.userId}, ${t.address}) = 1`),
]);
