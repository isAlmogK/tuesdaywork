import { DEFAULT_AFTER_SUBMIT, DEFAULT_FORM_DESIGN, type FormColumnShape, type FormContent } from "@tuesday/core/form-text";
import { expect, test } from "vitest";
import type { Form } from "@/lib/types";
import {
  addAllColumns, addColumnQuestion, answersLabel, askableColumns, columnShapes, delaySeconds, formStatus, formUrl, insertQuestion, moveQuestion,
  moveQuestionTo, pickForm, plusMenu, previewForm, previewQuestions, publishButtonLabel, publishClick, publishDisabled, publishProblems, publishState, publishWarnings,
  questionError, questionWarning, removeQuestion, setAfterSubmit, setChoiceVisible, setHidden, syncedTitles, updateQuestion,
} from "./draft";

const columns: FormColumnShape[] = [
  { id: "c-owner", title: "Owner", type: "people", scope: "item", settings: {} },
  { id: "c-status", title: "Status", type: "status", scope: "item", settings: { labels: [{ id: "l-new", name: "New", color: "blue" }, { id: "l-won", name: "Won", color: "green" }] } },
  { id: "c-email", title: "Email", type: "email", scope: "item", settings: {} },
  { id: "c-due", title: "Due date", type: "date", scope: "item", settings: {} },
  { id: "s-status", title: "Status", type: "status", scope: "subitem", settings: { labels: [] } },
];
const col = (id: string) => columns.find((c) => c.id === id)!;
const content = (over: Partial<FormContent> = {}): FormContent => ({
  title: "Leads", intro: "", questions: [{ columnId: "name", label: "Name", required: true }], design: DEFAULT_FORM_DESIGN, groupId: null,
  afterSubmit: DEFAULT_AFTER_SUBMIT, access: "public", ...over,
});
const form = (over: Partial<Form> = {}): Form => ({
  id: "f1", boardId: "b", token: "tok", title: "Leads", intro: "", questions: [], groupId: null, afterSubmit: DEFAULT_AFTER_SUBMIT, access: "public",
  enabled: false, design: DEFAULT_FORM_DESIGN, draft: content(), hasUnpublishedChanges: true, publishedAt: null, createdBy: "u", createdByName: "Ana",
  canEdit: true, submissions: 0, problems: [], createdAt: "2026-11-20T10:00:00.000Z", updatedAt: "2026-11-20T10:00:00.000Z", ...over,
});

test("the + menu and the tray offer the allowed board columns not on the form, then the new question types", () => {
  const d = addColumnQuestion(content(), col("c-email"));
  expect(askableColumns(d, columns).map((c) => c.id)).toEqual(["c-status", "c-due"]);
  const menu = plusMenu(d, columns);
  expect(menu.boardColumns.map((c) => c.title)).toEqual(["Status", "Due date"]);
  expect(menu.newQuestions.map((t) => t.name)).toEqual([
    "Short text", "Long text", "Email", "Phone", "Number", "Single choice", "Multiple choice", "Date", "Rating", "Checkbox", "Link", "File",
  ]);
  const all = addAllColumns(d, askableColumns(d, columns));
  expect(all.questions.map((q) => q.columnId)).toEqual(["name", "c-email", "c-status", "c-due"]);
  expect(askableColumns(all, columns)).toEqual([]);
});

test("questions go in after the name question, once each", () => {
  let d = addColumnQuestion(content(), col("c-email"));
  d = addColumnQuestion(d, col("c-status"), 1);
  expect(d.questions.map((q) => [q.columnId, q.label, q.required])).toEqual([["name", "Name", true], ["c-status", "Status", false], ["c-email", "Email", false]]);
  expect(addColumnQuestion(d, col("c-email"))).toBe(d);
  expect(insertQuestion(d, { columnId: "c-due", label: "Due", required: false }, 0).questions[1]!.columnId).toBe("c-due");
  expect(insertQuestion(d, { columnId: "c-due", label: "Due", required: false }, 99).questions.at(-1)!.columnId).toBe("c-due");
});

