export type SaveState = "saved" | "saving" | "unsaved" | "conflict";
export interface Draft { title: string; body: string }

export const SAVE_DELAY_MS = 800;
export const SAVE_LABEL: Record<SaveState, string> = { saved: "Saved", saving: "Saving…", unsaved: "Unsaved changes", conflict: "Not saved" };

/** After a save returns: saved, unless the draft changed while it was in flight (then another save follows). */
export function afterSave(sent: Draft, draft: Draft): SaveState {
  return sent.title === draft.title && sent.body === draft.body ? "saved" : "unsaved";
}

export const warnOnLeave = (state: SaveState) => state !== "saved";

export const RETRY_FIRST_MS = 2000;
export const RETRY_MAX_MS = 30_000;

export interface SaveOutcome {
  state: SaveState;
  /** Failed saves in a row. */
  failures: number;
  /** When to save again, or null to wait for the next edit (or, on conflict, the user's choice). */
  retryIn: number | null;
  /** Whether to tell the user: once per streak of failures. */
  toast: boolean;
}

/**
 * What follows a save. Success resets the retries (and saves again if the draft moved on). A conflict waits
 * for Reload or Overwrite. Any other failure retries after 2 s, 4 s, 8 s… up to 30 s.
 */
export function saveOutcome(result: { ok: true } | { ok: false; code: string }, sent: Draft, draft: Draft, failures: number): SaveOutcome {
  if (result.ok) {
    const state = afterSave(sent, draft);
    return { state, failures: 0, retryIn: state === "unsaved" ? SAVE_DELAY_MS : null, toast: false };
  }
  if (result.code === "conflict") return { state: "conflict", failures: 0, retryIn: null, toast: false };
  const next = failures + 1;
  return { state: "unsaved", failures: next, retryIn: Math.min(RETRY_FIRST_MS * 2 ** (next - 1), RETRY_MAX_MS), toast: next === 1 };
}
