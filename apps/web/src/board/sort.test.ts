import { expect, test } from "vitest";
import { compareSortKeys } from "@/columns/shared/compare";
import { makeItem } from "@/test/fixtures";
import { makeComparator, makeMultiComparator } from "./sort";

const items = [
  makeItem({ id: "a", position: 1, values: { n: 3 } }),
  makeItem({ id: "b", position: 2, values: {} }),
  makeItem({ id: "c", position: 3, values: { n: 1 } }),
  makeItem({ id: "d", position: 4, values: { n: 3 } }),
];
const keyOf = (i: (typeof items)[number]) => (typeof i.values.n === "number" ? i.values.n : null);

test("ascending puts empty values last and breaks ties by position", () => {
  expect([...items].sort(makeComparator("asc", keyOf)).map((i) => i.id)).toEqual(["c", "a", "d", "b"]);
});

test("descending reverses values but still puts empty values last", () => {
  expect([...items].sort(makeComparator("desc", keyOf)).map((i) => i.id)).toEqual(["a", "d", "c", "b"]);
});

test("compareSortKeys compares numbers numerically and text naturally", () => {
  expect(compareSortKeys(2, 10)).toBeLessThan(0);
  expect(compareSortKeys("item 2", "item 10")).toBeLessThan(0);
  expect(compareSortKeys(null, "a")).toBeGreaterThan(0);
});

test("several sort keys apply in order", () => {
  const rows = [
    makeItem({ id: "a", position: 1, values: { s: "x", n: 2 } }),
    makeItem({ id: "b", position: 2, values: { s: "y", n: 1 } }),
    makeItem({ id: "c", position: 3, values: { s: "x", n: 1 } }),
  ];
  const cmp = makeMultiComparator([
    { dir: "asc", keyOf: (i) => i.values.s as string },
    { dir: "desc", keyOf: (i) => i.values.n as number },
  ]);
  expect([...rows].sort(cmp).map((i) => i.id)).toEqual(["a", "c", "b"]);
});
