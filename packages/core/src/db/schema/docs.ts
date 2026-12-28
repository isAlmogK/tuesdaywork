import { sql } from "drizzle-orm";
import { type AnyPgColumn, check, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { FOLDER_APPEARANCE } from "../../appearance.ts";
import { organization, user } from "./auth.ts";
import { emailMessages } from "./mail.ts";
import { boards, columns, comments, items, workspaces } from "./work.ts";

const accountId = () => text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" });
const workspaceId = () => uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const deletedAt = () => timestamp("deleted_at", { withTimezone: true });

/** A top-level folder is depth 1; folders nest at most this deep. */
export const FOLDER_MAX_DEPTH = 3;

export const folders = pgTable("folders", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  workspaceId: workspaceId(),
  parentId: uuid("parent_id").references((): AnyPgColumn => folders.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  icon: text("icon").notNull().default(FOLDER_APPEARANCE.icon),
  color: text("color").notNull().default(FOLDER_APPEARANCE.color),
  position: doublePrecision("position").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [index("folders_workspace_idx").on(t.accountId, t.workspaceId), index("folders_parent_idx").on(t.parentId)]);

/** Markdown docs. folder_id null means the workspace root. */
export const docs = pgTable("docs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  workspaceId: workspaceId(),
  folderId: uuid("folder_id").references(() => folders.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [index("docs_workspace_idx").on(t.accountId, t.workspaceId), index("docs_folder_idx").on(t.folderId)]);

/**
 * Uploaded files. A file is in an item's Files cell (item_id + column_id), on an update (item_id + comment_id), on a
 * doc, in a folder, or at the workspace root (none of them). A draft attachment (item_id and draft_at, uploaded for an
 * update not posted yet) gets its comment_id, and loses draft_at, when the update is posted. A file items.moveToBoard
 * left without a Files column has item_id only and no draft_at. The id is chosen by the uploader before the bytes are stored, and storage_key is always
 * `files/{id}` (fileKey in src/storage/storage.ts).
 */
export const files = pgTable("files", {
  id: uuid("id").primaryKey(),
  accountId: accountId(),
  workspaceId: workspaceId(),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }),
  columnId: uuid("column_id").references(() => columns.id, { onDelete: "cascade" }),
  docId: uuid("doc_id").references(() => docs.id, { onDelete: "cascade" }),
  folderId: uuid("folder_id").references(() => folders.id, { onDelete: "cascade" }),
  commentId: uuid("comment_id").references(() => comments.id, { onDelete: "cascade" }),
  /** Set for an email's attachment (itemId is the email's item, so the file also shows in the item's Files tab). */
  emailMessageId: uuid("email_message_id").references((): AnyPgColumn => emailMessages.id, { onDelete: "cascade" }),
  /** Set while the file is a draft attachment (uploaded for an update not posted yet); cleared when it's posted. */
  draftAt: timestamp("draft_at", { withTimezone: true }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  /** Where its current bytes are: files/{id} until files.updateText saves new ones under another key. */
  storageKey: text("storage_key").notNull().unique(),
  uploadedBy: text("uploaded_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  /** When its content was last saved (files.updateText); the upload time until then. */
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
}, (t) => [
  index("files_workspace_idx").on(t.accountId, t.workspaceId),
  index("files_item_idx").on(t.itemId),
  index("files_doc_idx").on(t.docId),
  index("files_folder_idx").on(t.folderId),
  index("files_comment_idx").on(t.commentId),
  index("files_email_message_idx").on(t.emailMessageId),
  check("files_one_place", sql`num_nonnulls(${t.itemId}, ${t.docId}, ${t.folderId}) <= 1`),
  // A Files cell needs its item; an item's file may have no column (items.moveToBoard found no Files column for it).
  check("files_item_column", sql`${t.columnId} is null or ${t.itemId} is not null`),
]);

/**
 * Keys no files row points at any more, so purgeFiles can still delete the bytes: the row is gone (a workspace, group or
 * column deleted for good takes its files' rows with it) or has newer content. A key can come into use again (undo).
 * Written only by the triggers in drizzle/0056 and 0060; tuesday_app has no access.
 */
export const removedFiles = pgTable("removed_files", {
  storageKey: text("storage_key").primaryKey(),
  removedAt: timestamp("removed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("removed_files_removed_at_idx").on(t.removedAt)]);

export const IMPORT_SOURCES = ["file", "description"] as const;
export const IMPORT_STATUSES = ["uploaded", "previewed", "running", "done", "failed"] as const;
export type ImportJobStatus = (typeof IMPORT_STATUSES)[number];

/**
 * One import. A file import's job is created by the upload (status "uploaded", id = uploadId, stored at
 * `imports/{id}`); import.start checks it and saves the checked board description ("previewed"). cursor is the index
 * of the next top-level item to create. description and the uploaded file are cleared 7 days after updated_at.
 */
export const importJobs = pgTable("import_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: accountId(),
  createdBy: text("created_by").notNull().references(() => user.id, { onDelete: "cascade" }),
  source: text("source", { enum: IMPORT_SOURCES }).notNull(),
  status: text("status", { enum: IMPORT_STATUSES }).notNull(),
  fileName: text("file_name"),
  description: jsonb("description").$type<Record<string, unknown> | null>(),
  cursor: integer("cursor").notNull().default(0),
  report: jsonb("report").$type<Record<string, unknown>>().notNull().default({}),
  boardId: uuid("board_id").references(() => boards.id, { onDelete: "set null" }),
  clearedAt: timestamp("cleared_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("import_jobs_account_idx").on(t.accountId, t.updatedAt)]);
