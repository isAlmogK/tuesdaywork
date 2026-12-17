import { afterEach, expect, test, vi } from "vitest";
import { formStartToken, loadPublicForm } from "@/lib/core";
import { contactHidden, loadContactForm } from "./contact-form";

vi.mock("@/lib/core", () => ({ loadPublicForm: vi.fn(), formStartToken: vi.fn(() => "signed-start"), turnstileSiteKey: "site-key" }));

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.mocked(loadPublicForm).mockReset(); });

const form = {
  token: "contact-token", title: "Contact", intro: "", access: "public", design: { accent: "blue", band: true },
  questions: [{ columnId: "name", label: "Name", help: null, required: true, type: "name", options: [], multiple: false, max: null, unit: null, display: "dropdown" }],
  hidden: [{ columnId: "c-source", param: "source", fallback: "site" }, { columnId: "c-other", param: "utm_source", fallback: null }],
} as const;

test("the contact form, its signed start and the Turnstile key", async () => {
  vi.stubEnv("TUESDAY_CONTACT_FORM", "contact-token");
  vi.mocked(loadPublicForm).mockResolvedValue({ status: "ok", form: form as never });
  expect(await loadContactForm()).toEqual({ form, started: "signed-start", turnstileSiteKey: "site-key", sourceColumnId: "c-source" });
  expect(loadPublicForm).toHaveBeenCalledWith("contact-token", null);
  expect(formStartToken).toHaveBeenCalledWith("contact-token");
});

test("no form set: null, and in production the logs say so", async () => {
  vi.stubEnv("TUESDAY_CONTACT_FORM", "");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await loadContactForm()).toBeNull();
  expect(error).not.toHaveBeenCalled();
  vi.stubEnv("VERCEL_ENV", "production");
  expect(await loadContactForm()).toBeNull();
  expect(error).toHaveBeenCalledWith(expect.stringContaining("contact form unavailable in production"));
  expect(loadPublicForm).not.toHaveBeenCalled();
});

test("a closed form: null, logged in production", async () => {
  vi.stubEnv("TUESDAY_CONTACT_FORM", "contact-token");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.mocked(loadPublicForm).mockResolvedValue({ status: "unavailable" });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await loadContactForm()).toBeNull();
  expect(error).toHaveBeenCalledWith(expect.stringContaining("the form is unavailable"));
});

test("only the Source question is filled from the URL, and only with a source the site links from", () => {
  expect(contactHidden("c-source", { source: "pricing", utm_source: "x" })).toEqual({ "c-source": "pricing" });
  expect(contactHidden("c-source", { source: ["faq", "footer"] })).toEqual({ "c-source": "faq" });
  expect(contactHidden("c-source", { source: "evil<script>" })).toEqual({});
  expect(contactHidden("c-source", {})).toEqual({});
  expect(contactHidden(null, { source: "footer" })).toEqual({});
});
