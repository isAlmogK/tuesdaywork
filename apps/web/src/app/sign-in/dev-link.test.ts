import { expect, test } from "vitest";
import { devLinksAllowed, devSignInUrl, pickTokenFor } from "./dev-link-url";

const LOCAL = "http://localhost:3000";

test("dev links only in development without SMTP, at a local address", () => {
  expect(devLinksAllowed({ NODE_ENV: "development" }, LOCAL)).toBe(true);
  expect(devLinksAllowed({ NODE_ENV: "development", SMTP_URL: "" }, "http://127.0.0.1:3000")).toBe(true);
  expect(devLinksAllowed({ NODE_ENV: "production" }, LOCAL)).toBe(false);
  expect(devLinksAllowed({ NODE_ENV: "development" }, "https://work.example.com")).toBe(false);
  expect(devLinksAllowed({ NODE_ENV: "development", SMTP_URL: "smtp://localhost:2525" }, LOCAL)).toBe(false);
});

test("picks the newest token for the email, case-insensitively", () => {
  const rows = [
    { identifier: "magic-link:newest-other", value: '{"type":"magic-link","email":"other@example.test"}' },
    { identifier: "magic-link:mine", value: '{"type":"magic-link","email":"Demo@Example.test"}' },
    { identifier: "magic-link:older-mine", value: '{"type":"magic-link","email":"demo@example.test"}' },
  ];
  expect(pickTokenFor(rows, " demo@example.test ")).toBe("mine");
  expect(pickTokenFor(rows, "nobody@example.test")).toBeNull();
  expect(pickTokenFor([{ identifier: "magic-link:x", value: "not json" }], "demo@example.test")).toBeNull();
});

test("builds the verify URL with the return path and the error path", () => {
  const url = new URL(devSignInUrl("http://localhost:3100", "abc", "/boards/1"));
  expect(url.pathname).toBe("/api/auth/magic-link/verify");
  expect(url.searchParams.get("token")).toBe("abc");
  expect(url.searchParams.get("callbackURL")).toBe("/boards/1");
  expect(url.searchParams.get("newUserCallbackURL")).toBe("/boards/1");
  expect(url.searchParams.get("errorCallbackURL")).toBe("/sign-in?next=%2Fboards%2F1");
  const home = new URL(devSignInUrl("http://localhost:3100", "abc", null)).searchParams;
  expect(home.get("newUserCallbackURL")).toBe("/onboarding");
  expect(home.get("errorCallbackURL")).toBe("/sign-in");
});
