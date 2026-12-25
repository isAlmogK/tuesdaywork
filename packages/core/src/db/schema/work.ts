import { type AnyPgColumn, doublePrecision, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organization, user } from "./auth.ts";
import { BOARD_APPEARANCE, WORKSPACE_APPEARANCE } from "../../appearance.ts";
import { folders } from "./docs.ts";

const base = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: text("account_id").notNull().references(() => organization.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workspaces = pgTable("workspaces", {
  ...base(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  icon: text("icon").notNull().default(WORKSPACE_APPEARANCE.icon),
  color: text("color").notNull().default(WORKSPACE_APPEARANCE.color),
  /** The team's shared sidebar order: ascending, ties by creation. */
  position: doublePrecision("position").notNull(),
}, (t) => [index("workspaces_account_idx").on(t.accountId)]);

/** The views a board can add beyond Table and Kanban (which every board has), in tab order: Goals (each goal's
 *  progress, for a board with a Goal column) comes first, then Calendar and Timeline. */
export const BOARD_ADDED_VIEWS = ["goals", "calendar", "timeline"] as const;
export type BoardAddedView = (typeof BOARD_ADDED_VIEWS)[number];

export const boards = pgTable("boards", {
  ...base(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  icon: text("icon").notNull().default(BOARD_APPEARANCE.icon),
  color: text("color").notNull().default(BOARD_APPEARANCE.color),
  /** null is the workspace root. Folders and boards in one parent share one position space. */
  folderId: uuid("folder_id").references((): AnyPgColumn => folders.id, { onDelete: "set null" }),
  position: doublePrecision("position").notNull(),
  /** The added views (BOARD_ADDED_VIEWS), in tab order. Form shows once the board has a form, not from here. */
  views: text("views").array().$type<BoardAddedView[]>().notNull().default([]),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (t) => [index("boards_workspace_idx").on(t.workspaceId), index("boards_folder_idx").on(t.accountId, t.workspaceId, t.folderId)]);

export const groups = pgTable("groups", {
  ...base(),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color").notNull().default("gray"),
  position: doublePrecision("position").notNull(),
}, (t) => [index("groups_board_idx").on(t.boardId)]);

export const columns = pgTable("columns", {
  ...base(),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  scope: text("scope", { enum: ["item", "subitem"] }).notNull(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  position: doublePrecision("position").notNull(),
}, (t) => [index("columns_board_idx").on(t.boardId)]);

export const items = pgTable("items", {
  ...base(),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  parentId: uuid("parent_id").references((): AnyPgColumn => items.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  position: doublePrecision("position").notNull(),
  values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (t) => [
  index("items_board_idx").on(t.boardId),
  index("items_group_idx").on(t.groupId),
  index("items_parent_idx").on(t.parentId),
]);

export const comments = pgTable("comments", {
  ...base(),
  itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  /** Null once the author deleted their account: the words stay, credited to no one (deleteUser). */
  authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  mentions: text("mentions").array().notNull().default([]),
}, (t) => [index("comments_item_idx").on(t.itemId)]);

export const activity = pgTable("activity", {
  ...base(),
  actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
  via: text("via").notNull(),
  /** Set when an automation made the change (actor.via "automation"). No foreign key: the log outlives the rule. */
  automationId: uuid("automation_id"),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: uuid("target_id").notNull(),
  before: jsonb("before").$type<Record<string, unknown> | null>(),
  after: jsonb("after").$type<Record<string, unknown> | null>(),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
}, (t) => [index("activity_target_idx").on(t.targetId), index("activity_account_idx").on(t.accountId, t.createdAt)]);
