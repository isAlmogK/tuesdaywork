import type { GoalValue } from "@tuesday/core";
import { expect, test } from "vitest";
import { buildGoal, draftFromValue, draftReading, goalErrors, GOAL_FIELDS, previewDraft, type GoalPreview } from "./draft";

const B = "11111111-1111-4111-8111-111111111111";
const G = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const I = "44444444-4444-4444-8444-444444444444";

test("each way of measuring shows only the fields it needs", () => {
  expect(GOAL_FIELDS.board_done).toEqual(["board", "group"]);
  expect(GOAL_FIELDS.count).toEqual(["board", "group", "where", "target", "from"]);
  expect(GOAL_FIELDS.sum).toEqual(["board", "group", "where", "sumColumn", "target", "from"]);
  expect(GOAL_FIELDS.item).toEqual(["board", "item", "where"]);
  expect(GOAL_FIELDS.subitems).toEqual([]);
  expect(GOAL_FIELDS.targets).toEqual([]);
  expect(GOAL_FIELDS.manual).toEqual(["current", "target", "unit", "start"]);
});

test("a count needs a board and a target, and narrows by labels", () => {
  const draft = { ...draftFromValue(undefined, "count"), boardId: B, groupId: G, whereColumnId: C, whereType: "labels" as const, whereValues: ["won"], target: "1,000" };
  expect(buildGoal(draft)).toEqual({ ok: true, value: { measure: { kind: "count", boardId: B, groupId: G, where: { columnId: C, values: ["won"] } }, target: 1000 } });
  expect(buildGoal({ ...draft, boardId: "" })).toEqual({ ok: false, errors: { board: "Choose a board." } });
  expect(buildGoal({ ...draft, target: "" })).toEqual({ ok: false, errors: { target: "Enter a target." } });
  expect(buildGoal({ ...draft, target: "lots" })).toEqual({ ok: false, errors: { target: "Enter a number." } });
  expect(buildGoal({ ...draft, whereValues: [] })).toEqual({ ok: false, errors: { where: "Choose at least one label." } });
  // A count saved to come down (a target below its start) opens and saves as it was.
  const down: GoalValue = { measure: { kind: "count", boardId: B }, target: 10, start: 40 };
  expect(draftFromValue(down)).toMatchObject({ fromNow: false, target: "10", start: "40" });
  expect(buildGoal(draftFromValue(down))).toEqual({ ok: true, value: down });
});

test("only new ones from today starts at today's number and aims that many past it", () => {
  const draft = { ...draftFromValue(undefined, "count"), boardId: B, target: "15", fromNow: true };
  expect(buildGoal(draft, 44)).toEqual({ ok: true, value: { measure: { kind: "count", boardId: B }, target: 59, start: 44 } });
  // From 0 it is a plain goal.
  expect(buildGoal(draft, 0)).toEqual({ ok: true, value: { measure: { kind: "count", boardId: B }, target: 15 } });
  expect(buildGoal(draft)).toEqual({ ok: false, errors: { form: "Still reading the board. Try again in a moment." } });
  expect(buildGoal({ ...draft, target: "0" }, 44)).toEqual({ ok: false, errors: { target: "Enter a number above 0." } });
  expect(buildGoal({ ...draft, target: "-5" }, 44)).toEqual({ ok: false, errors: { target: "Enter a number above 0." } });
  // The number typed is what's wrong, even before the board is read.
  expect(buildGoal({ ...draft, target: "0" })).toEqual({ ok: false, errors: { target: "Enter a number above 0." } });
  // A saved one keeps the number it started at, whatever today's is, and opens showing how many new ones.
  const saved: GoalValue = { measure: { kind: "count", boardId: B }, target: 59, start: 44 };
  expect(draftFromValue(saved)).toMatchObject({ fromNow: true, target: "15", start: "44" });
  expect(buildGoal(draftFromValue(saved), 50)).toEqual({ ok: true, value: saved });
  // Back to everything so far (the form clears the start with it): the target is the number as typed.
  expect(buildGoal({ ...draftFromValue(saved), fromNow: false, start: "" })).toEqual({ ok: true, value: { measure: { kind: "count", boardId: B }, target: 15 } });
  // No float dust in what the form shows or saves.
  expect(draftFromValue({ measure: { kind: "sum", boardId: B, columnId: C }, target: 0.3, start: 0.1 }).target).toBe("0.2");
});

