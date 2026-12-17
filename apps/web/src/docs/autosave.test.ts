import { expect, test } from "vitest";
import { SAVE_DELAY_MS, SAVE_LABEL, afterSave, saveOutcome, warnOnLeave } from "./autosave";

test("a save that returns while the draft moved on leaves it unsaved", () => {
  expect(afterSave({ title: "T", body: "a" }, { title: "T", body: "a" })).toBe("saved");
  expect(afterSave({ title: "T", body: "a" }, { title: "T", body: "ab" })).toBe("unsaved");
  expect(afterSave({ title: "T", body: "a" }, { title: "T2", body: "a" })).toBe("unsaved");
});

test("labels and the leave warning", () => {
  expect(SAVE_LABEL).toEqual({ saved: "Saved", saving: "Saving…", unsaved: "Unsaved changes", conflict: "Not saved" });
  expect(["saved", "saving", "unsaved", "conflict"].map((s) => warnOnLeave(s as never))).toEqual([false, true, true, true]);
});

const draft = { title: "T", body: "a" };

test("a failed save retries with growing delays, capped at 30 s, and toasts once per streak", () => {
  let failures = 0;
  const delays: (number | null)[] = [];
  const toasts: boolean[] = [];
  for (let i = 0; i < 7; i++) {
    const out = saveOutcome({ ok: false, code: "unknown" }, draft, draft, failures);
    expect(out.state).toBe("unsaved");
    delays.push(out.retryIn);
    toasts.push(out.toast);
    failures = out.failures;
  }
  expect(delays).toEqual([2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  expect(toasts).toEqual([true, false, false, false, false, false, false]);
});

test("a successful save resets the retries", () => {
  const ok = saveOutcome({ ok: true }, draft, draft, 3);
  expect(ok).toEqual({ state: "saved", failures: 0, retryIn: null, toast: false });
  expect(saveOutcome({ ok: false, code: "unknown" }, draft, draft, ok.failures).retryIn).toBe(2000);
  // The draft moved on while the save was in flight: the next save follows after the usual delay.
  expect(saveOutcome({ ok: true }, draft, { title: "T", body: "ab" }, 3)).toEqual({ state: "unsaved", failures: 0, retryIn: SAVE_DELAY_MS, toast: false });
});

test("a conflict never retries", () => {
  expect(saveOutcome({ ok: false, code: "conflict" }, draft, draft, 0)).toEqual({ state: "conflict", failures: 0, retryIn: null, toast: false });
  expect(saveOutcome({ ok: false, code: "conflict" }, draft, draft, 2).retryIn).toBeNull();
});
