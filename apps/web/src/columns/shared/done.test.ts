import { expect, test } from "vitest";
import { makeColumn, makeItem } from "@/test/fixtures";
import { doneLabelIds, firstStatusColumn, isItemDone, isTitledPriority } from "./done";

const labels = [
  { id: "w", name: "Working on it", color: "orange" },
  { id: "d", name: "Done", color: "green" },
  { id: "s", name: "Shipped", color: "green" },
];

test("doneLabelId wins when it names one of the labels", () => {
  expect([...doneLabelIds(makeColumn({ type: "status", settings: { labels, doneLabelId: "s" } }))]).toEqual(["s"]);
});

test("doneLabelIds wins over doneLabelId, keeps label order, and [] means none", () => {
  expect([...doneLabelIds(makeColumn({ type: "status", settings: { labels, doneLabelIds: ["s", "w"] } }))]).toEqual(["w", "s"]);
  expect([...doneLabelIds(makeColumn({ type: "status", settings: { labels, doneLabelId: "d", doneLabelIds: ["s"] } }))]).toEqual(["s"]);
  expect([...doneLabelIds(makeColumn({ type: "status", settings: { labels, doneLabelIds: [] } }))]).toEqual([]);
  const none = makeColumn({ id: "st", type: "status", settings: { labels, doneLabelIds: [] } });
  expect(isItemDone(makeItem({ values: { st: "d" } }), [none])).toBe(false);
});

test("without a usable doneLabelId: labels named Done, otherwise green labels", () => {
  expect([...doneLabelIds(makeColumn({ type: "status", settings: { labels } }))]).toEqual(["d"]);
  expect([...doneLabelIds(makeColumn({ type: "status", settings: { labels, doneLabelId: "gone" } }))]).toEqual(["d"]);
  expect([...doneLabelIds(makeColumn({ type: "status", settings: { labels: labels.filter((l) => l.id !== "d") } }))]).toEqual(["s"]);
});

test("an item is done when its first status column holds a done label", () => {
  const first = makeColumn({ id: "st", type: "status", position: 1, settings: { labels, doneLabelId: "s" } });
  const later = makeColumn({ id: "st2", type: "status", position: 2, settings: { labels } });
  expect(isItemDone(makeItem({ values: { st: "s" } }), [later, first])).toBe(true);
  expect(isItemDone(makeItem({ values: { st: "d", st2: "d" } }), [later, first])).toBe(false);
  expect(isItemDone(makeItem({ values: {} }), [])).toBe(false);
});

test("a Status column titled Priority (trimmed, any case) is not the status column", () => {
  const prio = makeColumn({ id: "pr", type: "status", title: " PRIORITY ", position: 1, settings: { labels } });
  const status = makeColumn({ id: "st", type: "status", title: "Status", position: 2, settings: { labels } });
  expect(isTitledPriority(prio)).toBe(true);
  expect(isTitledPriority(status)).toBe(false);
  expect(isTitledPriority(makeColumn({ type: "priority", title: "Priority" }))).toBe(false);
  expect(firstStatusColumn([status, prio])?.id).toBe("st");
  expect(firstStatusColumn([prio])).toBeUndefined();
  expect(isItemDone(makeItem({ values: { pr: "d", st: "w" } }), [prio, status])).toBe(false);
  expect(isItemDone(makeItem({ values: { pr: "w", st: "d" } }), [prio, status])).toBe(true);
});
