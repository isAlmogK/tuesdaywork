import { expect, test } from "vitest";
import { analyticsEnabled } from "./analytics-config";

test("analytics loads only when TUESDAY_ANALYTICS=vercel", () => {
  expect(analyticsEnabled({})).toBe(false);
  expect(analyticsEnabled({ TUESDAY_ANALYTICS: "VERCEL" })).toBe(false);
  expect(analyticsEnabled({ TUESDAY_ANALYTICS: "vercel" })).toBe(true);
});
