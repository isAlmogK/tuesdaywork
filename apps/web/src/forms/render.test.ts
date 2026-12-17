import type { PublicQuestion } from "@tuesday/core/form-text";
import { expect, test } from "vitest";
import { clientErrors, clientIp, fieldName, hiddenValues, inputFor, parseSubmission } from "./render";

const q = (over: Partial<PublicQuestion>): PublicQuestion => ({
  columnId: "c", label: "Q", help: null, required: false, type: "text", options: [], multiple: false, max: null, unit: null, display: "dropdown", ...over,
});
const questions = [
  q({ columnId: "name", type: "name", required: true }),
  q({ columnId: "c-email", type: "email", required: true }),
  q({ columnId: "c-seats", type: "numbers" }),
  q({ columnId: "c-score", type: "rating", max: 5 }),
  q({ columnId: "c-stage", type: "status", options: [{ id: "l-new", name: "New", color: "blue" }] }),
  q({ columnId: "c-topics", type: "dropdown", multiple: true }),
  q({ columnId: "c-plan", type: "dropdown", multiple: false }),
  q({ columnId: "c-tags", type: "tags", multiple: true }),
  q({ columnId: "c-site", type: "link" }),
  q({ columnId: "c-day", type: "date" }),
  q({ columnId: "c-ok", type: "checkbox" }),
  q({ columnId: "c-docs", type: "files", multiple: true }),
  q({ columnId: "c-notes", type: "long_text" }),
  q({ columnId: "c-phone", type: "phone" }),
];

test("each column type gets its input", () => {
  expect(questions.map((x) => inputFor(x))).toEqual([
    "text", "email", "number", "rating", "select", "choices", "select", "tags", "url", "date", "checkbox", "files", "textarea", "tel",
  ]);
  expect(inputFor({ type: "priority", multiple: false, display: "dropdown" })).toBe("select");
});

test("buttons questions: one choice is a row of radios, several a row of checkboxes, parsed like their dropdowns", () => {
  const stage = q({ columnId: "c-stage", type: "status", display: "buttons" });
  const plan = q({ columnId: "c-plan", type: "dropdown", multiple: false, display: "buttons" });
  const topics = q({ columnId: "c-topics", type: "dropdown", multiple: true, display: "buttons" });
  expect([stage, plan, topics].map((x) => inputFor(x))).toEqual(["buttons", "buttons", "toggles"]);
  const data = new FormData();
  data.set(fieldName("c-stage"), "l-new");
  data.set(fieldName("c-plan"), "o-pro");
  data.append(fieldName("c-topics"), "o-a");
  data.append(fieldName("c-topics"), "o-b");
  expect(parseSubmission([stage, plan, topics], data).answers).toEqual({ "c-stage": "l-new", "c-plan": ["o-pro"], "c-topics": ["o-a", "o-b"] });
  expect(clientErrors([{ ...stage, required: true }], { answers: {}, files: [] })).toEqual({ "c-stage": "Please answer this question." });
});

test("form data becomes answers in each column's own format", () => {
  const data = new FormData();
  data.set(fieldName("name"), "  Acme Corp ");
  data.set(fieldName("c-email"), "ana@acme.test");
  data.set(fieldName("c-seats"), "12");
  data.set(fieldName("c-score"), "4");
  data.set(fieldName("c-stage"), "l-new");
  data.append(fieldName("c-topics"), "o-a");
  data.append(fieldName("c-topics"), "o-b");
  data.set(fieldName("c-plan"), "o-pro");
  data.set(fieldName("c-tags"), "urgent, , vip, urgent");
  data.set(fieldName("c-site"), "https://acme.test");
  data.set(fieldName("c-day"), "2026-12-01");
  data.set(fieldName("c-ok"), "on");
  data.append(fieldName("c-docs"), new File(["hi"], "a.txt", { type: "text/plain" }));
  data.append(fieldName("c-docs"), new File([], "empty.txt"));
  data.set(fieldName("c-notes"), "");
  data.set("_website", "");
  data.set("_started", "123.sig");
  data.set("cf-turnstile-response", "tok");
  const parsed = parseSubmission(questions, data);
  expect(parsed.answers).toEqual({
    name: "Acme Corp", "c-email": "ana@acme.test", "c-seats": 12, "c-score": 4, "c-stage": "l-new", "c-topics": ["o-a", "o-b"], "c-plan": ["o-pro"],
    "c-tags": ["urgent", "vip"], "c-site": { url: "https://acme.test" }, "c-day": { date: "2026-12-01" }, "c-ok": true,
  });
  expect(parsed.files.map((f) => [f.columnId, f.file.name])).toEqual([["c-docs", "a.txt"]]);
  expect(parsed).toMatchObject({ honeypot: "", started: "123.sig", turnstileToken: "tok" });
  expect(parseSubmission(questions, new FormData()).turnstileToken).toBeNull();
});

