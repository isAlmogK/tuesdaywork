import { boolean, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import {
  type AfterSubmit, DEFAULT_FORM_DESIGN, FORM_ACCESS, type FormContent, type FormDesign, type FormQuestion, type LegacyAfterSubmit,
} from "../../form-text.ts";
import { organization, user } from "./auth.ts";
import { boards, groups, items } from "./work.ts";

const accountId = () => text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" });
const at = (name: string) => timestamp(name, { withTimezone: true });

/**
 * A public intake form on a board. Each submission creates an item, made as created_by. The title … access columns are
 * the live form (the public page, submissions, automations); draft is what the builder edits, copied live by
 * forms.publish. published_at is null until the first publish.
 */
export const forms = pgTable("forms", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  /** Random and URL-safe: the public link is /f/<token>. */
  token: text("token").notNull(),
  title: text("title").notNull(),
  /** Markdown. */
  intro: text("intro").notNull().default(""),
  /** In order; the first is always { columnId: "name" }. */
  questions: jsonb("questions").$type<FormQuestion[]>().notNull(),
  /** Where new items go; the board's first group when null. */
  groupId: uuid("group_id").references(() => groups.id, { onDelete: "set null" }),
  /** Rows from before 0021 may hold the legacy shapes: read with toAfterSubmit. */
  afterSubmit: jsonb("after_submit").$type<AfterSubmit | LegacyAfterSubmit>().notNull(),
  access: text("access", { enum: FORM_ACCESS }).notNull().default("public"),
  enabled: boolean("enabled").notNull().default(true),
  design: jsonb("design").$type<FormDesign>().notNull().default(DEFAULT_FORM_DESIGN),
  /** Read with toFormContent. */
  draft: jsonb("draft").$type<FormContent>().notNull(),
  publishedAt: at("published_at"),
  createdBy: text("created_by").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("forms_token_idx").on(t.token), index("forms_board_idx").on(t.accountId, t.boardId)]);

/**
 * One row per submission that passed the honeypot, fill-time and rate checks: the rate limits count them, and accepted
 * rows (an item was made) are the forms list's submission count. ip_hash is an HMAC of the IP, never the IP itself.
 */
export const formSubmissions = pgTable("form_submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  formId: uuid("form_id").notNull().references(() => forms.id, { onDelete: "cascade" }),
  ipHash: text("ip_hash").notNull(),
  accepted: boolean("accepted").notNull().default(false),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [index("form_submissions_form_idx").on(t.formId, t.createdAt)]);

/**
 * One row per public form upload start (POST /api/uploads with purpose form): the upload rate limits count them, and
 * rows older than a day are deleted as new ones arrive. ip_hash is an HMAC of the IP, never the IP itself.
 */
export const formUploadStarts = pgTable("form_upload_starts", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  formId: uuid("form_id").notNull().references(() => forms.id, { onDelete: "cascade" }),
  ipHash: text("ip_hash").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [index("form_upload_starts_form_idx").on(t.formId, t.createdAt)]);
