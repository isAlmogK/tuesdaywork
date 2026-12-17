import { describe, expect, it } from "vitest";
import { inboxKey, listOwnsKey } from "./keys";

const ids = ["a", "b", "c"];

describe("inboxKey", () => {
  it("j moves down from nothing to the first entry, then on, and stops at the end", () => {
    expect(inboxKey("j", ids, null)).toEqual({ kind: "move", cursor: "a" });
    expect(inboxKey("j", ids, "a")).toEqual({ kind: "move", cursor: "b" });
    expect(inboxKey("j", ids, "c")).toEqual({ kind: "move", cursor: "c" });
  });
  it("k moves up and stops at the start", () => {
    expect(inboxKey("k", ids, "b")).toEqual({ kind: "move", cursor: "a" });
    expect(inboxKey("k", ids, "a")).toEqual({ kind: "move", cursor: "a" });
    expect(inboxKey("k", ids, null)).toEqual({ kind: "move", cursor: "a" });
  });
  it("Enter opens, e marks read and # clears the entry under the cursor", () => {
    expect(inboxKey("Enter", ids, "b")).toEqual({ kind: "open", id: "b" });
    expect(inboxKey("e", ids, "b")).toEqual({ kind: "read", id: "b" });
    expect(inboxKey("#", ids, "b")).toEqual({ kind: "clear", id: "b", next: "c" });
    expect(inboxKey("#", ids, "c")).toEqual({ kind: "clear", id: "c", next: "b" });
  });
  it("does nothing without a cursor, on other keys, or on an empty list", () => {
    expect(inboxKey("Enter", ids, null)).toEqual({ kind: "none" });
    expect(inboxKey("x", ids, "a")).toEqual({ kind: "none" });
    expect(inboxKey("j", [], null)).toEqual({ kind: "none" });
  });
});

describe("listOwnsKey", () => {
  const list: { tagName: string; closest(): null; contains(n: unknown): boolean } = { tagName: "DIV", closest: () => null, contains: (n: unknown) => n === list || n === row || n === field || n === menu };
  const row = { tagName: "BUTTON", closest: () => null };
  const field = { tagName: "INPUT", closest: () => null };
  const menu = { tagName: "DIV", closest: (s: string) => (s.includes("menu") ? menu : null) };
  const key = (k: string, target: unknown, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey", boolean>> = {}) =>
    ({ key: k, metaKey: false, ctrlKey: false, altKey: false, ...mods, target: target as EventTarget, currentTarget: list as unknown as EventTarget });

  it("takes keys on the list and on an entry's buttons", () => {
    expect(listOwnsKey(key("j", list))).toBe(true);
    expect(listOwnsKey(key("j", row))).toBe(true);
    expect(listOwnsKey(key("Enter", list))).toBe(true);
  });
  it("leaves Enter to a focused button, keys to fields and menus, and modified keys alone", () => {
    expect(listOwnsKey(key("Enter", row))).toBe(false);
    expect(listOwnsKey(key("j", field))).toBe(false);
    expect(listOwnsKey(key("j", menu))).toBe(false);
    expect(listOwnsKey(key("j", list, { metaKey: true }))).toBe(false);
  });
  it("ignores keys from outside the list (a portal, such as the item panel)", () => {
    expect(listOwnsKey(key("j", { tagName: "DIV", closest: () => null }))).toBe(false);
  });
});
