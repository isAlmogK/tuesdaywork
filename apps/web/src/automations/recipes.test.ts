import { type BoardShape, describeRule } from "@tuesday/core/automation-text";
import { expect, test } from "vitest";
import { missingBlanks, toRuleInput } from "./draft";
import { RECIPE_CATEGORIES, RECIPES, recipeLabel, recipeParts, searchRecipes } from "./recipes";

const board: BoardShape = {
  name: "Launch",
  columns: [
    { id: "c-owner", title: "Owner", type: "people", scope: "item", settings: {} },
    { id: "c-status", title: "Status", type: "status", scope: "item", settings: { labels: [{ id: "l-done", name: "Done", color: "green" }] } },
    { id: "c-due", title: "Due date", type: "date", scope: "item", settings: {} },
  ],
  groups: [{ id: "g-tasks", name: "Tasks" }],
  members: [{ userId: "u-ana", name: "Ana" }],
};
const draft = (id: string, b = board) => RECIPES.find((r) => r.id === id)!.draft(b);

test("the recipes are the spec's, in order, and their labels match the e2e button names", () => {
  expect(RECIPES.map((r) => recipeLabel(r.text))).toEqual([
    "When Status changes to something, move the item to a group.",
    "When an item is created, assign a person.",
    "When a date arrives, notify someone.",
    "When all subitems are done, set Status.",
    "When Status changes to something, notify someone.",
    "When a comment is added, notify the item's people.",
    "Every week, create an item.",
    "When a column changes, call a webhook.",
    "When a form is submitted, email someone.",
    "When Status changes to something, move the item to another board.",
    "When an item is moved to this board, set Status.",
    "Leads from cold email replies: create an item for each engaged reply and send a daily summary.",
    "When a reply arrives on an item, set Status.",
    "Every day, send the replies summary to someone.",
    "Start from scratch.",
  ]);
});

test("every recipe but scratch has one known category, and the categories keep the spec's order", () => {
  expect(RECIPE_CATEGORIES.map((c) => c.title)).toEqual(["Status changes", "Items and dates", "Notifications and email", "Other boards", "Webhooks", "Email"]);
  const ids = new Set(RECIPE_CATEGORIES.map((c) => c.id));
  for (const r of RECIPES) {
    if (r.id === "scratch") expect(r.category).toBeNull();
    else expect(ids.has(r.category!)).toBe(true);
  }
  expect(searchRecipes("").map((g) => [g.category.id, g.recipes.map((r) => r.id)])).toEqual([
    ["status", ["status-move", "subitems-status", "status-notify"]],
    ["items", ["created-assign", "date-notify", "weekly-item"]],
    ["notify", ["comment-notify", "form-email"]],
    ["boards", ["status-move-board", "moved-status"]],
    ["webhooks", ["column-webhook"]],
    ["email", ["email-leads", "reply-status", "reply-summary"]],
  ]);
});

test("the leads recipe opens a setup instead of the builder, and still has a draft to start from", () => {
  const recipe = RECIPES.find((r) => r.id === "email-leads")!;
  expect(recipe).toMatchObject({ category: "email", setup: true });
  expect(recipe.draft(board).trigger).toEqual({ type: "email_from_unknown" });
  expect(recipe.draft(board).conditions).toEqual([{ field: "reply.label", op: "is", value: "engaged" }]);
  expect(RECIPES.filter((r) => r.setup).map((r) => r.id)).toEqual(["email-leads"]);
});

test("recipeParts splits the bracketed blanks out, and joins back to the label", () => {
  expect(recipeParts("When [Status] changes to [something], move the item to [a group].")).toEqual([
    { text: "When ", blank: false },
    { text: "Status", blank: true },
    { text: " changes to ", blank: false },
    { text: "something", blank: true },
    { text: ", move the item to ", blank: false },
    { text: "a group", blank: true },
    { text: ".", blank: false },
  ]);
  expect(recipeParts("Start from scratch.")).toEqual([{ text: "Start from scratch.", blank: false }]);
  for (const r of RECIPES) expect(recipeParts(r.text).map((p) => p.text).join("")).toBe(recipeLabel(r.text));
});