test("the name question stays first and required; the others move, change and go", () => {
  let d = addColumnQuestion(addColumnQuestion(content(), col("c-email")), col("c-status"));
  expect(moveQuestion(d, 1, -1)).toBe(d);
  expect(moveQuestion(d, 0, 1)).toBe(d);
  expect(moveQuestion(d, 2, 1)).toBe(d);
  expect(moveQuestion(d, 2, -1).questions.map((q) => q.columnId)).toEqual(["name", "c-status", "c-email"]);
  expect(moveQuestionTo(d, 2, 0).questions.map((q) => q.columnId)).toEqual(["name", "c-status", "c-email"]);
  expect(moveQuestionTo(d, 0, 2)).toBe(d);
  expect(moveQuestionTo(d, 1, 1)).toBe(d);
  d = updateQuestion(d, 0, { label: "Company", required: false, syncTitle: true });
  expect(d.questions[0]).toEqual({ columnId: "name", label: "Company", required: true });
  d = updateQuestion(d, 2, { help: "Where are they?", required: true, display: "buttons" });
  expect(d.questions[2]).toEqual({ columnId: "c-status", label: "Status", help: "Where are they?", required: true, display: "buttons" });
  expect(removeQuestion(d, 0)).toBe(d);
  expect(removeQuestion(d, 1).questions.map((q) => q.columnId)).toEqual(["name", "c-status"]);
});

test("choices hide and show; after-submit drops empty redirect parts; the delay is 0 to 30 seconds", () => {
  const d = addColumnQuestion(content(), col("c-status"));
  const hidden = setChoiceVisible(d, 1, "l-new", false);
  expect(hidden.questions[1]!.hiddenChoices).toEqual(["l-new"]);
  expect(previewQuestions(hidden, columns)[1]!.options.map((o) => o.id)).toEqual(["l-won"]);
  expect(setChoiceVisible(hidden, 1, "l-new", true).questions[1]).toEqual({ columnId: "c-status", label: "Status", required: false });
  const after = setAfterSubmit(content(), { redirectUrl: "https://example.com/book", redirectDelaySeconds: 3 });
  expect(after.afterSubmit).toEqual({ text: "Thanks! Your answers were sent.", redirectUrl: "https://example.com/book", redirectDelaySeconds: 3 });
  expect(setAfterSubmit(after, { redirectUrl: "" }).afterSubmit).toEqual({ text: "Thanks! Your answers were sent.", redirectDelaySeconds: 3 });
  expect([delaySeconds(Number.NaN), delaySeconds(-2), delaySeconds(4.6), delaySeconds(99)]).toEqual([0, 0, 5, 30]);
});

test("the picker opens the linked form or the latest; status, answers and the publish-disabled state", () => {
  const old = form({ id: "old", updatedAt: "2026-11-20T10:00:00.000Z" });
  const recent = form({ id: "recent", updatedAt: "2026-11-21T09:00:00.000Z" });
  expect(pickForm([old, recent], null)?.id).toBe("recent");
  expect(pickForm([old, recent], "old")?.id).toBe("old");
  expect(pickForm([old, recent], "gone")?.id).toBe("recent");
  expect(pickForm([], null)).toBeNull();
  const published = "2026-11-21T09:00:00.000Z";
  expect([form(), form({ publishedAt: published, enabled: true }), form({ publishedAt: published, enabled: false })].map((f) => formStatus(f)))
    .toEqual(["draft", "live", "paused"]);
  // One state for the badge: never published, live (up to date or not), or paused.
  const live = form({ publishedAt: published, enabled: true, hasUnpublishedChanges: false });
  expect(publishState(form(), false)).toEqual({ status: "draft", changes: true, label: "Draft" });
  expect(publishState(live, false)).toEqual({ status: "live", changes: false, label: "Live" });
  expect(publishState({ ...live, hasUnpublishedChanges: true }, false).label).toBe("Live · unpublished changes");
  // An edit still saving counts as a change.
  expect(publishState(live, true).label).toBe("Live · unpublished changes");
  expect(publishState({ ...live, enabled: false }, false).label).toBe("Paused");
  expect(publishState({ ...live, enabled: false }, true).label).toBe("Paused · unpublished changes");
  expect([publishButtonLabel(form()), publishButtonLabel(live)]).toEqual(["Publish", "Publish changes"]);
  expect(publishDisabled(form({ hasUnpublishedChanges: false }), false)).toBe(true);
  expect(publishDisabled(form({ hasUnpublishedChanges: false }), true)).toBe(false);
  expect(publishDisabled(form({ hasUnpublishedChanges: true }), false)).toBe(false);
  expect([answersLabel(1), answersLabel(3)]).toEqual(["1 answer", "3 answers"]);
});

