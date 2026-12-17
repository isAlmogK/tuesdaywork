import { expect, test } from "vitest";
import { buildTree } from "./tree";

test("nests folders, docs and files; anything whose folder is missing goes to the top", () => {
  const tree = buildTree({
    folders: [
      { id: "a", name: "Plans", icon: "folder", color: "gray", parentId: null, position: 1, createdAt: "2026-11-01T00:00:00.000Z" },
      { id: "b", name: "Q1", icon: "folder", color: "gray", parentId: "a", position: 1, createdAt: "2026-11-01T00:00:00.000Z" },
      { id: "c", name: "Notes", icon: "folder", color: "gray", parentId: null, position: 2, createdAt: "2026-11-01T00:00:00.000Z" },
    ],
    docs: [
      { id: "d2", title: "zeta", folderId: "b" },
      { id: "d1", title: "Alpha", folderId: "b" },
      { id: "d3", title: "Root doc", folderId: null },
      { id: "d4", title: "Lost", folderId: "gone" },
    ],
    files: [
      { id: "f1", name: "a.pdf", folderId: "a", downloadPath: "/api/files/f1" },
      { id: "f2", name: "b.png", folderId: null, downloadPath: "/api/files/f2" },
    ],
  });
  expect(tree.folders.map((f) => f.name)).toEqual(["Plans", "Notes"]);
  expect(tree.folders[0]!.folders.map((f) => f.name)).toEqual(["Q1"]);
  expect(tree.folders[0]!.folders[0]!.docs.map((d) => d.title)).toEqual(["Alpha", "zeta"]);
  expect(tree.folders[0]!.files.map((f) => f.name)).toEqual(["a.pdf"]);
  expect(tree.docs.map((d) => d.title)).toEqual(["Lost", "Root doc"]);
  expect(tree.files.map((f) => f.name)).toEqual(["b.png"]);
});
