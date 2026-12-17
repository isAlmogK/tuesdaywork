import { expect, test } from "vitest";
import { cleanQuestion, MAX_HIDDEN_LENGTH, toFormContent, toHiddenFields, toPublicQuestions, type FormQuestion } from "../src/form-text.ts";
import { checkFormAnswers } from "../src/forms/submit.ts";

const text = { id: "c-source", title: "Source", type: "text", scope: "item" as const, settings: {} };
const email = { id: "c-email", title: "Email", type: "email", scope: "item" as const, settings: {} };
const questions: FormQuestion[] = [
  { columnId: "name", label: "Your name", required: true },
  { columnId: "c-email", label: "Email", required: true },
  { columnId: "c-source", label: "Source", required: false, hidden: true, hiddenValue: { fromParam: "source", fallback: "site" } },
];

test("a hidden question is never shown, and is listed as a hidden field", () => {
  const shown = toPublicQuestions(questions, [text, email]);
  expect(shown.map((q) => q.columnId)).toEqual(["name", "c-email"]);
  expect(toHiddenFields(questions, [text, email])).toEqual([{ columnId: "c-source", param: "source", fallback: "site" }]);
});

test("a hidden answer is trimmed and capped; an empty one takes the fallback", () => {
  const cols = [text, email] as never;
  const long = "x".repeat(MAX_HIDDEN_LENGTH + 50);
  const a = checkFormAnswers(questions, cols, { name: "Ada", "c-email": "ada@example.com", "c-source": `  ${long}  ` }, []);
  expect(a.fields).toEqual({});
  expect(a.values["c-source"]).toBe("x".repeat(MAX_HIDDEN_LENGTH));
  const b = checkFormAnswers(questions, cols, { name: "Ada", "c-email": "ada@example.com" }, []);
  expect(b.values["c-source"]).toBe("site");
});

test("a hidden question keeps hidden and hiddenValue through the stored shape", () => {
  const q = questions[2]!;
  expect(cleanQuestion(q)).toEqual(q);
  expect(toFormContent({ questions: [questions[0], { ...q, hiddenValue: { fromParam: "source" } }] }).questions[1])
    .toEqual({ columnId: "c-source", label: "Source", required: false, hidden: true, hiddenValue: { fromParam: "source" } });
});
