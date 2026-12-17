import { describe, expect, test } from "vitest";
import type { SidebarBoard, SidebarFolder, SidebarWorkspace } from "@/lib/types";
import { applyDrop, dropZone, folderOptions, planDrop, planMoveTo, planStep, railActive, railTree, sidebarTree, siblings, type RailNode } from "./sidebar-order";

const T = (n: number) => `2026-11-0${n}T00:00:00.000Z`;
const folder = (id: string, parentId: string | null, position: number, created = 1): SidebarFolder =>
  ({ id, name: id, icon: "folder", color: "gray", parentId, position, createdAt: T(created) });
const board = (id: string, folderId: string | null, position: number, created = 1): SidebarBoard =>
  ({ id, name: id, icon: "layout-grid", color: "blue", folderId, position, createdAt: T(created) });
const ws = (folders: SidebarFolder[], boards: SidebarBoard[]): SidebarWorkspace =>
  ({ id: "w", name: "W", icon: "folder", color: "blue", position: 1, createdAt: T(1), folders, boards, docs: [], files: [] });
const ids = (w: SidebarWorkspace, parentId: string | null) => siblings(w, parentId).map((e) => e.id);

describe("merge order", () => {
  test("folders and boards in one parent sort by position; ties put folders first, then the older one", () => {
    const w = ws(
      [folder("F2", null, 2, 2), folder("F1", null, 1, 3)],
      [board("B1", null, 1, 1), board("B2", null, 2, 1), board("B3", null, 2, 0), board("B4", null, 0.5)],
    );
    expect(ids(w, null)).toEqual(["B4", "F1", "B1", "F2", "B3", "B2"]);
  });

  test("the tree nests boards and folders in their folders; a missing folder means the top", () => {
    const w = ws(
      [folder("A", null, 1), folder("A1", "A", 2)],
      [board("x", "A", 1), board("y", null, 2), board("lost", "gone", 3)],
    );
    w.docs = [{ id: "d", title: "Doc", folderId: "A" }];
    const tree = sidebarTree(w);
    expect(tree.children.map((n) => (n.kind === "folder" ? n.folder.id : n.board.id))).toEqual(["A", "y", "lost"]);
    const a = tree.children[0]!;
    if (a.kind !== "folder") throw new Error("expected a folder");
    expect(a.children.map((n) => (n.kind === "folder" ? n.folder.id : n.board.id))).toEqual(["x", "A1"]);
    expect(a.docs.map((d) => d.id)).toEqual(["d"]);
  });

  test("folder options list every folder in tree order with its depth", () => {
    const w = ws([folder("B", null, 2), folder("A", null, 1), folder("A1", "A", 1)], []);
    expect(folderOptions(w)).toEqual([
      { id: "A", name: "A", depth: 1 }, { id: "A1", name: "A1", depth: 2 }, { id: "B", name: "B", depth: 1 },
    ]);
  });
});

describe("drop zones", () => {
  const rect = { top: 100, height: 40 };
  test("a board row splits in halves", () => {
    expect(dropZone(105, rect, "board")).toBe("before");
    expect(dropZone(135, rect, "board")).toBe("after");
  });
  test("a folder row has an inside band in the middle", () => {
    expect(dropZone(105, rect, "folder")).toBe("before");
    expect(dropZone(120, rect, "folder")).toBe("inside");
    expect(dropZone(138, rect, "folder")).toBe("after");
  });
});

describe("planDrop", () => {
  const base = ws(
    [folder("A", null, 2), folder("A1", "A", 1), folder("A2", "A1", 1)],
    [board("b1", null, 1), board("b2", null, 3), board("b3", "A", 2)],
  );

  test("before or after a row lands halfway between its neighbours", () => {
    expect(planDrop(base, { kind: "board", id: "b2" }, { kind: "folder", id: "A" }, "before"))
      .toEqual({ parentFolderId: null, position: 1.5, renumber: [] });
    expect(planDrop(base, { kind: "board", id: "b1" }, { kind: "board", id: "b2" }, "after"))
      .toEqual({ parentFolderId: null, position: 4, renumber: [] });
    expect(planDrop(base, { kind: "board", id: "b2" }, { kind: "board", id: "b1" }, "before"))
      .toEqual({ parentFolderId: null, position: 0, renumber: [] });
  });

  test("dropping where it already is moves nothing", () => {
    expect(planDrop(base, { kind: "board", id: "b1" }, { kind: "folder", id: "A" }, "before")).toBeNull();
    expect(planDrop(base, { kind: "board", id: "b1" }, { kind: "board", id: "b1" }, "after")).toBeNull();
  });

  test("onto a folder moves inside, last", () => {
    expect(planDrop(base, { kind: "board", id: "b1" }, { kind: "folder", id: "A" }, "inside"))
      .toEqual({ parentFolderId: "A", position: 3, renumber: [] });
    expect(planDrop(base, { kind: "board", id: "b1" }, { kind: "folder", id: "A2" }, "inside"))
      .toEqual({ parentFolderId: "A2", position: 1, renumber: [] });
  });

  test("into another folder's list, next to a row there", () => {
    expect(planDrop(base, { kind: "board", id: "b1" }, { kind: "board", id: "b3" }, "before"))
      .toEqual({ parentFolderId: "A", position: 1.5, renumber: [] });
  });

  test("a folder can't go deeper than 3 levels or inside itself", () => {
    expect(planDrop(base, { kind: "folder", id: "A1" }, { kind: "folder", id: "A2" }, "inside")).toEqual({ error: "into_itself" });
    expect(planDrop(base, { kind: "folder", id: "A" }, { kind: "board", id: "b3" }, "after")).toEqual({ error: "into_itself" });
    const w = ws([...base.folders, folder("B", null, 9)], base.boards);
    // B (height 1) inside A2 (depth 3) would be level 4.
    expect(planDrop(w, { kind: "folder", id: "B" }, { kind: "folder", id: "A2" }, "inside")).toEqual({ error: "too_deep" });
    // A1 (height 2) inside B (depth 1) reaches level 3: fine. B next to A2 (in A1, depth 2) is level 3: fine.
    expect(planDrop(w, { kind: "folder", id: "A1" }, { kind: "folder", id: "B" }, "inside")).toEqual({ parentFolderId: "B", position: 1, renumber: [] });
    expect(planDrop(w, { kind: "folder", id: "B" }, { kind: "folder", id: "A2" }, "after")).toEqual({ parentFolderId: "A1", position: 2, renumber: [] });
  });

  test("boards may go into the deepest folder", () => {
    expect(planDrop(base, { kind: "board", id: "b2" }, { kind: "folder", id: "A2" }, "inside")).not.toHaveProperty("error");
  });

  test("tied neighbours renumber the parent 1, 2, 3", () => {
    const w = ws([folder("F", null, 1)], [board("x", null, 1), board("y", null, 2)]);
    // Order: F(1), x(1), y(2). Putting y between F and x needs room: renumber.
    expect(planDrop(w, { kind: "board", id: "y" }, { kind: "board", id: "x" }, "before")).toEqual({
      parentFolderId: null, position: 2, renumber: [{ kind: "board", id: "x", position: 3 }],
    });
  });
});

