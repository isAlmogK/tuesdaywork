import { afterEach, expect, test, vi } from "vitest";
import { e2eEnabled } from "./test-mailbox";

afterEach(() => vi.unstubAllEnvs());

test("the test-only features never turn on in Vercel's production, even with the setting on", () => {
  vi.stubEnv("TUESDAY_E2E", "1");
  vi.stubEnv("VERCEL_ENV", undefined);
  expect(e2eEnabled()).toBe(true);
  vi.stubEnv("VERCEL_ENV", "production");
  expect(e2eEnabled()).toBe(false);
});
