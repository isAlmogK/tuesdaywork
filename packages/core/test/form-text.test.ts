import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { APPEARANCE_COLORS } from "../src/appearance.ts";
import {
  cleanQuestion, DEFAULT_AFTER_SUBMIT, DEFAULT_FORM_DESIGN, FORM_ACCENTS, FORM_CREATOR_LEFT, type FormColumnShape, formColumns, formProblems,
  NEW_QUESTION_TYPES, sameContent, toAfterSubmit, toFormContent, toPublicQuestions, uniqueTitle,
} from "../src/form-text.ts";

const columns: FormColumnShape[] = [
  { id: "c-email", title: "Email", type: "email", scope: "item", settings: {} },
  { id: "c-owner", title: "Owner", type: "people", scope: "item", settings: { multiple: true } },
  { id: "c-stage", title: "Stage", type: "status", scope: "item", settings: { labels: [{ id: "l-new", name: "New", color: "blue" }], doneLabelId: "l-new" } },
  { id: "c-topics", title: "Topics", type: "dropdown", scope: "item", settings: { options: [{ id: "o-a", name: "API", color: "gray" }], multiple: true } },
  { id: "c-plan", title: "Plan", type: "dropdown", scope: "item", settings: { options: [], multiple: false } },
  { id: "c-score", title: "Score", type: "rating", scope: "item", settings: { max: 7 } },
  { id: "c-seats", title: "Seats", type: "numbers", scope: "item", settings: { unit: "seats", unitPosition: "right", summary: "sum" } },
  { id: "c-docs", title: "Docs", type: "files", scope: "item", settings: {} },
  { id: "s-status", title: "Status", type: "status", scope: "subitem", settings: { labels: [] } },
];

test("forms ask only for item columns of the allowed types", () => {
  expect(formColumns(columns).map((c) => c.id)).toEqual(["c-email", "c-stage", "c-topics", "c-plan", "c-score", "c-seats", "c-docs"]);
});

test("deleted columns, People columns and a departed creator are problems", () => {
  const questions = [
    { columnId: "name", label: "Company", required: true },
    { columnId: "c-email", label: "Email", required: true },
    { columnId: "c-gone", label: "Gone", required: false },
    { columnId: "c-owner", label: "Owner", required: false },
  ];
  expect(formProblems(questions, columns)).toEqual([
    "Question 3: the column was deleted",
    "Question 4: Owner is a people column, which forms can't ask for",
  ]);
  expect(formProblems(questions.slice(0, 2), columns, false)).toEqual([FORM_CREATOR_LEFT]);
});

test("public questions carry labels, choices and limits, and skip what can't be asked", () => {
  const questions = [
    { columnId: "name", label: "Company", required: false },
    { columnId: "c-stage", label: "Stage", help: "  ", required: false },
    { columnId: "c-topics", label: "Topics", help: "Pick any", required: true },
    { columnId: "c-plan", label: "Plan", required: false },
    { columnId: "c-score", label: "Score", required: false },
    { columnId: "c-seats", label: "Seats", required: false },
    { columnId: "c-docs", label: "Docs", required: false },
    { columnId: "c-owner", label: "Owner", required: false },
    { columnId: "c-gone", label: "Gone", required: false },
  ];
  expect(toPublicQuestions(questions, columns)).toEqual([
    { columnId: "name", label: "Company", help: null, required: true, type: "name", options: [], multiple: false, max: null, unit: null, display: "dropdown" },
    { columnId: "c-stage", label: "Stage", help: null, required: false, type: "status", options: [{ id: "l-new", name: "New", color: "blue" }], multiple: false, max: null, unit: null, display: "dropdown" },
    { columnId: "c-topics", label: "Topics", help: "Pick any", required: true, type: "dropdown", options: [{ id: "o-a", name: "API", color: "gray" }], multiple: true, max: null, unit: null, display: "dropdown" },
    { columnId: "c-plan", label: "Plan", help: null, required: false, type: "dropdown", options: [], multiple: false, max: null, unit: null, display: "dropdown" },
    { columnId: "c-score", label: "Score", help: null, required: false, type: "rating", options: [], multiple: false, max: 7, unit: null, display: "dropdown" },
    { columnId: "c-seats", label: "Seats", help: null, required: false, type: "numbers", options: [], multiple: false, max: null, unit: "seats", display: "dropdown" },
    { columnId: "c-docs", label: "Docs", help: null, required: false, type: "files", options: [], multiple: true, max: null, unit: null, display: "dropdown" },
  ]);
});

