import { expect, test } from "vitest";
import { SHORTCUTS_POPOVER, togglesShortcuts } from "./shortcut-key";

const key = (target: unknown, over: Partial<{ key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}) =>
  togglesShortcuts({ key: "?", metaKey: false, ctrlKey: false, altKey: false, target: target as EventTarget, ...over });
/** A stand-in element: `inside` lists the selectors its ancestors match. */
const el = (tagName: string, inside: string[] = [], isContentEditable = false) => ({
  tagName, isContentEditable, closest: (s: string) => (s.split(",").some((part) => inside.includes(part)) ? {} : null),
});

test("? toggles the shortcuts list from the page, and from inside the list itself", () => {
  expect(key(el("BODY"))).toBe(true);
  expect(key(el("BUTTON"))).toBe(true);
  expect(key(null)).toBe(true);
  expect(key(el("BUTTON", [`[${SHORTCUTS_POPOVER}]`, '[role="dialog"]']))).toBe(true);
});

test("only a bare ?, and not while typing or inside a dialog, menu or Select list", () => {
  expect(key(el("BODY"), { key: "/" })).toBe(false);
  expect(key(el("BODY"), { metaKey: true })).toBe(false);
  expect(key(el("INPUT"))).toBe(false);
  expect(key(el("TEXTAREA"))).toBe(false);
  expect(key(el("DIV", [], true))).toBe(false);
  expect(key(el("BUTTON", ['[role="dialog"]']))).toBe(false);
  expect(key(el("DIV", ['[role="menuitem"]', '[role="menu"]']))).toBe(false);
  expect(key(el("DIV", ['[role="option"]', '[role="listbox"]']))).toBe(false);
  expect(key(el("BUTTON", ['[role="alertdialog"]']))).toBe(false);
});
