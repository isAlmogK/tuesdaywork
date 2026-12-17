import { randomUUID } from "node:crypto";
import { signUpload, type PublicForm, type PublicQuestion } from "@tuesday/core";
import { beforeEach, expect, test, vi } from "vitest";
import { call, loadPublicForm, submitPublicForm } from "@/lib/core";
import { currentSession } from "@/lib/session";
import { fileInvoiceRequest, loadSupportInfo } from "@/lib/support";
import { callerForTeam, listTeams } from "@/lib/teams";
import { sendSupport } from "./support";

const state = vi.hoisted(() => ({ plans: "cloud" as "cloud" | "off" }));

vi.mock("@/lib/core", async () => {
  const { verifyUpload } = await import("@tuesday/core");
  return {
    get plans() { return state.plans; },
    call: vi.fn(),
    loadPublicForm: vi.fn(),
    submitPublicForm: vi.fn(),
    verifySupportUploadToken: (t: string) => verifyUpload("test-secret", t, Date.now(), ["support"]),
  };
});
vi.mock("@/lib/session", () => ({ currentSession: vi.fn() }));
vi.mock("@/lib/teams", () => ({ callerForTeam: vi.fn(), listTeams: vi.fn() }));

const TOKEN = "support-form-secret-token";
const q = (columnId: string, type: string, over: Partial<PublicQuestion> = {}): PublicQuestion => ({
  columnId, label: columnId, help: null, required: false, type, options: [], multiple: false, max: null, unit: null, display: "dropdown", ...over,
});
const topics = [{ id: "t-bug", name: "Something's broken", color: "red" }, { id: "t-plans", name: "Plans and invoices", color: "blue" }];
const form = (questions?: PublicQuestion[]): PublicForm => ({
  token: TOKEN, title: "Support", intro: "", access: "public", design: { accent: "blue", band: true },
  questions: questions ?? [q("name", "name", { required: true }), q("c-email", "email"), q("c-topic", "status", { options: topics }), q("c-msg", "long_text", { required: true }), q("c-files", "files", { multiple: true })],
  hidden: [{ columnId: "c-team", param: "team", fallback: null }, { columnId: "c-plan", param: "plan", fallback: null }, { columnId: "c-page", param: "page", fallback: null }],
});

const session = { user: { id: "u1", email: "ana@acme.test", name: "Ana Levi" }, session: { activeOrganizationId: "t1" } };
const inT1 = { accountId: "t1", actor: { userId: "u1", role: "admin" as const, via: "ui" as const } };
const trialPlan = { state: "full", status: "trial", plan: null } as const;
const lockedPlan = { state: "locked", status: "trial", plan: null } as const;

const shot = (over: Record<string, unknown> = {}) => signUpload("test-secret", {
  id: randomUUID(), purpose: "support", name: "shot.png", mime: "image/png", size: 10, accountId: "t1", userId: "u1", exp: Date.now() + 60_000, ...over,
} as never);
const submitted = () => vi.mocked(submitPublicForm).mock.calls[0]!;

beforeEach(() => {
  state.plans = "cloud";
  vi.stubEnv("TUESDAY_SUPPORT_FORM", TOKEN);
  vi.stubEnv("TUESDAY_CONTACT_EMAIL", "hello@tuesday.test");
  vi.mocked(currentSession).mockReset().mockResolvedValue(session as never);
  vi.mocked(callerForTeam).mockReset().mockImplementation(async (id) => (id === "t1" ? inT1 : null));
  vi.mocked(listTeams).mockReset().mockResolvedValue([{ id: "t1", name: "Acme" }]);
  vi.mocked(call).mockReset().mockResolvedValue(trialPlan as never);
  vi.mocked(loadPublicForm).mockReset().mockResolvedValue({ status: "ok", form: form() });
  vi.mocked(submitPublicForm).mockReset().mockResolvedValue({ ok: true, afterSubmit: { kind: "message", message: "" } } as never);
});

