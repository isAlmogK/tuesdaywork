import { expect, test } from "vitest";
import { boardTotal, nextWorkspace } from "./case-study-logic";

test("arrows move through the workspaces and wrap, both ways, in either direction the list is read", () => {
  expect(nextWorkspace(0, "ArrowDown", 5)).toBe(1);
  expect(nextWorkspace(0, "ArrowRight", 5)).toBe(1);
  expect(nextWorkspace(4, "ArrowDown", 5)).toBe(0);
  expect(nextWorkspace(0, "ArrowUp", 5)).toBe(4);
  expect(nextWorkspace(2, "ArrowLeft", 5)).toBe(1);
});

test("Home and End jump to the first and last workspace; other keys choose nothing", () => {
  expect(nextWorkspace(3, "Home", 5)).toBe(0);
  expect(nextWorkspace(1, "End", 5)).toBe(4);
  expect(nextWorkspace(1, "Enter", 5)).toBeNull();
  expect(nextWorkspace(1, "a", 5)).toBeNull();
});

test("the board total adds up every workspace's boards", () => {
  expect(boardTotal([{ boards: 6 }, { boards: 4 }, { boards: 2 }])).toBe(12);
  expect(boardTotal([])).toBe(0);
});
