import { RETRY_FIRST_MS, RETRY_MAX_MS, SAVE_DELAY_MS } from "@/docs/autosave";

// The form builder's save state, with the doc editor's back-off (docs/autosave.ts): a failed save retries after 2 s,
// 4 s, 8 s… up to 30 s. Edits are counted, so a save knows whether the draft moved on while it was in flight.

export { SAVE_DELAY_MS };
/** "failed": the server refused the draft (invalid, not_found, forbidden…), so retrying wouldn't help; the next edit tries again. */
export type FormSaveState = "saved" | "saving" | "unsaved" | "retrying" | "failed";
export const FORM_SAVE_LABEL: Record<FormSaveState, string> = {
  saved: "Saved", saving: "Saving…", unsaved: "Saving…", retrying: "Couldn't save, retrying", failed: "Couldn't save",
};
export const formSaveLabel = (state: FormSaveState, error: string | null) =>
  state === "failed" && error ? `${FORM_SAVE_LABEL.failed}: ${error}` : FORM_SAVE_LABEL[state];

export type SaveResult = { ok: true } | { ok: false; code: string; message: string };
/** Failures a later try can fix: the server's unexpected errors ("unknown") and requests that never reached it. */
const TRANSIENT = ["unknown", "network"];
const NETWORK_FAILURE = { ok: false, code: "network", message: "Couldn't reach Tuesday. Check your connection." } as const;

export interface FormSaveOutcome { state: FormSaveState; failures: number; retryIn: number | null; toast: boolean; error: string | null }

export function formSaveOutcome(result: SaveResult, sentVersion: number, currentVersion: number, failures: number): FormSaveOutcome {
  if (result.ok) {
    const moved = sentVersion !== currentVersion;
    return { state: moved ? "unsaved" : "saved", failures: 0, retryIn: moved ? SAVE_DELAY_MS : null, toast: false, error: null };
  }
  const next = failures + 1;
  if (!TRANSIENT.includes(result.code)) return { state: "failed", failures: next, retryIn: null, toast: next === 1, error: result.message };
  return { state: "retrying", failures: next, retryIn: Math.min(RETRY_FIRST_MS * 2 ** (next - 1), RETRY_MAX_MS), toast: next === 1, error: null };
}

export const warnOnLeave = (state: FormSaveState) => state !== "saved";

export interface FormSaverDeps<C, R extends SaveResult> {
  send(formId: string, content: C): Promise<R>;
  /** The open form's save state changed. */
  onState(state: FormSaveState, error: string | null): void;
  /** A save succeeded, for any form (also one no longer open). */
  onSaved(formId: string, sent: C, result: R): void;
  /** The open form's first failure in a row. */
  onFailure(message: string, retrying: boolean): void;
}

interface Entry<C> {
  formId: string;
  content: C;
  version: number; // edits so far
  savedVersion: number; // the edit the server has
  failures: number;
  inflight: Promise<void> | null;
  timer: ReturnType<typeof setTimeout> | null;
  /** Another form is open or the view is gone: no status, no retries, one last send of what isn't saved. */
  closed: boolean;
  lastSent: boolean;
}

const unsavedEdits = (e: Entry<unknown>) => e.version !== e.savedVersion;

/**
 * Autosave for the form builder, kept per form: each form has one save in flight at a time, and it sends that form's
 * latest draft. Leaving a form (another form, or the view unmounting) sends its unsaved edits once, after its save in
 * flight ends, so its saves land in order and the next form's saves never wait on it.
 */
export class FormSaver<C, R extends SaveResult> {
  state: FormSaveState = "saved";
  private entries = new Map<string, Entry<C>>();
  private current: Entry<C> | null = null;

  constructor(private deps: FormSaverDeps<C, R>) {}

