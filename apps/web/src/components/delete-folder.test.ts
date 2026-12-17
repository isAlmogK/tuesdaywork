import { describe, expect, it } from "vitest";
import { deleteFolderDescription, folderContents, pageInFolder, type FolderTree } from "./delete-folder";

const leaf = (id: string): FolderTree => ({ folder: { id }, children: [], docs: [], files: [] });

const tree: FolderTree = {
  folder: { id: "f1" },
  children: [
    { kind: "board", board: { id: "b1" } },
    { kind: "folder", ...leaf("f2"), docs: [{ id: "d2" }], children: [{ kind: "board", board: { id: "b2" } }] },
  ],
  docs: [{ id: "d1" }],
  files: [{ id: "x1" }, { id: "x2" }],
};

describe("folderContents", () => {
  it("counts everything below the folder, subfolders included", () => {
    expect(folderContents(tree).counts).toEqual({ folders: 1, boards: 2, docs: 2, files: 2 });
  });

  it("an empty folder holds nothing", () => {
    expect(folderContents(leaf("f9")).counts).toEqual({ folders: 0, boards: 0, docs: 0, files: 0 });
  });
});

describe("pageInFolder", () => {
  const ids = folderContents(tree).ids;
  it("is true for the folder, its subfolders, boards and docs", () => {
    for (const path of ["/folders/f1", "/folders/f2", "/boards/b1", "/boards/b2/items/i1", "/docs/d2"]) {
      expect(pageInFolder(path, ids)).toBe(true);
    }
  });
  it("is false elsewhere", () => {
    for (const path of ["/my-work", "/boards/b3", "/folders/f3", "/workspaces/f1"]) expect(pageInFolder(path, ids)).toBe(false);
  });
});

describe("deleteFolderDescription", () => {
  it("lists what goes with it and offers undo", () => {
    expect(deleteFolderDescription({ folders: 1, boards: 2, docs: 1, files: 0 }))
      .toBe("Its 1 subfolder, 2 boards and 1 doc go with it. You can undo this right after.");
  });
  it("uses goes for a single thing", () => {
    expect(deleteFolderDescription({ folders: 0, boards: 1, docs: 0, files: 0 })).toBe("Its 1 board goes with it. You can undo this right after.");
  });
  it("an empty folder only offers undo", () => {
    expect(deleteFolderDescription({ folders: 0, boards: 0, docs: 0, files: 0 })).toBe("You can undo this right after.");
  });
});
