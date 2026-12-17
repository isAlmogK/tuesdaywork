import type { ImportPreview, ImportStatus } from "@/lib/types";

// The running import's preview, kept for this tab so leaving the page and coming back offers "Resume import" instead
// of a new upload (which would create a second board). A convenience only: every access is guarded.

export const SAVED_IMPORT_KEY = "tuesday.import.running";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function loadSavedImport(storage: Store | null): ImportPreview | null {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(SAVED_IMPORT_KEY) ?? "null");
    if (!parsed || typeof parsed !== "object") return null;
    const p = parsed as Partial<ImportPreview>;
    const valid = typeof p.jobId === "string" && typeof p.board?.workspaceId === "string" && typeof p.counts?.rows === "number"
      && Array.isArray(p.columns) && Array.isArray(p.groups) && Array.isArray(p.notes) && Array.isArray(p.skipped) && Array.isArray(p.unmatchedPeople);
    return valid ? (parsed as ImportPreview) : null;
  } catch {
    return null;
  }
}

export function saveImport(storage: Store | null, preview: ImportPreview): void {
  try {
    storage?.setItem(SAVED_IMPORT_KEY, JSON.stringify(preview));
  } catch {
    // Private mode or a full quota: the import still runs, it just can't be resumed after leaving.
  }
}

export function clearSavedImport(storage: Store | null): void {
  try {
    storage?.removeItem(SAVED_IMPORT_KEY);
  } catch {
    // Nothing to do.
  }
}

export function tabStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** A failed step whose board was deleted: resuming can't help, the import has to start again. */
export const boardDeleted = (s: ImportStatus) => s.status === "failed" && s.boardId !== null && s.report.failure?.path === "board";

/** An import that stopped part way (left mid-run, or failed at a row) and can carry on with import.step. */
export const canResume = (s: ImportStatus) => !s.expired && (s.status === "running" || (s.status === "failed" && !boardDeleted(s)));
