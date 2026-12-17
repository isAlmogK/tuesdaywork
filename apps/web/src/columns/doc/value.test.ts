import { expect, test } from "vitest";
import type { DocSummary } from "@/lib/types";
import { cellDocs, docIds, withDoc, withoutDoc } from "./value";

const doc = (id: string, title = id): DocSummary => ({
  id, workspaceId: "w", folderId: null, title, createdBy: null, updatedBy: null,
  createdAt: "2026-11-30T00:00:00.000Z", updatedAt: "2026-11-30T00:00:00.000Z",
});

test("a cell's docs in cell order, skipping ids without details", () => {
  const docs = { a: doc("a"), b: doc("b") };
  expect(cellDocs(["b", "gone", "a"], docs).map((d) => d.id)).toEqual(["b", "a"]);
  expect(cellDocs(undefined, docs)).toEqual([]);
  expect(cellDocs("a", docs)).toEqual([]);
});

test("ids from a stored value, and adding or removing one", () => {
  expect(docIds(["a", 3, "b"])).toEqual(["a", "b"]);
  expect(docIds(null)).toEqual([]);
  expect(withDoc(["a"], "b")).toEqual(["a", "b"]);
  expect(withDoc(["a"], "a")).toEqual(["a"]);
  expect(withoutDoc(["a", "b"], "a")).toEqual(["b"]);
});
