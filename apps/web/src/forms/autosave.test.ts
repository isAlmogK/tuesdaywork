import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FORM_SAVE_LABEL, FormSaver, formSaveLabel, formSaveOutcome, SAVE_DELAY_MS, type SaveResult, warnOnLeave } from "./autosave";

test("labels, and leaving warns until everything is saved", () => {
  expect(FORM_SAVE_LABEL).toEqual({ saved: "Saved", saving: "Saving…", unsaved: "Saving…", retrying: "Couldn't save, retrying", failed: "Couldn't save" });
  expect(formSaveLabel("failed", "Only the form's creator can change it.")).toBe("Couldn't save: Only the form's creator can change it.");
  expect(formSaveLabel("retrying", null)).toBe("Couldn't save, retrying");
  expect((["saved", "saving", "unsaved", "retrying", "failed"] as const).map((s) => warnOnLeave(s))).toEqual([false, true, true, true, true]);
});

const ok = { ok: true } as const;
const fail = (code: string, message = "Nope.") => ({ ok: false, code, message }) as const;

test("a save that returns after more edits saves again; transient failures retry after 2, 4, 8, 16 then 30 seconds and toast once", () => {
  expect(formSaveOutcome(ok, 3, 3, 2)).toEqual({ state: "saved", failures: 0, retryIn: null, toast: false, error: null });
  expect(formSaveOutcome(ok, 3, 4, 0)).toEqual({ state: "unsaved", failures: 0, retryIn: SAVE_DELAY_MS, toast: false, error: null });
  let failures = 0;
  const delays: (number | null)[] = [];
  const toasts: boolean[] = [];
  for (let i = 0; i < 6; i++) {
    const out = formSaveOutcome(fail(i % 2 ? "network" : "unknown"), 1, 1, failures);
    expect(out.state).toBe("retrying");
    delays.push(out.retryIn);
    toasts.push(out.toast);
    failures = out.failures;
  }
  expect(delays).toEqual([2000, 4000, 8000, 16000, 30000, 30000]);
  expect(toasts).toEqual([true, false, false, false, false, false]);
});

test("a failure retrying can't fix stops and shows its message", () => {
  for (const code of ["invalid", "not_found", "forbidden", "conflict", "unauthorized"]) {
    expect(formSaveOutcome(fail(code, "No."), 1, 1, 0)).toEqual({ state: "failed", failures: 1, retryIn: null, toast: true, error: "No." });
  }
  expect(formSaveOutcome(fail("forbidden"), 1, 1, 1).toast).toBe(false); // once per streak
});

// The saver, driven with fake timers and sends that return when the test says.
interface Sent { formId: string; content: string; settle(result: SaveResult): void; reject(): void }

function setup() {
  const sent: Sent[] = [];
  const states: [string, string | null][] = [];
  const failures: [string, boolean][] = [];
  const saver = new FormSaver<string, SaveResult>({
    send: (formId, content) => new Promise<SaveResult>((resolve, reject) => {
      sent.push({ formId, content, settle: resolve, reject: () => reject(new TypeError("Failed to fetch")) });
    }),
    onState: (state, error) => states.push([state, error]),
    onSaved: () => {},
    onFailure: (message, retrying) => failures.push([message, retrying]),
  });
  const summary = () => sent.map((s) => `${s.formId}:${s.content}`);
  return { saver, sent, states, failures, summary };
}
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("an edit made while a save is in flight is sent when the view closes", async () => {
  const { saver, sent, summary } = setup();
  saver.attach();
  saver.open("A", "a0");
  saver.edit("a1");
  await tick(SAVE_DELAY_MS);
  expect(summary()).toEqual(["A:a1"]);
  saver.edit("a2"); // typed while a1 is in flight
  saver.detach(); // navigated away from the Form tab
  expect(summary()).toEqual(["A:a1"]); // one save at a time
  sent[0].settle(ok);
  await tick();
  expect(summary()).toEqual(["A:a1", "A:a2"]);
  sent[1].settle(fail("unknown"));
  await tick(60_000);
  expect(summary()).toEqual(["A:a1", "A:a2"]); // sent once; a closed view doesn't keep retrying
});

