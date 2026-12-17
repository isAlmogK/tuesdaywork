import { expect, test } from "vitest";
import { focusTransform, MAX_ZOOM, nextFeature, nextGroup, stepGroup, stepTowards } from "./box-features-logic";
import { SECTIONS } from "./content";

test("up and down arrows wrap, Home and End jump, other keys do nothing", () => {
  expect(nextFeature(0, "ArrowDown", 19)).toBe(1);
  expect(nextFeature(18, "ArrowDown", 19)).toBe(0);
  expect(nextFeature(0, "ArrowUp", 19)).toBe(18);
  expect(nextFeature(7, "Home", 19)).toBe(0);
  expect(nextFeature(7, "End", 19)).toBe(18);
  expect(nextFeature(7, "ArrowRight", 19)).toBeNull();
  expect(nextFeature(7, "a", 19)).toBeNull();
});

test("the previous and next arrows wrap around the five groups", () => {
  expect(stepGroup(0, 1, 5)).toBe(1);
  expect(stepGroup(4, 1, 5)).toBe(0);
  expect(stepGroup(0, -1, 5)).toBe(4);
  expect(stepGroup(3, -1, 5)).toBe(2);
});

test("the switcher steps through the box's seven groups and wraps", () => {
  const count = SECTIONS.box.groups.length;
  expect(count).toBe(7);
  const seen = [0];
  for (let i = 0; i < count; i++) seen.push(stepGroup(seen.at(-1)!, 1, count));
  expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
  expect(nextGroup(0, "End", count)).toEqual({ index: 6, step: 1 });
  expect(nextGroup(0, "ArrowLeft", count)).toEqual({ index: 6, step: -1 });
});

test("left and right arrows on the group tabs wrap and slide the way they point; Home and End jump", () => {
  expect(nextGroup(0, "ArrowRight", 5)).toEqual({ index: 1, step: 1 });
  expect(nextGroup(4, "ArrowRight", 5)).toEqual({ index: 0, step: 1 });
  expect(nextGroup(0, "ArrowLeft", 5)).toEqual({ index: 4, step: -1 });
  expect(nextGroup(3, "Home", 5)).toEqual({ index: 0, step: -1 });
  expect(nextGroup(1, "End", 5)).toEqual({ index: 4, step: 1 });
  // Home on the first group and End on the last stay put (the switcher ignores a switch to the shown group).
  expect(nextGroup(0, "Home", 5)?.index).toBe(0);
  expect(nextGroup(4, "End", 5)?.index).toBe(4);
  expect(nextGroup(2, "ArrowDown", 5)).toBeNull();
  expect(nextGroup(2, "Enter", 5)).toBeNull();
});

test("a clicked group tab slides in from its side", () => {
  expect(stepTowards(0, 3)).toBe(1);
  expect(stepTowards(3, 1)).toBe(-1);
});

test("no focus leaves the screenshot as it is", () => {
  expect(focusTransform(null, 0.8, 0.8)).toEqual({ scale: 1, x: 0, y: 0 });
});

test("a small focus zooms in up to the cap and is centred", () => {
  const t = focusTransform({ x: 0.45, y: 0.45, w: 0.1, h: 0.1 }, 0.8, 0.8);
  expect(t.scale).toBe(MAX_ZOOM);
  // The focus centre (0.5, 0.5) lands in the stage's centre.
  expect(t.x).toBeCloseTo((0.5 - MAX_ZOOM * 0.5) * 100);
  expect(t.y).toBeCloseTo(((0.4 - MAX_ZOOM * 0.5 * 0.8) / 0.8) * 100);
});

test("a focus near an edge never shows past the image", () => {
  const t = focusTransform({ x: 0.9, y: 0.9, w: 0.1, h: 0.1 }, 0.8, 0.8, 1.5);
  expect(t.scale).toBe(1.5);
  // Right and bottom edges of the scaled image meet the stage's edges.
  expect(t.x).toBeCloseTo((1 - 1.5) * 100);
  expect(t.y).toBeCloseTo(((0.8 - 1.5 * 0.8) / 0.8) * 100);
  const top = focusTransform({ x: 0, y: 0, w: 0.1, h: 0.1 }, 0.8, 0.8);
  expect(top.x).toBe(0);
  expect(top.y).toBe(0);
});

test("a focus as big as the stage does not zoom", () => {
  expect(focusTransform({ x: 0, y: 0, w: 1, h: 1 }, 0.8, 0.8).scale).toBe(1);
});