describe("planStep and planMoveTo", () => {
  const w = ws([folder("A", null, 2)], [board("b1", null, 1), board("b2", null, 3), board("b3", "A", 1)]);

  test("move up and down swap with the neighbour in the same parent", () => {
    expect(planStep(w, { kind: "board", id: "b2" }, -1)).toEqual({ parentFolderId: null, position: 1.5, renumber: [] });
    expect(planStep(w, { kind: "folder", id: "A" }, 1)).toEqual({ parentFolderId: null, position: 4, renumber: [] });
    expect(planStep(w, { kind: "board", id: "b1" }, -1)).toBeNull();
    expect(planStep(w, { kind: "board", id: "b3" }, 1)).toBeNull();
  });

  test("move to folder goes last there; to where it already is moves nothing", () => {
    expect(planMoveTo(w, "b1", "A")).toEqual({ parentFolderId: "A", position: 2, renumber: [] });
    expect(planMoveTo(w, "b3", null)).toEqual({ parentFolderId: null, position: 4, renumber: [] });
    expect(planMoveTo(w, "b3", "A")).toBeNull();
  });

  test("applyDrop gives the optimistic workspace", () => {
    const tied = ws([folder("F", null, 1)], [board("x", null, 1), board("y", null, 2)]);
    const plan = planDrop(tied, { kind: "board", id: "y" }, { kind: "board", id: "x" }, "before");
    if (!plan || "error" in plan) throw new Error("expected a plan");
    expect(ids(applyDrop(tied, { kind: "board", id: "y" }, plan), null)).toEqual(["F", "y", "x"]);
    const moved = applyDrop(w, { kind: "folder", id: "A" }, { parentFolderId: null, position: 0, renumber: [] });
    expect(ids(moved, null)).toEqual(["A", "b1", "b2"]);
    const into = planMoveTo(w, "b1", "A")!;
    expect(ids(applyDrop(w, { kind: "board", id: "b1" }, into), "A")).toEqual(["b3", "b1"]);
  });
});

describe("rail tree", () => {
  const label = (nodes: RailNode[]): unknown[] =>
    nodes.map((n) => (n.kind === "board" ? n.board.id : { [n.folder.id]: label(n.children) }));

  test("folders and boards in sidebar order, nested; docs, files and folders with no boards left out", () => {
    const w = ws(
      [folder("A", null, 1), folder("A1", "A", 2), folder("empty", null, 4), folder("docsOnly", "A", 3)],
      [board("x", "A", 1), board("deep", "A1", 1), board("y", null, 2), board("top", null, 0.5), board("lost", "gone", 3)],
    );
    w.docs = [{ id: "d", title: "Doc", folderId: "docsOnly" }];
    w.files = [{ id: "f", name: "File", folderId: null, downloadPath: "/f" }];
    expect(label(railTree(w))).toEqual(["top", { A: ["x", { A1: ["deep"] }] }, "y", "lost"]);
    expect(railTree(ws([folder("A", null, 1)], []))).toEqual([]);
  });

  test("active when the page is one of its boards, at any depth", () => {
    const tree = railTree(ws([folder("A", null, 1), folder("A1", "A", 1)], [board("b1", null, 2), board("deep", "A1", 1)]));
    expect(railActive(tree, "/boards/b1")).toBe(true);
    expect(railActive(tree, "/boards/deep/items/i1")).toBe(true);
    expect(railActive(tree, "/boards/b10")).toBe(false);
    expect(railActive(tree, "/folders/A")).toBe(false);
    expect(railActive([], "/boards/b1")).toBe(false);
  });
});