test("the browser checks required answers, email and link shapes, numbers and file limits", () => {
  const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.bin");
  expect(clientErrors(questions, { answers: { "c-email": "nope", "c-seats": "lots", "c-site": { url: "acme" } }, files: [{ columnId: "c-docs", file: big }] })).toEqual({
    name: "Please answer this question.", "c-email": "Enter a valid email address.", "c-seats": "Enter a number.",
    "c-site": "Enter a full link, like https://example.com.", "c-docs": "Each file can be at most 10 MB.",
  });
  const six = Array.from({ length: 6 }, (_, i) => ({ columnId: "c-docs", file: new File(["x"], `${i}.txt`) }));
  expect(clientErrors(questions, { answers: { name: "Acme", "c-email": "ana@acme.test" }, files: six })).toEqual({ "c-docs": "Attach at most 5 files." });
  expect(clientErrors(questions, { answers: { name: "Acme", "c-email": "ana@acme.test" }, files: [] })).toEqual({});
  expect(clientErrors([q({ columnId: "c-ok", type: "checkbox", required: true })], { answers: {}, files: [] })).toEqual({ "c-ok": "Please answer this question." });
});

test("the browser checks phone numbers with the server's rule, extensions included", () => {
  const phone = [q({ columnId: "c-phone", type: "phone" })];
  for (const ok of ["+1 (555) 123-4567", "555-123-4567 ext 2", "+1 555 123 4567 x3"]) {
    expect(clientErrors(phone, { answers: { "c-phone": ok }, files: [] })).toEqual({});
  }
  expect(clientErrors(phone, { answers: { "c-phone": "call me" }, files: [] })).toEqual({ "c-phone": "Enter a valid phone number." });
});

test("numbers: thousands commas are read, and anything else typed reaches the check as typed", () => {
  const seats = [q({ columnId: "c-seats", type: "numbers" })];
  const read = (typed: string) => {
    const data = new FormData();
    data.set(fieldName("c-seats"), typed);
    return parseSubmission(seats, data).answers["c-seats"];
  };
  expect(read("1,200")).toBe(1200);
  expect(read("12,500.5")).toBe(12500.5);
  expect(read(" 20 ")).toBe(20);
  expect(read("about 20")).toBe("about 20");
  expect(read("1,20")).toBe("1,20");
  expect(clientErrors(seats, { answers: { "c-seats": "about 20" }, files: [] })).toEqual({ "c-seats": "Enter a number." });
});

test("the client IP is the first forwarded hop, else X-Real-IP", () => {
  expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
  expect(clientIp(new Headers({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
  expect(clientIp(new Headers())).toBeNull();
});

const filesQuestion = { columnId: "c-files", label: "Files", type: "files", required: false } as unknown as PublicQuestion;

test("parseSubmission keeps upload tokens of Files questions apart from picked files", () => {
  const data = new FormData();
  data.append(fieldName(filesQuestion.columnId), "token-1");
  data.append(fieldName(filesQuestion.columnId), new File(["x"], "a.txt"));
  const parsed = parseSubmission([filesQuestion], data);
  expect(parsed.uploads).toEqual([{ columnId: filesQuestion.columnId, upload: "token-1" }]);
  expect(parsed.files).toHaveLength(1);
});

test("hidden fields take their URL parameter, trimmed and capped, or the fallback", () => {
  const hidden = [{ columnId: "c1", param: "source", fallback: "site" }, { columnId: "c2", param: "ref", fallback: null }];
  expect(hiddenValues(hidden, { source: "  hero ", ref: undefined })).toEqual({ c1: "hero" });
  expect(hiddenValues(hidden, {})).toEqual({ c1: "site" });
  expect(hiddenValues(hidden, { source: ["a", "b"], ref: "x".repeat(150) })).toEqual({ c1: "a", c2: "x".repeat(100) });
});

test("a submission carries the hidden fields' values for the server to check", () => {
  const data = new FormData();
  data.set(fieldName("name"), "Ana");
  data.set(fieldName("c-source"), " hero ");
  data.set(fieldName("c-ref"), "");
  const hidden = [{ columnId: "c-source", param: "source", fallback: "site" }, { columnId: "c-ref", param: "ref", fallback: null }];
  expect(parseSubmission([q({ columnId: "name", type: "name" })], data, hidden).answers).toEqual({ name: "Ana", "c-source": "hero" });
});
