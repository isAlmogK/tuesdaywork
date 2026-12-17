import { expect, test } from "vitest";
import { ratingFromKey, ratingMax } from "./value";

test("digit keys 1 to max set the rating and 0 clears it", () => {
  expect(ratingFromKey("4")).toBe(4);
  expect(ratingFromKey("0")).toBeNull();
  expect(ratingFromKey("7")).toBeUndefined();
  expect(ratingFromKey("7", 10)).toBe(7);
  expect(ratingFromKey("a")).toBeUndefined();
});

test("ratingMax is the column's max from 5 to 10, else 5", () => {
  expect(ratingMax({})).toBe(5);
  expect(ratingMax({ max: 8 })).toBe(8);
  expect(ratingMax({ max: 12 })).toBe(5);
  expect(ratingMax({ max: "10" })).toBe(5);
});