  /** Opens a form and returns the draft to show: its own, or, while an earlier save of it is pending, the latest edits. */
  open(formId: string, content: C): C {
    if (this.current?.formId === formId && !this.current.closed) return this.current.content;
    if (this.current) this.close(this.current);
    let entry = this.entries.get(formId);
    if (entry && (entry.inflight || unsavedEdits(entry))) {
      entry.closed = false;
      entry.lastSent = false;
    } else {
      entry = { formId, content, version: 0, savedVersion: 0, failures: 0, inflight: null, timer: null, closed: false, lastSent: false };
      this.entries.set(formId, entry);
    }
    this.current = entry;
    this.setState(entry.inflight ? "saving" : unsavedEdits(entry) ? "unsaved" : "saved", null);
    if (!entry.inflight && unsavedEdits(entry)) this.schedule(entry, 0);
    return entry.content;
  }

  edit(content: C) {
    const e = this.current;
    if (!e || e.closed) return;
    e.content = content;
    e.version += 1;
    if (!e.inflight && this.state !== "retrying") this.setState("unsaved", null);
    this.schedule(e, SAVE_DELAY_MS);
  }

  /** Swaps in a reloaded draft, only when nothing here is unsaved. */
  replace(content: C) {
    const e = this.current;
    if (e && !e.inflight && !unsavedEdits(e)) e.content = content;
  }

  busy() {
    return this.current?.inflight != null;
  }

  /** Saves now if an edit is waiting. */
  flush() {
    const e = this.current;
    if (e && e.timer !== null) void this.save(e);
  }

  async flushAndWait() {
    const e = this.current;
    if (!e) return;
    if (e.inflight) await e.inflight;
    if (e === this.current && (e.timer !== null || this.state !== "saved")) await this.save(e);
  }

  /** The form was deleted: drop it without saving. */
  forget(formId: string) {
    const e = this.entries.get(formId);
    if (!e) return;
    this.clearTimer(e);
    e.closed = true;
    e.lastSent = true;
    this.entries.delete(formId);
    if (this.current === e) {
      this.current = null;
      this.setState("saved", null);
    }
  }

  /** The view mounted (again: Strict Mode unmounts and remounts once). */
  attach() {
    const e = this.current;
    if (!e?.closed) return;
    e.closed = false;
    e.lastSent = false;
    this.entries.set(e.formId, e);
  }

  /** The view is unmounting: send what isn't saved. */
  detach() {
    if (this.current) this.close(this.current);
  }

  private close(e: Entry<C>) {
    if (e.closed) return;
    e.closed = true;
    this.clearTimer(e);
    if (e.inflight) return; // it sends the latest edits once it ends
    if (unsavedEdits(e)) {
      e.lastSent = true;
      void this.save(e);
    } else this.entries.delete(e.formId);
  }

  private save(e: Entry<C>): Promise<void> {
    if (e.inflight) return e.inflight; // it saves again when it ends if the draft moved on
    this.clearTimer(e);
    const sent = e.content;
    const sentVersion = e.version;
    if (!e.closed) this.setState("saving", null);
    const run = (async () => {
      let res: R | typeof NETWORK_FAILURE;
      try {
        res = await Promise.resolve().then(() => this.deps.send(e.formId, sent));
      } catch {
        res = NETWORK_FAILURE;
      }
      e.inflight = null;
      if (res.ok) {
        e.savedVersion = sentVersion;
        this.deps.onSaved(e.formId, sent, res);
      }
      const out = formSaveOutcome(res, sentVersion, e.version, e.failures);
      e.failures = out.failures;
      if (e.closed) {
        if (unsavedEdits(e) && !e.lastSent) {
          e.lastSent = true;
          void this.save(e);
        } else if (this.entries.get(e.formId) === e && this.current !== e) this.entries.delete(e.formId);
        return;
      }
      if (out.toast && !res.ok) this.deps.onFailure(res.message, out.state === "retrying");
      this.setState(out.state, out.error);
      if (out.retryIn !== null) this.schedule(e, out.retryIn);
    })();
    e.inflight = run;
    return run;
  }

  private schedule(e: Entry<C>, delay: number) {
    this.clearTimer(e);
    e.timer = setTimeout(() => {
      e.timer = null;
      void this.save(e);
    }, delay);
  }

  private clearTimer(e: Entry<C>) {
    if (e.timer) clearTimeout(e.timer);
    e.timer = null;
  }

  private setState(state: FormSaveState, error: string | null) {
    this.state = state;
    this.deps.onState(state, error);
  }
}