test("searchRecipes ignores case and drops categories with no match", () => {
  expect(searchRecipes("WEBHOOK").map((g) => [g.category.id, g.recipes.map((r) => r.id)])).toEqual([["webhooks", ["column-webhook"]]]);
  expect(searchRecipes("  notify ").flatMap((g) => g.recipes.map((r) => r.id))).toEqual(["status-notify", "date-notify", "comment-notify"]);
  expect(searchRecipes("zzz")).toEqual([]);
  expect(searchRecipes("scratch")).toEqual([]);
});

test("recipes fill what the board allows and leave the rest as blanks", () => {
  expect(missingBlanks(draft("status-move"))).toEqual(["actions.0.groupId"]);
  expect(missingBlanks(draft("created-assign"))).toEqual(["actions.0.person"]);
  expect(missingBlanks(draft("date-notify"))).toEqual(["actions.0.person"]);
  expect(missingBlanks(draft("subitems-status"))).toEqual(["actions.0.value"]);
  expect(missingBlanks(draft("status-notify"))).toEqual(["actions.0.person"]);
  expect(missingBlanks(draft("comment-notify"))).toEqual([]);
  expect(missingBlanks(draft("weekly-item"))).toEqual([]);
  expect(missingBlanks(draft("column-webhook"))).toEqual(["trigger.columnId", "actions.0.url"]);
  expect(missingBlanks(draft("scratch"))).toEqual(["trigger.type", "actions.0.type"]);
  expect(describeRule(toRuleInput(draft("weekly-item")), board)).toBe("Every Monday at 09:00, create the item “Weekly check-in” in Tasks");
  expect(describeRule(toRuleInput(draft("comment-notify")), board)).toBe("When a comment is added, notify the people in Owner");
});

test("the reply recipes: a Status from a reply on an item, and the daily summary with no item step", () => {
  expect(draft("reply-status").trigger).toEqual({ type: "email_received" });
  expect(missingBlanks(draft("reply-status"))).toEqual(["actions.0.value"]);
  expect(missingBlanks(draft("reply-summary"))).toEqual(["actions.0.person"]);
  const summary = { ...draft("reply-summary"), actions: [{ type: "reply_summary" as const, person: "creator" }] };
  expect(describeRule(toRuleInput(summary), board)).toBe("Every day at 08:00, send the replies summary to the rule's creator");
  const status = { ...draft("reply-status"), actions: [{ type: "set_column" as const, columnId: "c-status", value: "l-done" }] };
  expect(describeRule(toRuleInput(status), board)).toBe("When a reply arrives on an item, set Status to Done");
});

test("on a board without a Status column, the column stays a blank", () => {
  expect(missingBlanks(draft("status-move", { ...board, columns: [] }))).toEqual(["trigger.columnId", "actions.0.groupId"]);
});

test("the intake recipes start from the board's first form and Status column", () => {
  const withForm: BoardShape = { ...board, forms: [{ id: "f-demo", title: "Demo Request" }] };
  expect(draft("form-email", withForm).trigger).toEqual({ type: "item_created", formId: "f-demo" });
  expect(missingBlanks(draft("form-email", withForm))).toEqual(["actions.0.to"]);
  expect(missingBlanks(draft("status-move-board"))).toEqual(["actions.0.boardId", "actions.0.groupId"]);
  expect(missingBlanks(draft("moved-status"))).toEqual(["actions.0.value"]);
  expect(describeRule(toRuleInput({ ...draft("form-email", withForm), actions: [{ ...draft("form-email", withForm).actions[0]!, to: "u-ana" }] }), withForm))
    .toBe("When the Demo Request form is submitted, email Ana");
});