const send = (over: Record<string, unknown> = {}) =>
  sendSupport({ teamId: "t1", topic: "t-bug", message: "The board won't load\nIt spins.", page: "/boards/b1?item=x#y", uploads: [], ...over });

test("no session: unauthorized, and nothing is sent", async () => {
  vi.mocked(currentSession).mockResolvedValue(null);
  expect(await send()).toMatchObject({ ok: false, code: "unauthorized" });
  expect(submitPublicForm).not.toHaveBeenCalled();
});

test("team, plan and email come from the session and the server, even when the browser sends others", async () => {
  const res = await send({ email: "evil@x.test", team: "Other", plan: "business", name: "Someone else" });
  expect(res).toEqual({ ok: true, data: { email: "ana@acme.test" } });
  const [token, answers, uploads, meta] = submitted();
  expect(token).toBe(TOKEN);
  expect(answers).toMatchObject({
    name: "The board won't load", "c-email": "ana@acme.test", "c-topic": "t-bug", "c-team": "Acme (t1)", "c-plan": "Free trial", "c-page": "/boards/b1",
  });
  expect(String(answers["c-msg"])).toContain("From: Ana Levi");
  expect(uploads).toEqual([]);
  expect(meta).toMatchObject({ trusted: { userId: "u1" }, honeypot: "", started: "", turnstileToken: null, session: { accountId: "t1" } });
  expect(call).toHaveBeenCalledWith(inT1, "plan.get", {});
});

test("a locked team can send, and its plan says so", async () => {
  vi.mocked(call).mockResolvedValue(lockedPlan as never);
  expect((await send()).ok).toBe(true);
  expect(submitted()[1]).toMatchObject({ "c-plan": "Free trial, locked" });
});

test("a person with no team can send; a team they aren't a member of is ignored, never sent", async () => {
  expect((await send({ teamId: null })).ok).toBe(true);
  expect(submitted()[1]).not.toHaveProperty("c-team");
  expect(submitted()[1]).not.toHaveProperty("c-plan");
  expect(submitted()[3]).toMatchObject({ session: null, trusted: { userId: "u1" } });
  vi.mocked(submitPublicForm).mockClear();
  expect((await send({ teamId: "t-other" })).ok).toBe(true);
  expect(callerForTeam).toHaveBeenCalledWith("t-other");
  expect(submitted()[1]).not.toHaveProperty("c-team");
  expect(JSON.stringify(submitted())).not.toContain("t-other");
});

test("with plans off no plan is sent", async () => {
  state.plans = "off";
  expect((await send()).ok).toBe(true);
  expect(submitted()[1]).not.toHaveProperty("c-plan");
  expect(call).not.toHaveBeenCalled();
});

test("screenshots: the person's own support uploads only, at most three", async () => {
  const a = shot();
  expect((await send({ uploads: [a] })).ok).toBe(true);
  expect(submitted()[2]).toEqual([expect.objectContaining({ columnId: "c-files", name: "shot.png", mime: "image/png", size: 10 })]);
  vi.mocked(submitPublicForm).mockClear();

  expect(await send({ uploads: [shot({ userId: "u2" })] })).toMatchObject({ ok: false, code: "invalid", message: "Upload the screenshot again." });
  expect(await send({ uploads: [shot({ purpose: "form", formToken: TOKEN, columnId: "c-files" })] })).toMatchObject({ ok: false, code: "invalid" });
  expect(await send({ uploads: [shot({ mime: "application/pdf", name: "a.pdf" })] })).toMatchObject({ ok: false, code: "invalid" });
  expect(await send({ uploads: [shot(), shot(), shot(), shot()] })).toMatchObject({ ok: false, code: "invalid", message: "Attach at most 3 screenshots." });
  expect(submitPublicForm).not.toHaveBeenCalled();
});

test("over the limit: the person is told so", async () => {
  vi.mocked(submitPublicForm).mockResolvedValue({ ok: false, reason: "limited" });
  expect(await send()).toEqual({ ok: false, code: "rate_limited", message: "You've sent a lot of requests. Try again in an hour." });
});