test("buttons display and hidden choices reach the public questions", () => {
  const shown = toPublicQuestions([
    { columnId: "c-stage", label: "Stage", required: false, display: "buttons", hiddenChoices: ["l-new"] },
    { columnId: "c-topics", label: "Topics", required: false, hiddenChoices: ["o-gone"] },
    { columnId: "c-email", label: "Email", required: false, display: "buttons" },
  ], columns);
  expect(shown.map((q) => [q.columnId, q.display, q.options.map((o) => o.id)])).toEqual([
    ["c-stage", "buttons", []],
    ["c-topics", "dropdown", ["o-a"]],
    ["c-email", "dropdown", []],
  ]);
});

test("old after-submit values convert; new ones keep their redirect and a delay of up to 30 seconds", () => {
  expect(toAfterSubmit({ type: "message", text: "Thanks, Ana" })).toEqual({ text: "Thanks, Ana" });
  expect(toAfterSubmit({ type: "redirect", url: "https://example.com/book" }))
    .toEqual({ text: "Thanks! Your answers were sent.", redirectUrl: "https://example.com/book" });
  expect(toAfterSubmit({ text: "See you", redirectUrl: "https://example.com", redirectDelaySeconds: 4.4 }))
    .toEqual({ text: "See you", redirectUrl: "https://example.com", redirectDelaySeconds: 4 });
  expect(toAfterSubmit({ text: "", redirectUrl: "", redirectDelaySeconds: 0 })).toEqual({ text: "" });
  expect(toAfterSubmit({ text: "x", redirectDelaySeconds: 600 })).toEqual({ text: "x", redirectDelaySeconds: 30 });
  expect(toAfterSubmit(null)).toEqual(DEFAULT_AFTER_SUBMIT);
});

test("content reads back in one shape, so a draft and the live form compare equal whatever the key order", () => {
  const draft = toFormContent({
    access: "team", afterSubmit: { type: "message", text: "Thanks" }, groupId: null, design: { band: false, accent: "green" }, intro: "", title: "Leads",
    questions: [
      { required: true, label: "Company", columnId: "name" },
      { columnId: "c-stage", label: "Stage", help: "  ", required: false, display: "buttons", hiddenChoices: ["l-b", "l-a", "l-b"], syncTitle: false },
    ],
  });
  expect(draft).toEqual({
    title: "Leads", intro: "", design: { accent: "green", band: false }, groupId: null, afterSubmit: { text: "Thanks" }, access: "team",
    questions: [
      { columnId: "name", label: "Company", required: true },
      { columnId: "c-stage", label: "Stage", required: false, display: "buttons", hiddenChoices: ["l-a", "l-b"] },
    ],
  });
  expect(sameContent(draft, toFormContent(JSON.parse(JSON.stringify(draft))))).toBe(true);
  expect(sameContent(draft, { ...draft, title: "Leads 2" })).toBe(false);
  expect(toFormContent({})).toEqual({
    title: "", intro: "", questions: [], design: DEFAULT_FORM_DESIGN, groupId: null, afterSubmit: DEFAULT_AFTER_SUBMIT, access: "public",
  });
  expect(toFormContent({ design: { accent: "neon", band: "yes" } }).design).toEqual(DEFAULT_FORM_DESIGN);
  expect(cleanQuestion({ columnId: "name", label: "Name", required: true, display: "buttons", hiddenChoices: ["x"], syncTitle: true }))
    .toEqual({ columnId: "name", label: "Name", required: true });
});

test("the accents are the label colours", () => {
  expect([...FORM_ACCENTS].sort()).toEqual([...APPEARANCE_COLORS].sort());
});

test("new question types map to column types, and titles are made unique", () => {
  expect(NEW_QUESTION_TYPES.map((t) => [t.name, t.column])).toEqual([
    ["Short text", "text"], ["Long text", "long_text"], ["Email", "email"], ["Phone", "phone"], ["Number", "numbers"],
    ["Single choice", "status"], ["Multiple choice", "dropdown"], ["Date", "date"], ["Rating", "rating"], ["Checkbox", "checkbox"],
    ["Link", "link"], ["File", "files"],
  ]);
  expect(uniqueTitle("Short text", ["Name", "Status"])).toBe("Short text");
  expect(uniqueTitle("Short text", ["short text", "Short text 2"])).toBe("Short text 3");
});

test("form-text has no imports", () => {
  const source = readFileSync(new URL("../src/form-text.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/^\s*import\s/m);
});
