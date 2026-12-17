import { expect, test } from "vitest";
import type { ImportPreview, ImportStatus } from "@/lib/types";
import { SAVED_IMPORT_KEY, boardDeleted, canResume, clearSavedImport, loadSavedImport, saveImport } from "./saved-job";

function memory(): Pick<Storage, "getItem" | "setItem" | "removeItem"> & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

const preview: ImportPreview = {
  jobId: "job-1", status: "previewed", source: "file", boardId: null, board: { name: "Launch", workspaceId: "ws-1" },
  columns: [], groups: [{ name: "Items", items: 2 }], counts: { items: 2, subitems: 0, rows: 2 }, unmatchedPeople: [], notes: [], skipped: [],
};

function status(patch: Partial<ImportStatus>, failure: ImportStatus["report"]["failure"] = null): ImportStatus {
  return {
    jobId: "job-1", source: "file", status: "running", boardId: "b-1", progress: { done: 1, total: 2 }, expired: false,
    createdAt: "2026-11-14T00:00:00.000Z", updatedAt: "2026-11-14T00:00:00.000Z",
    report: { boardName: "Launch", total: 2, created: { groups: 1, columns: 0, items: 1, subitems: 0 }, unmatchedPeople: [], skipped: [], notes: [], failure },
    ...patch,
  };
}

test("the running import's preview is kept for the tab, and anything else reads as nothing", () => {
  const store = memory();
  expect(loadSavedImport(store)).toBeNull();
  saveImport(store, preview);
  expect(loadSavedImport(store)).toEqual(preview);
  clearSavedImport(store);
  expect(loadSavedImport(store)).toBeNull();
  store.map.set(SAVED_IMPORT_KEY, "{not json");
  expect(loadSavedImport(store)).toBeNull();
  store.map.set(SAVED_IMPORT_KEY, JSON.stringify({ jobId: 1 }));
  expect(loadSavedImport(store)).toBeNull();
  const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("denied"); } };
  expect(loadSavedImport(broken)).toBeNull();
  expect(() => saveImport(broken, preview)).not.toThrow();
  expect(() => clearSavedImport(broken)).not.toThrow();
  expect(loadSavedImport(null)).toBeNull();
});

test("a stopped or failed import can resume, unless its board was deleted, it finished or it expired", () => {
  expect(canResume(status({}))).toBe(true);
  expect(canResume(status({ status: "failed" }, { path: "items[40]", message: "Bad date" }))).toBe(true);
  // Creating the board failed: there is no board yet, so a step tries again.
  expect(canResume(status({ status: "failed", boardId: null }, { path: "board", message: "Tuesday couldn't create the board" }))).toBe(true);
  const deleted = status({ status: "failed" }, { path: "board", message: "The board was deleted. Start the import again." });
  expect([boardDeleted(deleted), canResume(deleted)]).toEqual([true, false]);
  expect(canResume(status({ status: "done" }))).toBe(false);
  expect(canResume(status({ status: "previewed", boardId: null }))).toBe(false);
  expect(canResume(status({ expired: true }))).toBe(false);
});
