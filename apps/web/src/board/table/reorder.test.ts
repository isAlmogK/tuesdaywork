import { expect, test } from "vitest";
import { dropSide, neighbourAnchor, reorderPosition } from "./reorder";

const cols = [{ id: "a", position: 1 }, { id: "b", position: 2 }, { id: "c", position: 3 }, { id: "d", position: 4 }];

test("a column dropped between two others takes the midpoint of their positions", () => {
  expect(reorderPosition(cols, "d", { id: "b", side: "before" })).toEqual({ position: 1.5 });
  expect(reorderPosition(cols, "a", { id: "c", side: "after" })).toEqual({ position: 3.5 });
});

test("at the ends it goes one before the first or one after the last", () => {
  expect(reorderPosition(cols, "c", { id: "a", side: "before" })).toEqual({ position: 0 });
  expect(reorderPosition(cols, "a", { id: "d", side: "after" })).toEqual({ position: 5 });
});

test("a drop that keeps the order changes nothing", () => {
  expect(reorderPosition(cols, "b", { id: "b", side: "after" })).toBeNull();
  expect(reorderPosition(cols, "b", { id: "c", side: "before" })).toBeNull();
  expect(reorderPosition(cols, "b", { id: "a", side: "after" })).toBeNull();
  expect(reorderPosition(cols, "x", { id: "a", side: "after" })).toBeNull();
});

test("when two neighbours share a position, every column is renumbered in the new order", () => {
  const tied = [{ id: "a", position: 1 }, { id: "b", position: 1 }, { id: "c", position: 2 }];
  expect(reorderPosition(tied, "c", { id: "b", side: "before" })).toEqual({
    renumber: [{ id: "a", position: 1 }, { id: "c", position: 2 }, { id: "b", position: 3 }],
  });
});

test("Move left and Move right pass the next visible column, and stop at the ends", () => {
  const visible = ["a", "c", "d"]; // b is hidden
  expect(neighbourAnchor(visible, "c", -1)).toEqual({ id: "a", side: "before" });
  expect(neighbourAnchor(visible, "c", 1)).toEqual({ id: "d", side: "after" });
  expect(neighbourAnchor(visible, "a", -1)).toBeNull();
  expect(neighbourAnchor(visible, "d", 1)).toBeNull();
  // Moving c left past a lands before a, so hidden b keeps its place after a.
  expect(reorderPosition(cols, "c", neighbourAnchor(visible, "c", -1)!)).toEqual({ position: 0 });
});

test("the drop side is the half of the header under the pointer", () => {
  expect(dropSide(110, { left: 100, width: 100 })).toBe("before");
  expect(dropSide(160, { left: 100, width: 100 })).toBe("after");
});
