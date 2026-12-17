import { beforeEach, describe, expect, it } from "vitest";
import { isUndoKey, UNDO_LIMIT, undoOutcome, undoStack } from "./undo-stack";

const entry = (label: string) => ({ label, undo: () => {} });
const key = (over: Partial<Parameters<typeof isUndoKey>[0]> = {}) => ({ key: "z", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, target: null, ...over });

describe("undoStack", () => {
  beforeEach(() => undoStack.clear());

  it("pops the newest first", () => {
    undoStack.push(entry("a"));
    undoStack.push(entry("b"));
    expect(undoStack.pop()?.label).toBe("b");
    expect(undoStack.pop()?.label).toBe("a");
    expect(undoStack.pop()).toBeUndefined();
  });

  it("keeps the newest twenty", () => {
    for (let i = 0; i < UNDO_LIMIT + 5; i++) undoStack.push(entry(`e${i}`));
    expect(undoStack.size()).toBe(UNDO_LIMIT);
    expect(undoStack.pop()?.label).toBe(`e${UNDO_LIMIT + 4}`);
  });

  it("drops one entry, wherever it is", () => {
    const a = entry("a");
    undoStack.push(a);
    undoStack.push(entry("b"));
    undoStack.drop(a);
    expect(undoStack.size()).toBe(1);
    expect(undoStack.pop()?.label).toBe("b");
  });
});

describe("isUndoKey", () => {
  it("is ⌘Z or Ctrl+Z", () => {
    expect(isUndoKey(key())).toBe(true);
    expect(isUndoKey(key({ metaKey: false, ctrlKey: true }))).toBe(true);
    expect(isUndoKey(key({ key: "Z" }))).toBe(true);
  });
  it("is not redo, a bare z, or with Alt", () => {
    expect(isUndoKey(key({ shiftKey: true }))).toBe(false);
    expect(isUndoKey(key({ metaKey: false }))).toBe(false);
    expect(isUndoKey(key({ altKey: true }))).toBe(false);
  });
  it("does nothing inside a confirm dialog", () => {
    const inConfirm = { tagName: "BUTTON", closest: (s: string) => (s.includes("alertdialog") ? {} : null) };
    expect(isUndoKey(key({ target: inConfirm as unknown as EventTarget }))).toBe(false);
    const elsewhere = { tagName: "BUTTON", closest: () => null };
    expect(isUndoKey(key({ target: elsewhere as unknown as EventTarget }))).toBe(true);
  });
  it("leaves text fields to the browser's own undo", () => {
    for (const target of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "DIV", isContentEditable: true }])
      expect(isUndoKey(key({ target: target as unknown as EventTarget }))).toBe(false);
  });
  it("works on anything else that has focus", () => {
    expect(isUndoKey(key({ target: { tagName: "BUTTON" } as unknown as EventTarget }))).toBe(true);
  });
});

describe("undoOutcome", () => {
  it("is a failure with its message for a Result with ok: false", () => {
    expect(undoOutcome({ ok: false, code: "conflict", message: "The target no longer exists or can't be restored" }))
      .toEqual({ ok: false, message: "The target no longer exists or can't be restored" });
  });
  it("is a failure already reported for false", () => {
    expect(undoOutcome(false)).toEqual({ ok: false });
  });
  it("is done for anything else", () => {
    for (const value of [undefined, true, { ok: true, data: { undone: true } }, null]) expect(undoOutcome(value)).toEqual({ ok: true });
  });
});
