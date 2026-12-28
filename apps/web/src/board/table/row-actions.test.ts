import { describe, expect, it, vi } from "vitest";
import { makeItem } from "@/test/fixtures";
import { rowActions, type RowActionContext } from "./row-actions";

const groups: RowActionContext["moves"] = [
  { id: "g1", name: "This week", color: "blue", current: true, run: vi.fn() },
  { id: "g2", name: "Next up", color: "purple", current: false, run: vi.fn() },
];

function ctx(p: Partial<RowActionContext> = {}): RowActionContext {
  return {
    moves: groups, moveLabel: "Move to group", bulkCount: 0, open: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), copyLink: vi.fn(), moveToBoard: vi.fn(), delete: vi.fn(), ...p,
  };
}
const labels = (list: ReturnType<typeof rowActions>) => list.map((a) => (a.kind === "separator" ? "—" : a.label));

describe("row menu", () => {
  it("lists Open, Rename, Duplicate, Copy link, Move to group, Move to board, then Delete", () => {
    expect(labels(rowActions(makeItem({ groupId: "g1" }), ctx()))).toEqual(["Open", "Rename", "Duplicate", "Copy link", "Move to group", "Move to board…", "—", "Delete"]);
  });

  it("opens the board move from Move to board", () => {
    const moveToBoard = vi.fn();
    const entry = rowActions(makeItem({ groupId: "g1" }), ctx({ moveToBoard })).find((a) => a.key === "board");
    if (entry?.kind === "action") entry.run();
    expect(moveToBoard).toHaveBeenCalledOnce();
  });

  it("keeps Move to board on a board with one group", () => {
    const list = labels(rowActions(makeItem({ groupId: "g1" }), ctx({ moves: [groups[0]!] })));
    expect(list).toContain("Move to board…");
    expect(list).not.toContain("Move to group");
  });

  it("checks and disables the item's own group in Move to group", () => {
    const move = rowActions(makeItem({ groupId: "g1" }), ctx()).find((a) => a.kind === "groups");
    expect(move?.kind === "groups" && move.groups.map((g) => [g.name, g.current])).toEqual([["This week", true], ["Next up", false]]);
  });

  it("names the move after the sections on screen, and runs the one picked", () => {
    const run = vi.fn();
    const moves = [{ id: "v:st:w", name: "In Progress", color: "orange", current: true, run: vi.fn() }, { id: "v:st:d", name: "Done", color: "green", current: false, run }];
    const move = rowActions(makeItem(), ctx({ moves, moveLabel: "Move to status" })).find((a) => a.kind === "groups");
    expect(move?.label).toBe("Move to status");
    if (move?.kind === "groups") move.groups[1]!.run();
    expect(run).toHaveBeenCalledOnce();
  });

  it("leaves out Move to group on a board with one group", () => {
    expect(labels(rowActions(makeItem({ groupId: "g1" }), ctx({ moves: [groups[0]!] })))).not.toContain("Move to group");
  });

  it("gives a subitem Open, Rename, Copy link and Delete", () => {
    expect(labels(rowActions(makeItem({ parentId: "p" }), ctx()))).toEqual(["Open", "Rename", "Copy link", "—", "Delete"]);
  });

  it("gives several selected subitems Duplicate and Delete only: they stay with their parent", () => {
    expect(labels(rowActions(makeItem({ parentId: "p" }), ctx({ bulkCount: 3 })))).toEqual(["Duplicate 3 subitems", "—", "Delete 3 subitems"]);
  });

  it("adds Move up and Move down when rows can be reordered, disabled where the row can't go", () => {
    const step = vi.fn();
    const list = rowActions(makeItem({ groupId: "g1" }), ctx({ steps: { up: false, down: true, run: step } }));
    expect(labels(list)).toEqual(["Open", "Rename", "Duplicate", "Copy link", "Move up", "Move down", "Move to group", "Move to board…", "—", "Delete"]);
    const up = list.find((a) => a.key === "up");
    const down = list.find((a) => a.key === "down");
    expect(up?.kind === "action" && up.disabled).toBe(true);
    expect(down?.kind === "action" && down.disabled).toBe(false);
    if (down?.kind === "action") down.run();
    expect(step).toHaveBeenCalledWith(1);
  });

  it("gives a subitem no Move up or Move down", () => {
    const list = rowActions(makeItem({ parentId: "p" }), ctx({ steps: { up: true, down: true, run: vi.fn() } }));
    expect(labels(list)).not.toContain("Move up");
  });

  it("acts on the selection when several rows are selected", () => {
    const list = rowActions(makeItem({ groupId: "g1" }), ctx({ bulkCount: 3 }));
    expect(labels(list)).toEqual(["Move 3 items to", "Duplicate 3 items", "—", "Delete 3 items"]);
    const move = list.find((a) => a.kind === "groups");
    expect(move?.kind === "groups" && move.groups.some((g) => g.current)).toBe(false);
  });

  it("ends the selection's move menu with Another board", () => {
    const moveToBoard = vi.fn();
    const move = rowActions(makeItem({ groupId: "g1" }), ctx({ bulkCount: 3, moveToBoard })).find((a) => a.kind === "groups");
    expect(move?.kind === "groups" && move.board?.label).toBe("Another board…");
    if (move?.kind === "groups") move.board?.run();
    expect(moveToBoard).toHaveBeenCalledOnce();
  });

  it("moves the selection to a board directly on a board with one group", () => {
    const list = rowActions(makeItem({ groupId: "g1" }), ctx({ bulkCount: 3, moves: [groups[0]!] }));
    expect(labels(list)).toEqual(["Move 3 items to board…", "Duplicate 3 items", "—", "Delete 3 items"]);
  });
});