test("a message is needed, and a form that isn't set up answers unavailable without sending", async () => {
  expect(await send({ message: "   " })).toMatchObject({ ok: false, code: "invalid", message: "Write a message." });
  vi.mocked(loadPublicForm).mockResolvedValue({ status: "ok", form: form([q("name", "name"), q("c-email", "email")]) });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(await send()).toMatchObject({ ok: false, code: "unavailable" });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("no long text question"));
  vi.stubEnv("TUESDAY_SUPPORT_FORM", "");
  expect(await send()).toMatchObject({ ok: false, code: "unavailable" });
  expect(submitPublicForm).not.toHaveBeenCalled();
  warn.mockRestore();
});

test("a failure never carries the form's token", async () => {
  vi.mocked(submitPublicForm).mockResolvedValue({ ok: false, reason: "error" });
  const res = await send();
  expect(res).toMatchObject({ ok: false, code: "unknown" });
  expect(JSON.stringify(res)).not.toContain(TOKEN);
});

test("the client's support info: availability, topics, screenshots and the fallback, and never the token", async () => {
  const info = await loadSupportInfo();
  expect(info).toEqual({
    available: true,
    topics: [{ id: "t-bug", label: "Something's broken" }, { id: "t-plans", label: "Plans and invoices" }],
    screenshots: true,
    fallback: { kind: "email", email: "hello@tuesday.test" },
  });
  expect(Object.keys(info).sort()).toEqual(["available", "fallback", "screenshots", "topics"]);
  expect(JSON.stringify(info)).not.toContain(TOKEN);
  expect(JSON.stringify(info)).not.toContain("c-");

  vi.stubEnv("TUESDAY_SUPPORT_FORM", "");
  expect(await loadSupportInfo()).toEqual({ available: false, topics: [], screenshots: false, fallback: { kind: "email", email: "hello@tuesday.test" } });
  state.plans = "off";
  expect((await loadSupportInfo()).fallback).toEqual({ kind: "github", url: "https://github.com/isAlmogK/tuesdaywork/issues" });
  vi.mocked(loadPublicForm).mockResolvedValue({ status: "unavailable" });
  vi.stubEnv("TUESDAY_SUPPORT_FORM", TOKEN);
  expect((await loadSupportInfo()).available).toBe(false);
});

test("an invoice request is filed with the topic Plans and invoices; a failure is logged without personal details", async () => {
  await fileInvoiceRequest(
    { userId: "u1", email: "ana@acme.test", name: "Ana Levi" }, { caller: inT1, name: "Acme" },
    { plan: "growth", billing: "yearly", company: "Acme Ltd", address: "1 Road", country: "Estonia", note: "PO 42" },
  );
  const [, answers, , meta] = submitted();
  expect(answers).toMatchObject({ "c-topic": "t-plans", "c-team": "Acme (t1)", "c-page": "/plan", "c-email": "ana@acme.test" });
  expect(String(answers["c-msg"])).toContain("Growth");
  expect(String(answers["c-msg"])).toContain("PO 42");
  expect(meta).toMatchObject({ trusted: { userId: "u1" } });

  vi.mocked(submitPublicForm).mockResolvedValue({ ok: false, reason: "limited" });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(fileInvoiceRequest({ userId: "u1", email: "ana@acme.test", name: "Ana Levi" }, { caller: inT1, name: "Acme" }, { plan: "team", billing: "monthly" })).resolves.toBeUndefined();
  expect(error).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(error.mock.calls)).not.toMatch(/ana@acme|Ana Levi|Acme/);
  vi.mocked(submitPublicForm).mockRejectedValue(new Error("db down for ana@acme.test"));
  await expect(fileInvoiceRequest({ userId: "u1", email: "ana@acme.test", name: "Ana Levi" }, { caller: inT1, name: "Acme" }, {})).resolves.toBeUndefined();
  expect(JSON.stringify(error.mock.calls)).not.toMatch(/ana@acme|Ana Levi/);
  error.mockRestore();
});
