import { randomUUID } from "node:crypto";
import { FORM_CHECK_FAILED, FORM_LIMITED } from "@tuesday/core/form-text";
import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { fieldName } from "@/forms/render";
import { submitPublicForm } from "@/lib/core";
import { POST } from "./route";

const sign = vi.hoisted(() => ({ fn: null as null | ((c: unknown) => string) }));

vi.mock("@/lib/core", async () => {
  const { signUpload, verifyUpload } = await import("@tuesday/core");
  sign.fn = (c) => signUpload("test-secret", c as Parameters<typeof signUpload>[1]);
  return {
    getCaller: async () => null,
    loadPublicForm: async () => ({ status: "ok", form: { questions: [{ columnId: "c-files", type: "files", required: false }] } }),
    submitPublicForm: vi.fn(async () => ({ ok: true, afterSubmit: {} })),
    verifyUploadToken: (t: string) => verifyUpload("test-secret", t),
  };
});

const token = (over: Record<string, unknown> = {}) => sign.fn!({
  id: randomUUID(), purpose: "form", name: "a.txt", mime: "text/plain", size: 5, formToken: "form-1", columnId: "c-files", exp: Date.now() + 60_000, ...over,
});

function post(formToken: string, ...uploads: string[]) {
  const data = new FormData();
  for (const upload of uploads) data.append(fieldName("c-files"), upload);
  return POST(new NextRequest(`http://localhost/api/forms/${formToken}`, { method: "POST", body: data }), { params: Promise.resolve({ token: formToken }) });
}

beforeEach(() => vi.mocked(submitPublicForm).mockClear());

test("a token for this form and question is passed on as a stored upload", async () => {
  const res = await post("form-1", token());
  expect(res.status).toBe(200);
  const uploads = vi.mocked(submitPublicForm).mock.calls[0][2];
  expect(uploads).toEqual([expect.objectContaining({ columnId: "c-files", size: 5, key: expect.stringMatching(/^incoming\//) })]);
});

test("a token for another form or question is refused", async () => {
  for (const bad of [token({ formToken: "form-2" }), token({ columnId: "c-other" }), token({ purpose: "file" }), "junk"]) {
    const res = await post("form-1", bad);
    expect(((await res.json()) as { code: string }).code).toBe("invalid");
  }
  expect(submitPublicForm).not.toHaveBeenCalled();
});

test("the same upload token twice in one submission is passed on once", async () => {
  const same = token();
  const other = token({ name: "b.txt" });
  const res = await post("form-1", same, other, same);
  expect(res.status).toBe(200);
  const uploads = vi.mocked(submitPublicForm).mock.calls[0][2];
  expect(uploads.map((u) => u.name)).toEqual(["a.txt", "b.txt"]);
});

test("a failed check that you're a person is an error the page shows, not a success", async () => {
  vi.mocked(submitPublicForm).mockResolvedValueOnce({ ok: false, reason: "check" });
  const res = await post("form-1");
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ ok: false, message: FORM_CHECK_FAILED });
});

test("a submission over a limit is an error the page shows, not a success", async () => {
  vi.mocked(submitPublicForm).mockResolvedValueOnce({ ok: false, reason: "limited" });
  const res = await post("form-1");
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ ok: false, code: "rate_limited", message: FORM_LIMITED });
});

test("nothing a browser sends makes a public submission trusted: fields, headers or the parsed answers", async () => {
  const data = new FormData();
  for (const name of ["trusted", "trusted[userId]", "trusted.userId", "_trusted", "meta.trusted", fieldName("trusted")]) data.append(name, "user-1");
  const headers = { "x-tuesday-trusted": "user-1", "x-trusted-user": "user-1", "x-user-id": "user-1" };
  const res = await POST(
    new NextRequest("http://localhost/api/forms/form-1", { method: "POST", body: data, headers }), { params: Promise.resolve({ token: "form-1" }) },
  );
  expect(res.status).toBe(200);
  const [, answers, , meta] = vi.mocked(submitPublicForm).mock.calls[0];
  expect(meta).not.toHaveProperty("trusted");
  expect(Object.keys(meta).sort()).toEqual(["honeypot", "ip", "session", "started", "turnstileToken"]);
  expect(answers).not.toHaveProperty("trusted");
});
