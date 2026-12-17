import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { pkcePair, readState, returnUrl, safeReturn, signState, STATE_TTL_MS } from "./calendar-oauth";

const secret = "test-secret-0123456789";

test("pkcePair gives a 43–128 character verifier and its S256 challenge", () => {
  const { verifier, challenge } = pkcePair();
  expect(verifier.length).toBeGreaterThanOrEqual(43);
  expect(verifier.length).toBeLessThanOrEqual(128);
  expect(verifier).toMatch(/^[A-Za-z0-9\-._~]+$/);
  expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
  expect(pkcePair().verifier).not.toBe(verifier);
});

test("a signed state reads back", () => {
  const token = signState({ userId: "u1", write: true, returnTo: "/boards/x" }, secret);
  expect(readState(token, secret)).toEqual({ userId: "u1", write: true, returnTo: "/boards/x" });
  const readOnly = signState({ userId: "u2", write: false, returnTo: "/settings/calendar" }, secret);
  expect(readState(readOnly, secret)).toEqual({ userId: "u2", write: false, returnTo: "/settings/calendar" });
});

test("a tampered state, another secret or garbage reads as null", () => {
  const token = signState({ userId: "u1", write: false, returnTo: "/settings/calendar" }, secret);
  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ u: "u2", w: true, r: "/", t: Date.now() })).toString("base64url");
  expect(readState(`${forged}.${sig}`, secret)).toBeNull();
  expect(readState(`${body}.${sig}x`, secret)).toBeNull();
  expect(readState(token, "another-secret")).toBeNull();
  expect(readState("", secret)).toBeNull();
  expect(readState("abc", secret)).toBeNull();
  expect(readState(token, "")).toBeNull();
});

test("a state older than 10 minutes reads as null", () => {
  const t0 = Date.UTC(2026, 10, 29, 9, 0);
  const token = signState({ userId: "u1", write: false, returnTo: "/my-work" }, secret, t0);
  expect(readState(token, secret, t0 + STATE_TTL_MS - 1)?.userId).toBe("u1");
  expect(readState(token, secret, t0 + STATE_TTL_MS + 1)).toBeNull();
  expect(STATE_TTL_MS).toBe(10 * 60 * 1000);
});

test("returnTo must be a path on this site, else /settings/calendar", () => {
  expect(safeReturn("/boards/x?view=calendar")).toBe("/boards/x?view=calendar");
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "boards/x", "", null, undefined]) {
    expect(safeReturn(bad)).toBe("/settings/calendar");
  }
  const token = signState({ userId: "u1", write: false, returnTo: "//evil.com" }, secret);
  expect(readState(token, secret)?.returnTo).toBe("/settings/calendar");
});

test("returnTo with control characters, backslashes or another origin falls back", () => {
  const bad = ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "/x\u0000y", "/a\\b"];
  for (const raw of bad) {
    expect(safeReturn(raw)).toBe("/settings/calendar");
    const token = signState({ userId: "u1", write: false, returnTo: raw }, secret);
    expect(readState(token, secret)?.returnTo).toBe("/settings/calendar");
  }
  expect(safeReturn("/boards/x?view=calendar#y")).toBe("/boards/x?view=calendar#y");
});

test("returnUrl stays on the request's origin", () => {
  const base = "https://app.example.com/api/calendar/callback?code=c";
  expect(returnUrl("/boards/x?view=calendar#y", base).href).toBe("https://app.example.com/boards/x?view=calendar#y");
  for (const raw of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)"]) {
    const url = returnUrl(raw, base);
    expect(url.origin).toBe("https://app.example.com");
    expect(url.pathname).toBe("/settings/calendar");
  }
});