test("a checkbox narrows by checked, and a start is kept", () => {
  const draft = { ...draftFromValue(undefined, "sum"), boardId: B, sumColumnId: C, whereColumnId: G, whereType: "checkbox" as const, target: "40", start: "10", fromNow: true };
  expect(buildGoal(draft)).toEqual({ ok: true, value: { measure: { kind: "sum", boardId: B, columnId: C, where: { columnId: G, checked: true } }, target: 50, start: 10 } });
  expect(buildGoal({ ...draft, sumColumnId: "" })).toEqual({ ok: false, errors: { sumColumn: "Choose a number column." } });
});

test("items done, one item and steps set their own target", () => {
  const done = { ...draftFromValue(undefined, "board_done"), boardId: B, target: "99", start: "5" };
  expect(buildGoal(done)).toEqual({ ok: true, value: { measure: { kind: "board_done", boardId: B } } });
  const one = { ...draftFromValue(undefined, "item"), boardId: B, itemId: I };
  expect(buildGoal(one)).toEqual({ ok: true, value: { measure: { kind: "item", itemId: I } } });
  expect(buildGoal({ ...one, itemId: "" })).toEqual({ ok: false, errors: { item: "Choose an item." } });
  expect(buildGoal({ ...draftFromValue(undefined, "subitems"), status: "dropped" })).toEqual({ ok: true, value: { measure: { kind: "subitems" }, status: "dropped" } });
});

test("its own targets saves only the kind, and keeps a status override", () => {
  expect(buildGoal(draftFromValue(undefined, "targets"))).toEqual({ ok: true, value: { measure: { kind: "targets" } } });
  expect(buildGoal({ ...draftFromValue(undefined, "targets"), status: "achieved" })).toEqual({ ok: true, value: { measure: { kind: "targets" }, status: "achieved" } });
  const saved: GoalValue = { measure: { kind: "targets" }, status: "behind" };
  expect(draftFromValue(saved).kind).toBe("targets");
  expect(buildGoal(draftFromValue(saved))).toEqual({ ok: true, value: saved });
});

test("a number sent in takes its current value and a unit on either side", () => {
  const draft = { ...draftFromValue(undefined, "manual"), current: "3", target: "10", unit: " km ", unitPosition: "right" as const };
  expect(buildGoal(draft)).toEqual({ ok: true, value: { measure: { kind: "manual", current: 3 }, target: 10, unit: "km" } });
  expect(buildGoal({ ...draft, unit: "$", unitPosition: "left" })).toEqual({ ok: true, value: { measure: { kind: "manual", current: 3 }, target: 10, unit: "$", unitPosition: "left" } });
  expect(buildGoal({ ...draft, current: "" })).toEqual({ ok: false, errors: { current: "Enter the current number." } });
  expect(buildGoal({ ...draft, unit: "kilometres per day" })).toEqual({ ok: false, errors: { unit: "Keep the unit to 12 characters or fewer." } });
});

test("a saved goal opens as it was saved", () => {
  const values: GoalValue[] = [
    { measure: { kind: "sum", boardId: B, groupId: G, columnId: C, where: { columnId: I, values: ["a", "b"] } }, target: 10000, start: 500, status: "behind" },
    { measure: { kind: "item", itemId: I, where: { columnId: C, checked: true } } },
    { measure: { kind: "manual", current: 4 }, target: 12, unit: "$", unitPosition: "left" },
  ];
  for (const v of values) expect(buildGoal(draftFromValue(v))).toEqual({ ok: true, value: v });
  expect(draftFromValue(values[1]).whereType).toBe("checkbox");
});

