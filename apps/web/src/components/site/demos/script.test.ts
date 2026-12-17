import { expect, test } from "vitest";
import { finalState, lengthOf, stateAt, type Step } from "./script";

const steps: Step<number[]>[] = [
  { at: 100, apply: (s) => [...s, 1] },
  { at: 300, apply: (s) => [...s, 2] },
  { at: 300, apply: (s) => [...s, 3] },
];

test("stateAt applies every step due by then, in order", () => {
  expect(stateAt([], steps, 0)).toEqual([]);
  expect(stateAt([], steps, 100)).toEqual([1]);
  expect(stateAt([], steps, 299)).toEqual([1]);
  expect(stateAt([], steps, 300)).toEqual([1, 2, 3]);
});

test("finalState is every step applied, and lengthOf is the last step's time", () => {
  expect(finalState([], steps)).toEqual([1, 2, 3]);
  expect(lengthOf(steps)).toBe(300);
  expect(lengthOf([])).toBe(0);
});
