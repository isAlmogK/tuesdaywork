import { expect, test } from "vitest";
import type { FileInfo } from "@/lib/types";
import { cellFiles } from "./value";

const file = (id: string): FileInfo => ({
  id, workspaceId: "w", itemId: "i", columnId: "c", docId: null, folderId: null, commentId: null, emailMessageId: null, name: `${id}.txt`, mime: "text/plain", size: 1,
  uploadedBy: null, createdAt: "2026-11-14T00:00:00.000Z", updatedAt: "2026-11-14T00:00:00.000Z", downloadPath: `/api/files/${id}`,
});

test("a cell's files in cell order, skipping ids without details", () => {
  const files = { a: file("a"), b: file("b") };
  expect(cellFiles(["b", "x", "a"], files).map((f) => f.id)).toEqual(["b", "a"]);
  expect(cellFiles(undefined, files)).toEqual([]);
  expect(cellFiles("nope", files)).toEqual([]);
});
