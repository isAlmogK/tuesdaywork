import { expect, test } from "vitest";
import { collapsedKey, isCollapsed, loadCollapsed, saveCollapsed, toggleCollapsed } from "./collapsed";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};
const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); } };

test("collapsed sections are remembered per user", () => {
  const s = memory();
  saveCollapsed(s, "u1", new Set(["date:later", "date:no_date"]));
  expect(s.data.has("tuesday:my-work:collapsed:u1")).toBe(true);
  expect(collapsedKey("u1")).toBe("tuesday:my-work:collapsed:u1");
  expect([...loadCollapsed(s, "u1")]).toEqual(["date:later", "date:no_date"]);
  expect(loadCollapsed(s, "u2").size).toBe(0);
});

test("unreadable or bad storage means nothing is collapsed, and failed writes are ignored", () => {
  const s = memory();
  s.setItem(collapsedKey("u1"), "{not json");
  expect(loadCollapsed(s, "u1").size).toBe(0);
  s.setItem(collapsedKey("u1"), JSON.stringify({ a: 1 }));
  expect(loadCollapsed(s, "u1").size).toBe(0);
  expect(loadCollapsed(broken, "u1").size).toBe(0);
  expect(loadCollapsed(null, "u1").size).toBe(0);
  expect(() => saveCollapsed(broken, "u1", new Set(["x"]))).not.toThrow();
});

test("On hold starts collapsed; toggling a section flips it from its default", () => {
  const none = new Set<string>();
  expect(isCollapsed(none, "hold")).toBe(true);
  expect(isCollapsed(none, "date:today")).toBe(false);
  const opened = toggleCollapsed(none, "hold");
  expect(isCollapsed(opened, "hold")).toBe(false);
  expect(isCollapsed(toggleCollapsed(opened, "hold"), "hold")).toBe(true);
  expect(isCollapsed(toggleCollapsed(none, "date:later"), "date:later")).toBe(true);
  expect(none.size).toBe(0);
});

test("the Boards tab's hidden list starts collapsed; a saved key opens it", () => {
  expect(isCollapsed(new Set(), "boards:hidden")).toBe(true);
  expect(isCollapsed(new Set(["boards:hidden"]), "boards:hidden")).toBe(false);
});
