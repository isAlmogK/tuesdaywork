import { expect, test } from "vitest";
import { formStartAge, hashIp, signFormStart, TURNSTILE_VERIFY_URL, turnstileVerifier } from "../src/forms/spam.ts";

const SECRET = "spam-test-secret";

test("the signed load time gives the time since the page loaded, only for its own form", () => {
  const loaded = new Date("2026-11-16T10:00:00Z");
  const value = signFormStart(SECRET, "token-a", loaded);
  expect(value).toMatch(/^\d+\.[A-Za-z0-9_-]{43}$/);
  expect(formStartAge(SECRET, "token-a", value, new Date("2026-11-16T10:00:04Z"))).toBe(4000);
  expect(formStartAge(SECRET, "token-b", value, new Date())).toBeNull();
  expect(formStartAge("other-secret", "token-a", value, new Date())).toBeNull();
  const [, sig] = value.split(".");
  expect(formStartAge(SECRET, "token-a", `${loaded.getTime() - 60_000}.${sig}`, new Date())).toBeNull();
  expect(formStartAge(SECRET, "token-a", "", new Date())).toBeNull();
  expect(formStartAge(SECRET, "token-a", "garbage", new Date())).toBeNull();
});

test("IPs are stored as a keyed hash", () => {
  expect(hashIp(SECRET, "203.0.113.7")).toBe(hashIp(SECRET, "203.0.113.7"));
  expect(hashIp(SECRET, "203.0.113.7")).not.toBe(hashIp(SECRET, "203.0.113.8"));
  expect(hashIp(SECRET, "203.0.113.7")).not.toContain("203");
  expect(hashIp(SECRET, null)).toBe(hashIp(SECRET, null));
});

test("Turnstile tokens are checked with Cloudflare", async () => {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const answer = (status: number, json: unknown): typeof fetch => async (url, init) => {
    calls.push({ url: String(url), body: init?.body as URLSearchParams });
    return new Response(JSON.stringify(json), { status });
  };
  expect(await turnstileVerifier("ts-secret", answer(200, { success: true })).verify("tok", "203.0.113.7")).toBe(true);
  expect(calls[0]!.url).toBe(TURNSTILE_VERIFY_URL);
  expect(Object.fromEntries(calls[0]!.body)).toEqual({ secret: "ts-secret", response: "tok", remoteip: "203.0.113.7" });
  expect(await turnstileVerifier("ts-secret", answer(200, { success: false })).verify("tok", null)).toBe(false);
  expect(Object.fromEntries(calls[1]!.body)).toEqual({ secret: "ts-secret", response: "tok" });
  calls.length = 0;
  expect(await turnstileVerifier("ts-secret", answer(200, { success: true })).verify("", null)).toBe(false);
  expect(calls).toEqual([]);
  await expect(turnstileVerifier("ts-secret", answer(500, {})).verify("tok", null)).rejects.toThrow("Turnstile answered 500");
});
