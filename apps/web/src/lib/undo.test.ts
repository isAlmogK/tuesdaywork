import { beforeEach, describe, expect, it, vi } from "vitest";

const plain = vi.fn((..._a: unknown[]) => "toast-1");
const success = vi.fn((..._a: unknown[]) => "toast-2");
const error = vi.fn();
const dismiss = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign((...a: unknown[]) => plain(...a), { success: (...a: unknown[]) => success(...a), error: (...a: unknown[]) => error(...a), dismiss: (...a: unknown[]) => dismiss(...a) }),
}));
vi.mock("@/server/ui-call", () => ({ uiCall: vi.fn() }));

import { runUndo, UNDO_TOAST_MS, undoLatest, undoToast } from "./undo";
import { undoStack } from "./undo-stack";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("undoToast", () => {
  beforeEach(() => { plain.mockClear(); success.mockClear(); error.mockClear(); dismiss.mockClear(); undoStack.clear(); });

  it("shows a plain toast for ten seconds with an Undo action", () => {
    const undo = vi.fn();
    undoToast("Deleted “Press kit”", undo);
    const [message, options] = plain.mock.calls[0]! as [string, { duration: number; action: { label: string; onClick(): void } }];
    expect(message).toBe("Deleted “Press kit”");
    expect(options.duration).toBe(UNDO_TOAST_MS);
    expect(UNDO_TOAST_MS).toBe(10_000);
    expect(options.action.label).toBe("Undo");
    options.action.onClick();
    expect(undo).toHaveBeenCalledOnce();
  });

  it("uses the success toast when asked", () => {
    undoToast("Done: Press kit", () => {}, "success");
    expect(success).toHaveBeenCalledOnce();
    expect(plain).not.toHaveBeenCalled();
  });

  it("puts the change on the undo stack, labelled with the message unless told otherwise", () => {
    undoToast("Deleted “Press kit”", () => {});
    expect(undoStack.size()).toBe(1);
    undoToast("Done: Press kit", () => {}, "success", "marked Press kit done");
    expect(undoStack.pop()?.label).toBe("marked Press kit done");
    expect(undoStack.pop()?.label).toBe("Deleted “Press kit”");
  });

  it("the toast's Undo button takes the change off the stack, so ⌘Z can't undo it again", () => {
    const undo = vi.fn();
    undoToast("Deleted “Press kit”", undo);
    const [, options] = plain.mock.calls[0]! as [string, { action: { onClick(): void } }];
    options.action.onClick();
    expect(undo).toHaveBeenCalledOnce();
    expect(undoStack.size()).toBe(0);
  });

  it("⌘Z's undo closes the toast, and its button then does nothing", async () => {
    const undo = vi.fn();
    undoToast("Deleted “Press kit”", undo);
    await undoStack.pop()!.undo();
    expect(dismiss).toHaveBeenCalledWith("toast-1");
    const [, options] = plain.mock.calls[0]! as [string, { action: { onClick(): void } }];
    options.action.onClick();
    expect(undo).toHaveBeenCalledOnce();
  });

  it("the toast's button shows a failed undo's message", async () => {
    undoToast("Deleted “Press kit”", async () => ({ ok: false, code: "conflict", message: "The target no longer exists or can't be restored" }));
    const [, options] = plain.mock.calls[0]! as [string, { action: { onClick(): void } }];
    options.action.onClick();
    await flush();
    expect(error).toHaveBeenCalledWith("The target no longer exists or can't be restored");
  });
});

describe("runUndo", () => {
  beforeEach(() => { plain.mockClear(); error.mockClear(); });

  it("says what it undid", async () => {
    await runUndo({ label: "changed Status on Press kit", undo: async () => ({ ok: true, data: { undone: true } }) });
    expect(plain).toHaveBeenCalledWith("Undid: changed Status on Press kit");
    expect(error).not.toHaveBeenCalled();
  });

  it("shows a failure's message and no Undid", async () => {
    await runUndo({ label: "changed Status on Press kit", undo: async () => ({ ok: false, code: "not_found", message: "We couldn't find that change to undo." }) });
    expect(error).toHaveBeenCalledWith("We couldn't find that change to undo.");
    expect(plain).not.toHaveBeenCalled();
  });

  it("stays quiet after a failure already reported", async () => {
    await runUndo({ label: "Hidden from your My Work", undo: async () => false });
    expect(error).not.toHaveBeenCalled();
    expect(plain).not.toHaveBeenCalled();
  });
});

describe("undoLatest", () => {
  const row = (id: string, action: string, undoneAt: string | null = null) => ({ id, action, undoneAt });

  it("undoes the newest change of that kind not yet undone", async () => {
    const call = vi.fn(async (name: string, _input: unknown) => (name === "activity.list"
      ? { ok: true, data: { entries: [row("u1", "activity.undo"), row("e2", "items.update", "2026-12-02"), row("e1", "items.update")] } }
      : { ok: true, data: { undone: true } }));
    const res = await undoLatest("item-1", "items.update", call as never);
    expect(res.ok).toBe(true);
    expect(call).toHaveBeenLastCalledWith("activity.undo", { activityId: "e1" });
  });

  it("skips a later change an automation made to the same item", async () => {
    const call = vi.fn(async (name: string, _input: unknown) => (name === "activity.list"
      ? { ok: true, data: { entries: [{ ...row("a1", "items.update"), via: "automation" }, { ...row("e1", "items.update"), via: "ui" }] } }
      : { ok: true, data: { undone: true } }));
    await undoLatest("item-1", "items.update", call as never);
    expect(call).toHaveBeenLastCalledWith("activity.undo", { activityId: "e1" });
  });

  it("looks far enough back to step through a run of edits and their undos", async () => {
    const call = vi.fn(async () => ({ ok: true, data: { entries: [] } }));
    await undoLatest("item-1", "items.update", call as never);
    expect(call).toHaveBeenCalledWith("activity.list", { targetId: "item-1", limit: 50 });
  });
});