test("closing the view with nothing in flight sends the pending edit at once", async () => {
  const { saver, summary } = setup();
  saver.attach();
  saver.open("A", "a0");
  saver.edit("a1");
  saver.detach();
  await tick();
  expect(summary()).toEqual(["A:a1"]);
});

test("switching forms: the new form's first edit is sent, and the old form's last save waits for its save in flight", async () => {
  const { saver, sent, states, summary } = setup();
  saver.attach();
  saver.open("A", "a0");
  saver.edit("a1");
  await tick(SAVE_DELAY_MS);
  saver.edit("a2"); // unsaved, while a1 is in flight
  expect(saver.open("B", "b0")).toBe("b0");
  expect(states.at(-1)).toEqual(["saved", null]);
  expect(summary()).toEqual(["A:a1"]); // a2 isn't sent alongside a1, so it can't land first
  saver.edit("b1");
  await tick(SAVE_DELAY_MS);
  expect(summary()).toEqual(["A:a1", "B:b1"]); // B's save doesn't wait on A's
  expect(states.at(-1)).toEqual(["saving", null]);
  sent[0].settle(ok);
  await tick();
  expect(summary()).toEqual(["A:a1", "B:b1", "A:a2"]);
  expect(states.at(-1)).toEqual(["saving", null]); // A's saves don't touch B's status
  sent[1].settle(ok);
  await tick();
  expect(states.at(-1)).toEqual(["saved", null]);
});

test("switching back to a form whose save is still in flight keeps its latest edits", async () => {
  const { saver, sent, summary } = setup();
  saver.attach();
  saver.open("A", "a0");
  saver.edit("a1");
  await tick(SAVE_DELAY_MS);
  saver.open("B", "b0");
  expect(saver.open("A", "a0 (stale list)")).toBe("a1");
  saver.edit("a2");
  await tick(SAVE_DELAY_MS);
  expect(summary()).toEqual(["A:a1"]); // still one A save at a time
  sent[0].settle(ok);
  await tick(SAVE_DELAY_MS);
  expect(summary()).toEqual(["A:a1", "A:a2"]);
});

test("a permanent failure stops retrying and shows the error; the next edit tries again", async () => {
  const { saver, sent, states, failures, summary } = setup();
  saver.attach();
  saver.open("A", "a0");
  saver.edit("a1");
  await tick(SAVE_DELAY_MS);
  sent[0].settle(fail("forbidden", "Only the form's creator can change it."));
  await tick();
  expect(states.at(-1)).toEqual(["failed", "Only the form's creator can change it."]);
  expect(failures).toEqual([["Only the form's creator can change it.", false]]);
  await tick(120_000);
  expect(summary()).toEqual(["A:a1"]);
  saver.edit("a2");
  expect(states.at(-1)).toEqual(["unsaved", null]);
  await tick(SAVE_DELAY_MS);
  expect(summary()).toEqual(["A:a1", "A:a2"]);
});

test("server errors and network failures retry with back-off", async () => {
  const { saver, sent, states, failures, summary } = setup();
  saver.attach();
  saver.open("A", "a0");
  saver.edit("a1");
  await tick(SAVE_DELAY_MS);
  sent[0].settle(fail("unknown", "Something went wrong. Try again."));
  await tick();
  expect(states.at(-1)).toEqual(["retrying", null]);
  expect(failures).toEqual([["Something went wrong. Try again.", true]]);
  await tick(2000);
  expect(summary()).toEqual(["A:a1", "A:a1"]);
  sent[1].reject(); // the request never reached the server
  await tick();
  expect(states.at(-1)).toEqual(["retrying", null]);
  await tick(4000);
  expect(summary()).toEqual(["A:a1", "A:a1", "A:a1"]);
  sent[2].settle(ok);
  await tick();
  expect(states.at(-1)).toEqual(["saved", null]);
});
