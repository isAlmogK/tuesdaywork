import { type BoardShape, ENGAGED, REPLY_LABEL_FIELD } from "@tuesday/core/automation-text";
import { type Draft, emptyDraft } from "./draft";

export type RecipeCategoryId = "status" | "items" | "notify" | "boards" | "webhooks" | "email";
export interface RecipeCategory { id: RecipeCategoryId; title: string }

/** The gallery's headings, in order. */
export const RECIPE_CATEGORIES: RecipeCategory[] = [
  { id: "status", title: "Status changes" },
  { id: "items", title: "Items and dates" },
  { id: "notify", title: "Notifications and email" },
  { id: "boards", title: "Other boards" },
  { id: "webhooks", title: "Webhooks" },
  { id: "email", title: "Email" },
];

/**
 * `text` marks the sentence's blanks in brackets; recipeLabel strips them. Scratch has no category. `setup` recipes
 * make more than one rule, so the gallery opens their setup dialog instead of the builder.
 */
export interface Recipe { id: string; category: RecipeCategoryId | null; text: string; setup?: true; draft(board: BoardShape): Draft }

/** The board's first item column of a type, so a recipe starts with Status, Owner or Due date filled in. */
const first = (board: BoardShape, type: string) => board.columns.find((c) => c.scope === "item" && c.type === type)?.id;

export const RECIPES: Recipe[] = [
  {
    id: "status-move", category: "status", text: "When [Status] changes to [something], move the item to [a group].",
    draft: (b) => ({ ...emptyDraft(), trigger: { type: "column_changed", columnId: first(b, "status") }, actions: [{ type: "move_to_group" }] }),
  },
  {
    id: "created-assign", category: "items", text: "When an item is created, assign [a person].",
    draft: (b) => ({ ...emptyDraft(), trigger: { type: "item_created" }, actions: [{ type: "assign_person", columnId: first(b, "people") }] }),
  },
  {
    id: "date-notify", category: "items", text: "When [a date] arrives, notify [someone].",
    draft: (b) => ({
      ...emptyDraft(), trigger: { type: "date_arrives", columnId: first(b, "date"), offsetDays: 0, time: "09:00" },
      actions: [{ type: "notify", message: "{item} is due" }],
    }),
  },
  {
    id: "subitems-status", category: "status", text: "When all subitems are done, set [Status].",
    draft: (b) => ({ ...emptyDraft(), trigger: { type: "subitems_done" }, actions: [{ type: "set_column", columnId: first(b, "status") }] }),
  },
  {
    id: "status-notify", category: "status", text: "When [Status] changes to [something], notify [someone].",
    draft: (b) => ({ ...emptyDraft(), trigger: { type: "column_changed", columnId: first(b, "status") }, actions: [{ type: "notify", message: "{item} changed" }] }),
  },
  {
    id: "comment-notify", category: "notify", text: "When a comment is added, notify [the item's people].",
    draft: (b) => ({ ...emptyDraft(), trigger: { type: "comment_added" }, actions: [{ type: "notify", person: first(b, "people"), message: "New comment on {item}" }] }),
  },
  {
    id: "weekly-item", category: "items", text: "[Every week], create [an item].",
    draft: (b) => ({
      ...emptyDraft(), trigger: { type: "schedule", every: "week", days: [1], time: "09:00" },
      actions: [{ type: "create_item", groupId: b.groups[0]?.id, name: "Weekly check-in" }],
    }),
  },
  {
    id: "column-webhook", category: "webhooks", text: "When [a column] changes, call [a webhook].",
    draft: () => ({ ...emptyDraft(), trigger: { type: "column_changed" }, actions: [{ type: "webhook" }] }),
  },
  {
    id: "form-email", category: "notify", text: "When [a form] is submitted, email [someone].",
    draft: (b) => ({
      ...emptyDraft(), trigger: { type: "item_created", ...(b.forms?.[0] ? { formId: b.forms[0].id } : {}) },
      actions: [{ type: "send_email", subject: "New form answer: {item}", body: "**{item}** was submitted on {board}." }],
    }),
  },
  {
    id: "status-move-board", category: "boards", text: "When [Status] changes to [something], move the item to [another board].",
    draft: (b) => ({ ...emptyDraft(), trigger: { type: "column_changed", columnId: first(b, "status") }, actions: [{ type: "move_to_board" }] }),
  },
  {
    id: "moved-status", category: "boards", text: "When an item is moved to this board, set [Status].",
    draft: (b) => ({ ...emptyDraft(), trigger: { type: "moved_to_board" }, actions: [{ type: "set_column", columnId: first(b, "status") }] }),
  },
  {
    id: "email-leads", category: "email", setup: true,
    text: "Leads from cold email replies: create [an item] for each engaged reply and send [a daily summary].",
    draft: () => ({
      ...emptyDraft(), trigger: { type: "email_from_unknown" }, conditions: [{ field: REPLY_LABEL_FIELD, op: "is", value: ENGAGED }],
      actions: [{ type: "create_item" }, { type: "create_subitem" }],
    }),
  },
  {
    id: "reply-status", category: "email", text: "When a reply arrives on an item, set [Status].",
    draft: (b) => ({ ...emptyDraft(), trigger: { type: "email_received" }, actions: [{ type: "set_column", columnId: first(b, "status") }] }),
  },
  {
    id: "reply-summary", category: "email", text: "[Every day], send the replies summary to [someone].",
    draft: () => ({ ...emptyDraft(), trigger: { type: "schedule", every: "day", time: "08:00" }, actions: [{ type: "reply_summary" }] }),
  },
  { id: "scratch", category: null, text: "Start from scratch.", draft: () => emptyDraft() },
];

/** "When [Status] changes" → plain and blank parts, for underlining the blanks on a recipe card. */
export function recipeParts(text: string): { text: string; blank: boolean }[] {
  return text.split(/(\[[^\]]+\])/).filter((part) => part !== "").map((part) =>
    part.startsWith("[") && part.endsWith("]") ? { text: part.slice(1, -1), blank: true } : { text: part, blank: false });
}

/** The plain sentence: the card's accessible name. */
export const recipeLabel = (text: string) => text.replace(/\[([^\]]+)\]/g, "$1");

/** The categorised recipes whose sentence contains the query (case ignored), grouped in category order. */
export function searchRecipes(query: string): { category: RecipeCategory; recipes: Recipe[] }[] {
  const q = query.trim().toLowerCase();
  return RECIPE_CATEGORIES
    .map((category) => ({
      category,
      recipes: RECIPES.filter((r) => r.category === category.id && (q === "" || recipeLabel(r.text).toLowerCase().includes(q))),
    }))
    .filter((group) => group.recipes.length > 0);
}
