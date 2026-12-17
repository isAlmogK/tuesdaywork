import { expect, test } from "vitest";
import { makeColumn, makeItem } from "@/test/fixtures";
import { firstStatusColumn, rollupProgress } from "./rollup";

const labels = [
  { id: "w", name: "Working on it", color: "orange" },
  { id: "d", name: "Done", color: "green" },
];
const status = makeColumn({ id: "st", scope: "subitem", type: "status", position: 2, settings: { labels } });
const laterStatus = makeColumn({ id: "st2", scope: "subitem", type: "status", position: 5, settings: { labels } });
const owner = makeColumn({ id: "own", scope: "subitem", type: "people", position: 1 });
const sub = (value?: string) => makeItem({ parentId: "p", values: value ? { st: value } : {} });

test("progress is the share of subitems marked Done in the first subitem status column", () => {
  expect(rollupProgress([sub("d"), sub("w"), sub(), sub("d")], [laterStatus, owner, status])).toBe(50);
  expect(firstStatusColumn([laterStatus, owner, status])?.id).toBe("st");
});

test("without a label named Done, green labels count as done", () => {
  const custom = makeColumn({ id: "st", scope: "subitem", type: "status", position: 1, settings: { labels: [{ id: "x", name: "Shipped", color: "green" }, { id: "y", name: "Open", color: "gray" }] } });
  expect(rollupProgress([sub("x"), sub("y"), sub("y")], [custom])).toBe(33);
});

test("no subitems or no subitem status column gives no progress", () => {
  expect(rollupProgress([], [status])).toBeNull();
  expect(rollupProgress([sub("d")], [owner])).toBeNull();
});

test("the column's doneLabelId decides what counts as done", () => {
  const chosen = makeColumn({ id: "st", scope: "subitem", type: "status", position: 1, settings: { labels, doneLabelId: "w" } });
  expect(rollupProgress([sub("w"), sub("d")], [chosen])).toBe(50);
  expect(rollupProgress([sub("w"), sub("w")], [chosen])).toBe(100);
});

test("with two done labels, a subitem on either counts as done", () => {
  const two = makeColumn({ id: "st", scope: "subitem", type: "status", position: 1, settings: { labels: [...labels, { id: "x", name: "Cancelled", color: "gray" }], doneLabelIds: ["d", "x"] } });
  expect(rollupProgress([sub("d"), sub("x"), sub("w"), sub()], [two])).toBe(50);
});
