import { expect, test } from "vitest";
import { keyCommand, moveCursor } from "./keyboard";

const ev = (key: string, extra: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; target: EventTarget | null }> = {}) =>
  ({ key, metaKey: false, ctrlKey: false, altKey: false, target: null, ...extra });

test("j/k move, d done, s snooze, Enter open", () => {
  expect(keyCommand(ev("j"))).toBe("next");
  expect(keyCommand(ev("k"))).toBe("prev");
  expect(keyCommand(ev("d"))).toBe("done");
  expect(keyCommand(ev("s"))).toBe("snooze");
  expect(keyCommand(ev("p"))).toBeNull();
  expect(keyCommand(ev("Enter"))).toBe("open");
  expect(keyCommand(ev("d", { metaKey: true }))).toBeNull();
  expect(keyCommand(ev("n"))).toBe("new");
  expect(keyCommand(ev("N"))).toBe("new");
  expect(keyCommand(ev("x"))).toBeNull();
});

test("keys typed into a field are ignored", () => {
  const input = { tagName: "INPUT", isContentEditable: false } as unknown as EventTarget;
  expect(keyCommand(ev("j", { target: input }))).toBeNull();
});

test("the cursor moves and stops at the ends", () => {
  expect(moveCursor(["a", "b", "c"], null, 1)).toBe("a");
  expect(moveCursor(["a", "b", "c"], "a", 1)).toBe("b");
  expect(moveCursor(["a", "b", "c"], "c", 1)).toBe("c");
  expect(moveCursor(["a", "b", "c"], "a", -1)).toBe("a");
  expect(moveCursor([], null, 1)).toBeNull();
});

test("Enter on a button or link is left to that element; other keys still work there", () => {
  const button = { tagName: "BUTTON", isContentEditable: false } as unknown as EventTarget;
  const link = { tagName: "A", isContentEditable: false } as unknown as EventTarget;
  expect(keyCommand(ev("Enter", { target: button }))).toBeNull();
  expect(keyCommand(ev("Enter", { target: link }))).toBeNull();
  expect(keyCommand(ev("j", { target: button }))).toBe("next");
});

test("keys inside an open menu, dialog or listbox are left to it", () => {
  const menuItem = { tagName: "DIV", isContentEditable: false, closest: (s: string) => (s.includes('[role="menuitem"]') ? {} : null) } as unknown as EventTarget;
  const outside = { tagName: "DIV", isContentEditable: false, closest: () => null } as unknown as EventTarget;
  for (const key of ["Enter", "d", "p", "j", "k", "s"]) expect(keyCommand(ev(key, { target: menuItem }))).toBeNull();
  expect(keyCommand(ev("j", { target: outside }))).toBe("next");
});