test("server refusals land under the field they are about, in plain words", () => {
  const fields = (f: Record<string, string>) => ({ ok: false as const, code: "invalid" as const, message: "This goal can't be saved.", details: { fields: f } });
  expect(goalErrors(fields({ [`${C}.measure.groupId`]: "That group is on another board" }), C)).toEqual({ group: "That group isn't on this board. Choose another." });
  expect(goalErrors(fields({ [`${C}.measure.columnId`]: "x" }), C)).toEqual({ sumColumn: "Choose a Numbers or Rating column." });
  expect(goalErrors(fields({ [`${C}.measure.where.columnId`]: "x" }), C)).toEqual({ where: "Narrow by a Status, Priority, Dropdown or Checkbox column." });
  expect(goalErrors(fields({ [`${C}.measure.where.values`]: "x" }), C)).toEqual({ where: "Some of those labels are gone. Choose again." });
  expect(goalErrors({ ok: false, code: "not_found", message: "Board not found" }, C)).toEqual({ board: "That board was deleted. Choose another." });
  expect(goalErrors({ ok: false, code: "not_found", message: "Item not found" }, C)).toEqual({ item: "That item was deleted. Choose another." });
  expect(goalErrors({ ok: false, code: "not_found", message: "Group not found" }, C)).toEqual({ group: "That group was deleted. Choose another." });
  expect(goalErrors({ ok: false, code: "not_found", message: "Column not found" }, C)).toEqual({ form: "A column this goal uses was deleted. Choose again." });
  expect(goalErrors(fields({ "value.measure.columnId": "x" }), "value")).toEqual({ sumColumn: "Choose a Numbers or Rating column." });
  expect(goalErrors({ ok: false, code: "forbidden", message: "Only members can change items." }, C)).toEqual({ form: "Only members can change items." });
});

const NO_SOURCE = { boardId: null, boardName: null, groupName: null, columnTitle: null, itemName: null, whereText: null };
const preview = (over: Partial<GoalPreview>): GoalPreview => ({ current: 44, target: 1, start: 0, ratio: 44, done: true, unit: null, unitPosition: "right", source: NO_SOURCE, problem: null, ...over });

test("the preview reads a count plain, and before its target is typed", () => {
  const draft = { ...draftFromValue(undefined, "count"), boardId: B, fromNow: true };
  expect(previewDraft(draft)).toMatchObject({ fromNow: false, start: "", target: "1" });
  // Typing a target asks nothing new.
  expect(previewDraft({ ...draft, target: "15", start: "44" })).toMatchObject({ fromNow: false, start: "", target: "1" });
  expect(previewDraft({ ...draft, target: "0" })).toMatchObject({ target: "1" });
  expect(previewDraft({ ...draft, target: "lots" })).toMatchObject({ target: "1" });
  const done = { ...draftFromValue(undefined, "board_done"), boardId: B };
  expect(previewDraft(done)).toBe(done);
  expect(previewDraft(draftFromValue(undefined, "manual"))).toBeNull();
  expect(previewDraft(draftFromValue(undefined, "targets"))).toBeNull();
});

test("a draft reads as its card will", () => {
  const count = { ...draftFromValue(undefined, "count"), boardId: B };
  // No target yet: only how many there are right now.
  expect(draftReading(count, preview({}))).toEqual({ text: "–", ratio: null, done: false, live: 44 });
  expect(draftReading({ ...count, target: "88" }, preview({}))).toEqual({ text: "44 / 88", ratio: 0.5, done: false, live: 44 });
  expect(draftReading({ ...count, target: "15", fromNow: true }, preview({}))).toEqual({ text: "0 / 15", ratio: 0, done: false, live: 44 });
  // A saved start: three came since.
  expect(draftReading({ ...count, target: "15", fromNow: true, start: "41" }, preview({}))).toEqual({ text: "3 / 15", ratio: 0.2, done: false, live: 44 });
  expect(draftReading({ ...count, target: "15" }, null)).toEqual({ text: "–", ratio: null, done: false, live: null });
});

test("other kinds read from the preview, the form, or nothing yet", () => {
  const done = { ...draftFromValue(undefined, "board_done"), boardId: B };
  expect(draftReading(done, preview({ current: 14, target: 22, ratio: 14 / 22, done: false }))).toEqual({ text: "14 of 22", ratio: 14 / 22, done: false, live: null });
  expect(draftReading(done, preview({ current: null, problem: "no_status_column" }))).toEqual({ text: "No Status column", ratio: null, done: false, live: null });
  const manual = { ...draftFromValue(undefined, "manual"), current: "30", target: "120", start: "20", unit: "$", unitPosition: "left" as const };
  expect(draftReading(manual, null)).toEqual({ text: "$30 / $120", ratio: 0.1, done: false, live: null });
  expect(draftReading({ ...manual, current: "" }, null)).toEqual({ text: "–", ratio: null, done: false, live: null });
  expect(draftReading(draftFromValue(undefined, "targets"), null).text).toBe("No targets yet");
  expect(draftReading(draftFromValue(undefined, "subitems"), null).text).toBe("No steps yet");
});
