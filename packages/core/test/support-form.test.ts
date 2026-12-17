import { expect, test } from "vitest";
import { MAX_HIDDEN_LENGTH, type PublicQuestion } from "../src/form-text.ts";
import type { PublicForm } from "../src/forms/public.ts";
import { type SupportRequest, supportAnswers, supportForm } from "../src/forms/support.ts";

const q = (columnId: string, type: string, over: Partial<PublicQuestion> = {}): PublicQuestion => ({
  columnId, label: columnId, help: null, required: false, type, options: [], multiple: false, max: null, unit: null, display: "dropdown", ...over,
});
const topics = [{ id: "t-bug", name: "Something's broken", color: "red" }, { id: "t-plan", name: "Plans and invoices", color: "blue" }];
const form = (questions: PublicQuestion[], hidden: PublicForm["hidden"] = []): PublicForm => ({
  token: "tok", title: "Support", intro: "", access: "public", design: { accent: "blue", band: true }, questions, hidden,
});
const full = () => form(
  [
    // Any order: found by kind, not position or title.
    q("c-files", "files", { multiple: true }),
    q("c-message", "long_text", { required: true }),
    q("c-email", "email"),
    q("name", "name", { required: true }),
    q("c-topic", "status", { options: topics }),
    q("c-notes", "long_text"),
  ],
  [{ columnId: "c-team", param: "team", fallback: null }, { columnId: "c-plan", param: "plan", fallback: null }, { columnId: "c-page", param: "page", fallback: null }],
);
const req = (over: Partial<SupportRequest> = {}): SupportRequest => ({
  topic: "t-bug", message: "The board won't load\nIt spins forever.", page: "/boards/abc", email: "ana@acme.test", team: "Acme", plan: "team", ...over,
});

test("supportForm finds the topics, the topic and files questions by kind; no message question is not set up", () => {
  expect(supportForm(full())).toEqual({
    topics: [{ id: "t-bug", label: "Something's broken" }, { id: "t-plan", label: "Plans and invoices" }], topicColumnId: "c-topic", filesColumnId: "c-files",
  });
  expect(supportForm(form([q("name", "name"), q("c-message", "long_text")]))).toEqual({ topics: [], topicColumnId: null, filesColumnId: null });
  expect(supportForm(form([q("name", "name"), q("c-email", "email"), q("c-topic", "status", { options: topics })]))).toBeNull();
});

test("a dropdown topic question works too, and its answer is a list", () => {
  const f = form([q("name", "name"), q("c-message", "long_text"), q("c-topic", "dropdown", { options: topics })]);
  expect(supportForm(f)?.topicColumnId).toBe("c-topic");
  expect(supportAnswers(f, req())["c-topic"]).toEqual(["t-bug"]);
});

test("supportAnswers fills each question by kind: name, email, topic, message and the hidden team, plan and page", () => {
  expect(supportAnswers(full(), req())).toEqual({
    name: "The board won't load", "c-email": "ana@acme.test", "c-topic": "t-bug", "c-message": "The board won't load\nIt spins forever.",
    "c-team": "Acme", "c-plan": "team", "c-page": "/boards/abc",
  });
});

test("a missing optional question is left out, and so are empty values", () => {
  const f = form([q("name", "name"), q("c-message", "long_text")], [{ columnId: "c-page", param: "page", fallback: null }]);
  expect(supportAnswers(f, req())).toEqual({ name: "The board won't load", "c-message": "The board won't load\nIt spins forever.", "c-page": "/boards/abc" });
  expect(supportAnswers(full(), req({ topic: null, team: null, plan: null, page: null }))).toEqual({
    name: "The board won't load", "c-email": "ana@acme.test", "c-message": "The board won't load\nIt spins forever.",
  });
});

test("an unknown topic id is dropped", () => {
  expect(supportAnswers(full(), req({ topic: "t-made-up" }))).not.toHaveProperty("c-topic");
});

test("the page loses its query string and hash and is cut at the hidden question's limit", () => {
  expect(supportAnswers(full(), req({ page: "/boards/abc?view=table&token=secret#item-1" }))["c-page"]).toBe("/boards/abc");
  expect(supportAnswers(full(), req({ page: "/boards#x" }))["c-page"]).toBe("/boards");
  const long = `/${"a".repeat(300)}`;
  expect(supportAnswers(full(), req({ page: long }))["c-page"]).toBe(long.slice(0, MAX_HIDDEN_LENGTH));
});

test("the name is the first non-empty line of the message, cut at 80 characters", () => {
  expect(supportAnswers(full(), req({ message: "\n\n   \n  Can't invite people  \nsecond" })).name).toBe("Can't invite people");
  expect(supportAnswers(full(), req({ message: "x".repeat(200) })).name).toBe("x".repeat(80));
  expect(supportAnswers(full(), req({ message: "one\r\ntwo" })).name).toBe("one");
});