test("publish problems name their question or setting; previews, synced titles and links", () => {
  const d = addColumnQuestion(content(), col("c-email"));
  expect(publishProblems({ "questions.1.label": "Each question needs a label.", groupId: "No group g on this board.", title: "Give the form a title." }, d)).toEqual([
    { path: "questions.1.label", message: "Question 2: Each question needs a label.", tab: "edit", columnId: "c-email" },
    { path: "groupId", message: "New items go to: No group g on this board.", tab: "settings", columnId: null },
    { path: "title", message: "Title: Give the form a title.", tab: "edit", columnId: null },
  ]);
  expect(questionError({ "questions.1.columnId": "Gone", "questions.10.label": "x" }, 1)).toBe("Gone");
  expect(questionError({}, 1)).toBeNull();
  const shown = previewForm({ ...updateQuestion(d, 1, { label: " " }), title: " " }, columns);
  expect(shown).toMatchObject({ title: "Untitled form", design: DEFAULT_FORM_DESIGN, access: "public" });
  expect(shown.questions.map((q) => q.label)).toEqual(["Name", "Untitled question"]);
  expect(syncedTitles(updateQuestion(d, 1, { label: " Work email ", syncTitle: true }), columns)).toEqual([{ columnId: "c-email", title: "Work email" }]);
  expect(syncedTitles(updateQuestion(d, 1, { label: "Email", syncTitle: true }), columns)).toEqual([]);
  expect(formUrl("https://tuesday.example.com/", "abc")).toBe("https://tuesday.example.com/f/abc");
  expect(columnShapes([{ id: "c", boardId: "b", scope: "item", type: "text", title: "Notes", settings: {}, position: 1 }]))
    .toEqual([{ id: "c", title: "Notes", type: "text", scope: "item", settings: {} }]);
});

test("choices still named Option 1, Option 2… are flagged before publishing, without blocking it", () => {
  const plan: FormColumnShape = {
    id: "c-plan", title: "Plan", type: "status", scope: "item",
    settings: { labels: [{ id: "o1", name: "Option 1", color: "blue" }, { id: "o2", name: "Option 2", color: "green" }, { id: "pro", name: "Pro", color: "red" }] },
  };
  const all = [...columns, plan];
  const d = addColumnQuestion(addColumnQuestion(content(), col("c-status")), plan);
  expect(publishWarnings(d, all)).toEqual([
    { columnId: "c-plan", message: "Question 3: Rename the placeholder choices (Option 1, Option 2)." },
  ]);
  expect(questionWarning(d, all, 2)).toBe("Rename the placeholder choices (Option 1, Option 2).");
  expect(questionWarning(d, all, 1)).toBeNull();
  // A hidden placeholder isn't on the form, so it doesn't count; renamed or hidden, the warning goes.
  const oneHidden = setChoiceVisible(d, 2, "o1", false);
  expect(questionWarning(oneHidden, all, 2)).toBe("Rename the placeholder choice (Option 2).");
  expect(publishWarnings(setChoiceVisible(oneHidden, 2, "o2", false), all)).toEqual([]);
  // Only the exact starter names: "Option A" or "Options 1" are someone's real choices.
  const real = { ...plan, settings: { labels: [{ id: "a", name: "Option A", color: "blue" }, { id: "b", name: "Options 1", color: "green" }] } };
  expect(publishWarnings(d, [...columns, real])).toEqual([]);
});

test("Publish opens the warnings first; pressed again it moves to Publish anyway instead of publishing", () => {
  expect(publishClick(0, false)).toBe("publish");
  expect(publishClick(0, true)).toBe("publish");
  expect(publishClick(2, false)).toBe("open");
  expect(publishClick(2, true)).toBe("confirm");
});

test("setHidden turns a Text question hidden with its parameter, and back", () => {
  const d = content({ questions: [...content().questions, { columnId: "c1", label: "Source", required: true }] });
  const on = setHidden(d, 1, "source");
  expect(on.questions[1]).toMatchObject({ hidden: true, required: false, hiddenValue: { fromParam: "source" } });
  expect(setHidden({ ...on, questions: [on.questions[0]!, { ...on.questions[1]!, hiddenValue: { fromParam: "source", fallback: "site" } }] }, 1, "ref").questions[1])
    .toMatchObject({ hiddenValue: { fromParam: "ref", fallback: "site" } });
  const off = setHidden(on, 1, null);
  expect(off.questions[1]).not.toHaveProperty("hidden");
  expect(off.questions[1]).not.toHaveProperty("hiddenValue");
});
