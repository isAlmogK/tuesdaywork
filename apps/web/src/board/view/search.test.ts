import { expect, test } from "vitest";
import { makeItem } from "@/test/fixtures";
import { matchesSearch } from "./search";

const parent = makeItem({ id: "p", name: "Launch plan" });
const subs = [makeItem({ id: "s", parentId: "p", name: "Book the venue" })];

test("matches item names in any case; a blank query matches everything", () => {
  expect(matchesSearch(parent, [], "PLAN")).toBe(true);
  expect(matchesSearch(parent, [], "budget")).toBe(false);
  expect(matchesSearch(parent, [], "   ")).toBe(true);
});

test("a matching subitem keeps its parent", () => {
  expect(matchesSearch(parent, subs, "venue")).toBe(true);
  expect(matchesSearch(parent, subs, "catering")).toBe(false);
});
