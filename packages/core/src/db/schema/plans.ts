import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { BILLING, PLAN_IDS, PLAN_STATUSES } from "../../plans/plans.ts";
import { organization, user } from "./auth.ts";

/**
 * One row per team on Tuesday Cloud: its trial, plan and paid-until date (src/plans). tuesday_app may only select its own
 * row (0053); the team-creation hook, the plan:* commands and the hourly job write it through the owner connection.
 * The lock and deletion dates are computed from trial_ends_at and paid_until (teamAccess), never stored.
 */
export const teamPlans = pgTable("team_plans", {
  accountId: text("account_id").primaryKey().references(() => organization.id, { onDelete: "cascade" }),
  status: text("status", { enum: PLAN_STATUSES }).notNull(),
  /** Null while on a trial. */
  plan: text("plan", { enum: PLAN_IDS }),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  /** The first moment not paid for: --until 2027-12-31 stores 2028-01-01T00:00Z. */
  paidUntil: timestamp("paid_until", { withTimezone: true }),
  billing: text("billing", { enum: BILLING }),
  /** Overrides the plan's member limit (founding teams keep 25). */
  memberLimit: integer("member_limit"),
  /** Overrides the plan's mailbox limit (extra mailboxes are bought one at a time). */
  mailboxLimit: integer("mailbox_limit"),
  note: text("note"),
  /** Who made the team: finds a person's earlier trial. */
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  /** When a plan was turned on for a team that was not working. Mail received before it starts no rules. */
  resumedAt: timestamp("resumed_at", { withTimezone: true }),
  invoiceRequestedAt: timestamp("invoice_requested_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("team_plans_created_by_idx").on(t.createdBy),
  check("team_plans_status", sql`${t.status} in ('trial', 'active', 'free_forever')`),
  check("team_plans_trial_ends", sql`${t.status} <> 'trial' or ${t.trialEndsAt} is not null`),
  check("team_plans_active_paid", sql`${t.status} <> 'active' or (${t.plan} is not null and ${t.paidUntil} is not null)`),
]);

/** Plan emails sent, once each: kind, and ref (the deadline's ISO date) so a moved deadline gets a new email. */
export const planEmails = pgTable("plan_emails", {
  accountId: text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  ref: text("ref").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.accountId, t.kind, t.ref] })]);
