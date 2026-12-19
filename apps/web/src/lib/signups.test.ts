import type { PublicForm, PublicQuestion } from "@tuesday/core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadPublicForm, submitPublicForm } from "./core";
import { fileSignup } from "./signups";

vi.mock("./core", () => ({ loadPublicForm: vi.fn(), submitPublicForm: vi.fn() }));

const TOKEN = "signup-form-secret-token";
const q = (columnId: string, type: string): PublicQuestion => ({
  columnId, label: columnId, help: null, required: false, type, options: [], multiple: false, max: null, unit: null, display: "dropdown",
});
const form = (over: Partial<PublicForm> = {}): PublicForm => ({
  token: TOKEN, title: "New sign-ups", intro: "", access: "public", design: { accent: "blue", band: true },
  questions: [q("name", "name"), q("c-email", "email")],
  hidden: [{ columnId: "c-person", param: "person", fallback: null }, { columnId: "c-team", param: "team", fallback: null }],
  ...over,
});
const signup = { accountId: "t1", teamName: "Acme", user: { id: "u1", name: "Ana Levi", email: "ana@acme.test" } };
const logs = () => JSON.stringify(vi.mocked(console.error).mock.calls);

beforeEach(() => {
  vi.stubEnv("TUESDAY_SIGNUP_FORM", TOKEN);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(loadPublicForm).mockReset().mockResolvedValue({ status: "ok", form: form() });
  vi.mocked(submitPublicForm).mockReset().mockResolvedValue({ ok: true, afterSubmit: { kind: "message", message: "" } } as never);
});
afterEach(() => vi.restoreAllMocks());

test("files the team, the person, their email and the team's id, as the person (trusted)", async () => {
  await fileSignup(signup);
  const [token, answers, uploads, meta] = vi.mocked(submitPublicForm).mock.calls[0]!;
  expect(token).toBe(TOKEN);
  expect(answers).toEqual({ name: "Acme", "c-email": "ana@acme.test", "c-person": "Ana Levi", "c-team": "t1" });
  expect(uploads).toEqual([]);
  expect(meta).toMatchObject({ trusted: { userId: "u1" }, session: null });
});

test("leaves out what the form doesn't ask and an empty name, and cuts a long name to what a hidden question takes", async () => {
  vi.mocked(loadPublicForm).mockResolvedValue({ status: "ok", form: form({ questions: [q("name", "name")], hidden: [] }) });
  await fileSignup(signup);
  expect(vi.mocked(submitPublicForm).mock.calls[0]![1]).toEqual({ name: "Acme" });

  vi.mocked(loadPublicForm).mockResolvedValue({ status: "ok", form: form() });
  await fileSignup({ ...signup, user: { ...signup.user, name: " " } });
  expect(vi.mocked(submitPublicForm).mock.calls[1]![1]).not.toHaveProperty("c-person");
  await fileSignup({ ...signup, user: { ...signup.user, name: "a".repeat(300) } });
  expect(vi.mocked(submitPublicForm).mock.calls[2]![1]["c-person"]).toHaveLength(100);
});

test("does nothing, quietly, when the form isn't set", async () => {
  vi.stubEnv("TUESDAY_SIGNUP_FORM", " ");
  await fileSignup(signup);
  expect(loadPublicForm).not.toHaveBeenCalled();
  expect(console.error).not.toHaveBeenCalled();
});

test("a closed form, a refusal and a crash are logged without the team, the person or the token, and never thrown", async () => {
  vi.mocked(loadPublicForm).mockResolvedValueOnce({ status: "closed" } as never);
  await fileSignup(signup);
  vi.mocked(submitPublicForm).mockResolvedValueOnce({ ok: false, reason: "limited" });
  await fileSignup(signup);
  vi.mocked(submitPublicForm).mockRejectedValueOnce(new Error(`ana@acme.test ${TOKEN}`));
  await fileSignup(signup);
  expect(console.error).toHaveBeenCalledTimes(3);
  for (const secret of ["Acme", "Ana", "ana@acme.test", TOKEN]) expect(logs()).not.toContain(secret);
});
